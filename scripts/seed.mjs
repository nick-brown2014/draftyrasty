import { readFile, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'vite'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
try {
  const { seedArchive, seedPosts, seedProposals } = await vite.ssrLoadModule('/server/store.ts')
  const { publication, proposalId } = await vite.ssrLoadModule('/server/validation.ts')
  const { parsePost } = await vite.ssrLoadModule('/src/content.ts')
  const { validateProposal } = await vite.ssrLoadModule('/src/proposal-fields.ts')
  const contents = (path) => readFile(new URL(path, import.meta.url), 'utf8')
  const markdown = await contents('../src/content/constitution.md')
  const standingData = JSON.parse(await contents('../src/data/standings.json'))
  const initialProposals = JSON.parse(await contents('../src/data/proposals.json')).map((entry) => {
    const id = proposalId(entry.id)
    if (!Number.isInteger(entry.season) || entry.season < 1900 || entry.season > 9999) {
      throw new Error('Invalid proposal season in seed file.')
    }
    const { proposal, error } = validateProposal({ ...entry, name: 'Seed' })
    if (error) throw new Error(error)
    const { title, description, rationale } = proposal
    return { id, season: entry.season, title, description, rationale, submitter: null, createdAt: null }
  })
  const postFiles = (await readdir(new URL('../src/content/posts/', import.meta.url)))
    .filter((name) => name.endsWith('.md')).sort()
  const posts = []
  for (const file of postFiles) {
    posts.push(parsePost(file.slice(0, -3), await contents(`../src/content/posts/${file}`)))
  }
  const constitution = publication({ kind: 'constitution', content: markdown, note: 'Seed' })
  const standings = publication({ kind: 'standings', content: standingData, note: 'Seed' })
  const results = [
    ['Constitution', await seedArchive(constitution.kind, constitution.content)],
    ['Standings', await seedArchive(standings.kind, standings.content)],
    ['Proposals', await seedProposals(initialProposals)],
    ['Posts', await seedPosts(posts)],
  ]
  for (const [label, seeded] of results) console.log(`${label}: ${seeded ? 'seeded' : 'already initialized; unchanged'}`)
} catch {
  console.error('Could not seed league data. Check the server-side Redis settings and seed files.')
  process.exitCode = 1
} finally {
  await vite.close()
}
