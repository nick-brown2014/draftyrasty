import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'vite'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
try {
  const { seedArchive, seedProposals } = await vite.ssrLoadModule('/server/store.ts')
  const { publication, proposalUpdate } = await vite.ssrLoadModule('/server/validation.ts')
  const { validateProposal } = await vite.ssrLoadModule('/src/proposal-fields.ts')
  const contents = (path) => readFile(new URL(path, import.meta.url), 'utf8')
  const markdown = await contents('../src/content/constitution.md')
  const standingData = JSON.parse(await contents('../src/data/standings.json'))
  const initialProposals = JSON.parse(await contents('../src/data/proposals.json')).map((entry) => {
    const { id, status, votes } = proposalUpdate({ id: entry.id, status: entry.status, votes: entry.votes })
    if (!Number.isInteger(entry.season) || entry.season < 1900 || entry.season > 9999) {
      throw new Error('Invalid proposal season in seed file.')
    }
    const { proposal, error } = validateProposal({ ...entry, name: 'Seed' })
    if (error) throw new Error(error)
    const { title, description, rationale } = proposal
    return { id, status, votes, season: entry.season, title, description, rationale, submitter: null, createdAt: null }
  })
  const constitution = publication({ kind: 'constitution', content: markdown, note: 'Seed' })
  const standings = publication({ kind: 'standings', content: standingData, note: 'Seed' })
  const results = [
    ['Constitution', await seedArchive(constitution.kind, constitution.content)],
    ['Standings', await seedArchive(standings.kind, standings.content)],
    ['Proposals', await seedProposals(initialProposals)],
  ]
  for (const [label, seeded] of results) console.log(`${label}: ${seeded ? 'seeded' : 'already initialized; unchanged'}`)
} catch {
  console.error('Could not seed league data. Check the server-side Redis settings and seed files.')
  process.exitCode = 1
} finally {
  await vite.close()
}
