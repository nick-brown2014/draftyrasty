import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
after(() => vite.close())
const { connection, publishArchive, readArchive } = await vite.ssrLoadModule('/server/store.ts')
const { requireAdmin } = await vite.ssrLoadModule('/server/auth.ts')
const { proposalUpdate, publication } = await vite.ssrLoadModule('/server/validation.ts')

process.env.KV_REST_API_URL = 'http://127.0.0.1:1'
process.env.KV_REST_API_TOKEN = 'test-only'
const redis = connection()
const row = { team: 'Turf', owner: 'Riley', wins: 10, losses: 4, ties: 0, pf: 1700, pa: 1500, finish: 1 }
const standings = [{ season: 2026, teams: [row] }]

it('requires the exact admin password from the bearer header and fails closed if unset', (context) => {
  const previous = process.env.ADMIN_PASSWORD
  context.after(() => {
    if (previous === undefined) delete process.env.ADMIN_PASSWORD
    else process.env.ADMIN_PASSWORD = previous
  })
  delete process.env.ADMIN_PASSWORD
  assert.throws(() => requireAdmin('Bearer correct'), { status: 503 })
  process.env.ADMIN_PASSWORD = 'correct'
  assert.throws(() => requireAdmin(undefined), { status: 401 })
  assert.throws(() => requireAdmin('Bearer incorrect'), { status: 401 })
  assert.throws(() => requireAdmin('Basic correct'), { status: 401 })
  assert.doesNotThrow(() => requireAdmin('Bearer correct'))
})

it('validates version payloads, standings rows, and vote counts', () => {
  assert.deepEqual(publication({ kind: 'standings', content: standings, note: 'New season' }).content, standings)
  assert.throws(() => publication({ kind: 'standings', content: [{ season: 2026, teams: [row, row] }], note: 'Duplicate' }), /duplicate/)
  assert.throws(() => publication({ kind: 'standings', content: [{ season: 2026, teams: [{ ...row, pf: -2 }] }], note: 'Invalid PF' }), /Points for/)
  assert.throws(() => publication({ kind: 'constitution', content: '## Draft', note: '' }), /Change note/)
  assert.throws(() => proposalUpdate({ id: 'test', status: 'passed', votes: { yes: -1, no: 0, abstain: 0 } }), /Yes votes/)
})

it('appends immutable versions, returns the latest by default and retrieves earlier versions', async ({ mock }) => {
  const lists = new Map()
  const list = (key) => {
    if (!lists.has(key)) lists.set(key, [])
    return lists.get(key)
  }
  mock.method(redis, 'lrange', async (key) => list(key).slice())
  mock.method(redis, 'lindex', async (key, index) => list(key)[index] ?? null)
  mock.method(redis, 'multi', () => {
    const pushes = []
    return {
      rpush(key, value) { pushes.push([key, structuredClone(value)]); return this },
      async exec() { return pushes.map(([key, value]) => list(key).push(value)) },
    }
  })
  for (const [kind, original, revised] of [
    ['constitution', '## Old rules', '## New rules'],
    ['standings', standings, [{ ...standings[0], season: 2027 }]],
  ]) {
    assert.deepEqual(await readArchive(kind), { versions: [], current: null })
    assert.equal((await publishArchive(kind, original, 'Initial version')).version, 1)
    assert.equal((await publishArchive(kind, revised, 'Revised')).version, 2)
    const latest = await readArchive(kind)
    assert.deepEqual(latest.versions.map(({ version }) => version), [2, 1])
    assert.deepEqual(latest.current.content, revised)
    const old = (await readArchive(kind, 1)).current
    assert.equal(old.note, 'Initial version')
    assert.deepEqual(old.content, original)
    await assert.rejects(readArchive(kind, 3), { status: 404 })
  }
})
