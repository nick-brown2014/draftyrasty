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
const fields = { name: ' Sam ', title: 'Keep a kicker', description: 'Keep the current kicker slot.', rationale: 'Roster variety.' }

async function request(body, method = 'POST', contentType = 'application/json') {
  const result = { headers: {} }
  await handler({ method, headers: { 'content-type': contentType }, body }, {
    writeHead(status) { result.status = status },
    end(body) { result.body = JSON.parse(body) },
    setHeader(name, value) { result.headers[name] = value },
  })
  return result
}

function configureEmail(key = 'stub-only') {
  const values = {
    RESEND_API_KEY: key,
    PROPOSALS_TO_EMAIL: 'commissioner@example.com',
    PROPOSALS_FROM_EMAIL: 'proposals@example.com',
  }
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]))
  Object.assign(process.env, values)
  return () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

it('trims valid inputs and rejects missing, long, and multiline single-line inputs', () => {
  assert.deepEqual(validateProposal(fields), { proposal: { ...fields, name: 'Sam' } })
  assert.equal(validateProposal({ ...fields, rationale: '  ' }).error, 'Rationale is required.')
  assert.equal(validateProposal({ ...fields, title: 'a'.repeat(121) }).error, 'Proposal title must be at most 120 characters.')
  assert.equal(validateProposal({ ...fields, title: 'a\nb' }).error, 'Proposal title must be a single line.')
})

it('only accepts valid JSON POST requests', async () => {
  const get = await request(undefined, 'GET')
  assert.equal(get.status, 405)
  assert.equal(get.headers.Allow, 'POST')
  assert.equal((await request(fields, 'POST', 'text/plain')).status, 415)
  assert.equal((await request('{')).status, 400)
  assert.equal((await request({})).status, 400)
})

it('emails the commissioner using Resend and reports success', async (context) => {
  context.after(configureEmail())
  const send = context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }))
  const result = await request(fields)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { ok: true })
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

it('reports unconfigured delivery without calling the provider', async (context) => {
  context.after(configureEmail(''))
  const send = context.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected request') })
  assert.equal((await request(fields)).status, 503)
  assert.equal(send.mock.callCount(), 0)
})

it('reports provider errors without leaking provider responses', async (context) => {
  context.after(configureEmail())
  context.mock.method(console, 'error', () => {})
  context.mock.method(globalThis, 'fetch', async () => new Response('provider response', { status: 403 }))
  const result = await request(fields)
  assert.equal(result.status, 502)
  assert.deepEqual(result.body, { error: 'Could not send your proposal. Please try again later.' })
})
