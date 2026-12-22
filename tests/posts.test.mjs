import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
})
after(() => vite.close())
const { default: postsHandler } = await vite.ssrLoadModule('/api/posts.ts')
const { default: adminHandler } = await vite.ssrLoadModule('/api/admin.ts')
const { connection } = await vite.ssrLoadModule('/server/store.ts')
const { slugify, validatePost } = await vite.ssrLoadModule('/src/post-fields.ts')

const previousEnv = Object.fromEntries(
  ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ADMIN_PASSWORD'].map((name) => [name, process.env[name]]),
)
process.env.KV_REST_API_URL = 'http://127.0.0.1:1'
process.env.KV_REST_API_TOKEN = 'test-only'
process.env.ADMIN_PASSWORD = 'test-password'
after(() => {
  for (const [name, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})
const redis = connection()

async function request(handler, { method = 'POST', body, headers = {} } = {}) {
  const result = { headers: {} }
  await handler({ method, headers: { 'content-type': 'application/json', ...headers }, body, socket: { remoteAddress: '127.0.0.1' } }, {
    writeHead(status) { result.status = status },
    end(body) { result.body = JSON.parse(body) },
    setHeader(name, value) { result.headers[name] = value },
  })
  return result
}

const admin = (body, headers = { authorization: 'Bearer test-password' }) =>
  request(adminHandler, { body, headers })

const validPost = { slug: 'draft-night', title: 'Draft Night', date: '2026-08-28', author: 'Commissioner', body: 'Recap body.' }

function mockLimit(context, evalResult = 1) {
  return context.mock.method(redis, 'eval', async (script, keys) =>
    keys[0].includes(':limit:') ? [1, 5] : evalResult)
}

it('validates and trims post fields, dropping extras', () => {
  const result = validatePost({
    slug: 'draft-night-2026', title: '  Draft Night: 2026 Recap!  ', date: '2026-08-28',
    author: '  Commissioner  ', body: '  First pick was a steal.\n\nSecond round reached.\n  ',
    unexpected: 'ignored',
  })
  assert.deepEqual(result.post, {
    slug: 'draft-night-2026', title: 'Draft Night: 2026 Recap!', date: '2026-08-28',
    author: 'Commissioner', body: 'First pick was a steal.\n\nSecond round reached.',
  })
})

it('rejects invalid post fields', () => {
  assert.match(validatePost({ ...validPost, slug: 'Bad Slug!' }).error, /URL slug/)
  assert.match(validatePost({ ...validPost, date: '2025-02-31' }).error, /YYYY-MM-DD/)
  assert.match(validatePost({ ...validPost, title: 'one\ntwo' }).error, /single line/)
  assert.match(validatePost({ ...validPost, body: '   ' }).error, /required/)
})

it('slugifies titles for URL slugs', () => {
  assert.equal(slugify('Draft Night: 2026 Recap!'), 'draft-night-2026-recap')
})

it('lists posts newest first', async (context) => {
  context.mock.method(redis, 'hvals', async () => [
    { slug: 'b-post', title: 'B', date: '2026-01-02', author: 'A', body: 'B' },
    { slug: 'a-post', title: 'A', date: '2026-01-02', author: 'A', body: 'A' },
    { slug: 'old-post', title: 'Old', date: '2025-12-01', author: 'A', body: 'O' },
  ])
  const result = await request(postsHandler, { method: 'GET' })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.posts.map((post) => post.slug), ['a-post', 'b-post', 'old-post'])
})

it('rejects writes to the public posts endpoint', async () => {
  const result = await request(postsHandler, { body: { title: 'Nope' } })
  assert.equal(result.status, 405)
  assert.equal(result.headers.Allow, 'GET')
})

it('creates posts through the admin API', async (context) => {
  mockLimit(context)
  const save = context.mock.method(redis, 'hsetnx', async () => 1)
  const result = await admin({
    action: 'create-post',
    post: { ...validPost, title: '  Draft Night  ', author: ' Commissioner ', body: ' Recap body. ', extra: 'drop me' },
  })
  assert.equal(result.status, 201)
  assert.deepEqual(result.body.post, validPost)
  assert.equal(save.mock.callCount(), 1)
  const [key, slug, stored] = save.mock.calls[0].arguments
  assert.equal(key, '{draftyrasty:v1}:posts')
  assert.equal(slug, 'draft-night')
  assert.deepEqual(stored, validPost)
})

it('requires admin auth and rejects duplicate or invalid posts', async (context) => {
  mockLimit(context)
  const unauthenticated = await request(adminHandler, { body: { action: 'create-post', post: validPost } })
  assert.equal(unauthenticated.status, 401)
  context.mock.method(redis, 'hsetnx', async () => 0)
  assert.equal((await admin({ action: 'create-post', post: validPost })).status, 409)
  assert.equal((await admin({ action: 'create-post', post: { ...validPost, slug: 'BAD' } })).status, 400)
})

it('reports missing posts on update', async (context) => {
  mockLimit(context, 0)
  assert.equal((await admin({ action: 'update-post', post: validPost })).status, 404)
})

it('deletes posts and validates slugs', async (context) => {
  mockLimit(context)
  let deleted = 0
  context.mock.method(redis, 'hdel', async () => deleted)
  assert.equal((await admin({ action: 'delete-post', slug: 'gone' })).status, 404)
  assert.equal((await admin({ action: 'delete-post', slug: 'Bad Slug' })).status, 400)
  deleted = 1
  assert.equal((await admin({ action: 'delete-post', slug: 'gone' })).status, 200)
})
