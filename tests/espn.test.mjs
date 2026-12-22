import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
after(() => vite.close())
const { importEspnStandings } = await vite.ssrLoadModule('/server/espn.ts')
const { espnImport } = await vite.ssrLoadModule('/server/validation.ts')

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

it('imports 2018+ and pre-2018 leagueHistory seasons, skips unfinalized seasons, and normalizes fields', async () => {
  const seen = []
  const fetchImpl = async (url, init) => {
    seen.push({ url, cookie: init?.headers?.Cookie })
    if (url.includes('/seasons/2026/')) {
      return jsonResponse({
        id: 955881,
        seasonId: 2026,
        settings: { name: 'Drafty Rasty' },
        status: { previousSeasons: [2017, 2025] },
        members: [{ id: '{A}', firstName: 'Nick', lastName: 'Brown' }],
        teams: [{ id: 1, name: 'In Progress', primaryOwner: '{A}', rankCalculatedFinal: 0, record: { overall: { wins: 5, losses: 5, ties: 0, pointsFor: 1000, pointsAgainst: 990 } } }],
      })
    }
    if (url.includes('/seasons/2025/')) {
      return jsonResponse({
        id: 955881,
        seasonId: 2025,
        members: [
          { id: '{A}', firstName: 'michael', lastName: 'mayer' },
          { id: '{B}', displayName: 'fallback owner' },
        ],
        teams: [
          { id: 2, name: '  Runner Up  ', primaryOwner: '{B}', rankCalculatedFinal: 2, record: { overall: { wins: 7, losses: 6, ties: 1, pointsFor: 1450.256, pointsAgainst: 1400.111 } } },
          { id: 1, name: 'The Champ ', primaryOwner: '{A}', rankCalculatedFinal: 1, record: { overall: { wins: 10, losses: 4, ties: 0, pointsFor: 1612.7599999999998, pointsAgainst: 1518.24 } } },
        ],
      })
    }
    if (url.includes('/leagueHistory/955881?seasonId=2017')) {
      return jsonResponse([{
        id: 955881,
        seasonId: 2017,
        members: [{ id: '{A}', firstName: 'Nick', lastName: 'Brown' }],
        teams: [
          { id: 1, location: 'Old', nickname: 'School', owners: ['{A}'], rankCalculatedFinal: 1, record: { overall: { wins: 11, losses: 2, ties: 0, pointsFor: 1500, pointsAgainst: 1200 } } },
        ],
      }])
    }
    return new Response(null, { status: 404 })
  }

  const result = await importEspnStandings({
    leagueId: '955881',
    swid: '1111-2222',
    espnS2: 'token123',
    currentYear: 2026,
    fetchImpl,
  })

  assert.equal(result.leagueId, '955881')
  assert.equal(result.leagueName, 'Drafty Rasty')
  assert.deepEqual(result.skippedSeasons, [2026])
  assert.deepEqual(result.standings, [
    {
      season: 2025,
      teams: [
        { team: 'The Champ', owner: 'Mike Mayer', wins: 10, losses: 4, ties: 0, pf: 1612.76, pa: 1518.24, finish: 1 },
        { team: 'Runner Up', owner: 'Fallback Owner', wins: 7, losses: 6, ties: 1, pf: 1450.26, pa: 1400.11, finish: 2 },
      ],
    },
    {
      season: 2017,
      teams: [
        { team: 'Old School', owner: 'Nick Brown', wins: 11, losses: 2, ties: 0, pf: 1500, pa: 1200, finish: 1 },
      ],
    },
  ])
  assert.equal(seen[0].cookie, 'SWID={1111-2222}; espn_s2=token123')
})

it('validates ESPN league IDs, cookie values, and handles auth and missing league errors', async () => {
  assert.deepEqual(espnImport({ action: 'import-espn', leagueId: ' 955881 ', swid: '', espnS2: undefined }), {
    leagueId: '955881', swid: undefined, espnS2: undefined,
  })
  await assert.rejects(importEspnStandings({ leagueId: 'abc', fetchImpl: async () => new Response(null) }), { status: 400 })
  await assert.rejects(importEspnStandings({ leagueId: '955881', swid: 'bad;cookie', fetchImpl: async () => new Response(null) }), { status: 400 })
  await assert.rejects(
    importEspnStandings({ leagueId: '955881', currentYear: 2026, fetchImpl: async () => new Response(null, { status: 401 }) }),
    { status: 400, message: /SWID and espn_s2/ },
  )
  await assert.rejects(
    importEspnStandings({ leagueId: '955881', currentYear: 2026, fetchImpl: async () => new Response(null, { status: 404 }) }),
    { status: 404, message: /not found/ },
  )
})
