import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { createServer } from 'vite'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')

const args = process.argv.slice(2)
const publish = args.includes('--publish')
const positional = args.filter((arg) => !arg.startsWith('--'))
const leagueId = positional[0] ?? process.env.ESPN_LEAGUE_ID ?? ''
const swid = process.env.ESPN_SWID
const espnS2 = process.env.ESPN_S2

if (!leagueId) {
  console.error('Usage: ESPN_LEAGUE_ID=<id> [ESPN_SWID=...] [ESPN_S2=...] npm run import:espn [-- --publish]')
  process.exit(1)
}

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
try {
  const { importEspnStandings } = await vite.ssrLoadModule('/server/espn.ts')
  const result = await importEspnStandings({ leagueId, swid, espnS2 })
  const outputPath = new URL('../src/data/standings.json', import.meta.url)
  await writeFile(outputPath, `${JSON.stringify(result.standings, null, 2)}\n`, 'utf8')
  const years = result.standings.map(({ season }) => season)
  const range = years.length > 1 ? `${Math.min(...years)}-${Math.max(...years)}` : String(years[0])
  console.log(`Imported ${result.standings.length} seasons (${range}) from ESPN league ${result.leagueId} into src/data/standings.json.`)
  if (result.skippedSeasons.length) {
    console.log(`Skipped unfinalized seasons: ${result.skippedSeasons.join(', ')}`)
  }
  if (publish) {
    const { publishArchive } = await vite.ssrLoadModule('/server/store.ts')
    const note = `Imported ${result.standings.length} seasons (${range}) from ESPN league ${result.leagueId}.`
    const version = await publishArchive('standings', result.standings, note)
    console.log(`Published standings version ${version.version} to Redis.`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'ESPN import failed.')
  process.exitCode = 1
} finally {
  await vite.close()
}
