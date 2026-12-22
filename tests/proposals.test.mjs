import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
})
after(() => vite.close())
const { default: handler } = await vite.ssrLoadModule('/api/proposals.ts')
const { validateProposal } = await vite.ssrLoadModule('/src/proposal-fields.ts')
const { connection } = await vite.ssrLoadModule('/server/store.ts')
const fields = { name: ' Sam ', title: 'Keep a kicker', description: 'Keep the current kicker slot.', rationale: 'Roster variety.' }

async function request(body, method = 'POST', contentType = 'application/json') {
  const result = { headers: {} }
  await handler({ method, headers: { 'content-type': contentType }, body, socket: { remoteAddress: '127.0.0.1' } }, {
    writeHead(status) { result.status = status },
    end(body) { result.body = JSON.parse(body) },
    setHeader(name, value) { result.headers[name] = value },
  })
  return result
}

function configure(values) {
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]))
  Object.assign(process.env, values)
  return () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

const restoreRedis = configure({ KV_REST_API_URL: 'http://127.0.0.1:1', KV_REST_API_TOKEN: 'test-only' })
after(restoreRedis)
const redis = connection()

function successfulSubmission(context) {
  context.mock.method(redis, 'eval', async () => [1, 5])
  return context.mock.method(redis, 'hsetnx', async () => 1)
}

it('trims valid inputs and rejects missing, long, and multiline single-line inputs', () => {
  assert.deepEqual(validateProposal(fields), { proposal: { ...fields, name: 'Sam' } })
  assert.equal(validateProposal({ ...fields, rationale: '  ' }).error, 'Rationale is required.')
  assert.equal(validateProposal({ ...fields, title: 'a'.repeat(121) }).error, 'Proposal title must be at most 120 characters.')
  assert.equal(validateProposal({ ...fields, title: 'a\nb' }).error, 'Proposal title must be a single line.')
})

it('validates method, JSON type, shape and request size', async (context) => {
  successfulSubmission(context)
  const put = await request(undefined, 'PUT')
  assert.equal(put.status, 405)
  assert.equal(put.headers.Allow, 'GET, POST')
  assert.equal((await request(fields, 'POST', 'text/plain')).status, 415)
  assert.equal((await request('{')).status, 400)
  assert.equal((await request({})).status, 400)
  assert.equal((await request({ ...fields, status: 'passed' })).status, 400)
  assert.equal((await request({ ...fields, description: 'a'.repeat(32 * 1024) })).status, 413)
})

it('persists a private proposal before notifying the commissioner', async (context) => {
  const save = successfulSubmission(context)
  context.after(configure({
    RESEND_API_KEY: 'stub-only',
    PROPOSALS_TO_EMAIL: 'commissioner@example.com',
    PROPOSALS_FROM_EMAIL: 'proposals@example.com',
  }))
  const send = context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }))
  const result = await request(fields)
  assert.equal(result.status, 201)
  assert.deepEqual(result.body, { ok: true })
  assert.equal(save.mock.callCount(), 1)
  const [, id, stored] = save.mock.calls[0].arguments
  assert.equal(stored.id, id)
  assert.equal(stored.season, new Date().getUTCFullYear())
  assert.equal(stored.submitter, 'Sam')
  assert.ok(Number.isFinite(Date.parse(stored.createdAt)))
  assert.equal(send.mock.callCount(), 1)
  const [url, options] = send.mock.calls[0].arguments
  assert.equal(url, 'https://api.resend.com/emails')
  assert.equal(options.method, 'POST')
  assert.deepEqual(JSON.parse(options.body), {
    from: 'proposals@example.com',
    to: ['commissioner@example.com'],
    subject: 'Drafty Rasty proposal: Keep a kicker',
    text: 'Submitted by: Sam\n\nProposed change:\nKeep the current kicker slot.\n\nRationale:\nRoster variety.',
  })
})

it('stores proposals without a configured email provider', async (context) => {
  const save = successfulSubmission(context)
  context.after(configure({ RESEND_API_KEY: '' }))
  const send = context.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected request') })
  assert.equal((await request(fields)).status, 201)
  assert.equal(save.mock.callCount(), 1)
  assert.equal(send.mock.callCount(), 0)
})

it('keeps a stored proposal when optional email delivery fails', async (context) => {
  const save = successfulSubmission(context)
  context.after(configure({
    RESEND_API_KEY: 'stub-only',
    PROPOSALS_TO_EMAIL: 'commissioner@example.com',
    PROPOSALS_FROM_EMAIL: 'proposals@example.com',
  }))
  context.mock.method(console, 'error', () => {})
  context.mock.method(globalThis, 'fetch', async () => new Response('provider response', { status: 403 }))
  const result = await request(fields)
  assert.equal(result.status, 201)
  assert.deepEqual(result.body, { ok: true })
  assert.equal(save.mock.callCount(), 1)
})

it('never saves spam trap or rate-limited submissions', async (context) => {
  let used = 1
  context.mock.method(redis, 'eval', async () => [used, 5])
  const save = context.mock.method(redis, 'hsetnx', async () => 1)
  assert.equal((await request({ ...fields, website: 'spam' })).status, 201)
  used = 6
  assert.equal((await request(fields)).status, 429)
  assert.equal(save.mock.callCount(), 0)
})

it('returns every stored proposal with only the public fields', async (context) => {
  const legacy = {
    id: 'legacy', season: 2026, title: fields.title, description: fields.description, rationale: fields.rationale,
    submitter: 'Private', createdAt: '2026-01-02T00:00:00Z', status: 'submitted', votes: { yes: 1, no: 0, abstain: 0 },
  }
  const imported = {
    id: 'imported', season: 2025, title: 'Imported change', description: 'An older proposal.', rationale: 'Kept for history.',
    submitter: null, createdAt: null,
  }
  context.mock.method(redis, 'hvals', async () => [legacy, imported])
  const result = await request(undefined, 'GET')
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { proposals: [
    { id: 'legacy', season: 2026, title: fields.title, description: fields.description, rationale: fields.rationale },
    { id: 'imported', season: 2025, title: 'Imported change', description: 'An older proposal.', rationale: 'Kept for history.' },
  ] })
})
