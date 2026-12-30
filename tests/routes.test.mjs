import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { after, it } from 'node:test'
import { createElement as el } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
})
after(() => vite.close())
const { App, HomePosts, PostList, PostView } = await vite.ssrLoadModule('/src/App.tsx')
const { parsePost } = await vite.ssrLoadModule('/src/content.ts')
const { LeagueMarkdown } = await vite.ssrLoadModule('/src/Markdown.tsx')
const { StandingsTable, aggregateStandings, seasonClogWinner, sortAllTimeRows, sortSeasonTeams } = await vite.ssrLoadModule('/src/standings.tsx')
const { ProposalHistory } = await vite.ssrLoadModule('/src/proposals.tsx')
const { ArchiveVersionHistory } = await vite.ssrLoadModule('/src/admin.tsx')
const { default: standings } = await vite.ssrLoadModule('/src/data/standings.json')
const { default: proposals } = await vite.ssrLoadModule('/src/data/proposals.json')
const postDir = new URL('../src/content/posts/', import.meta.url)
const posts = (await Promise.all(
  (await readdir(postDir)).filter((name) => name.endsWith('.md')).sort()
    .map(async (name) => parsePost(name.slice(0, -3), await readFile(new URL(name, postDir), 'utf8'))),
)).sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug))

function renderRoute(route) {
  return renderToStaticMarkup(el(MemoryRouter, { initialEntries: [route] }, el(App)))
}

it('sorts the Markdown posts newest first and rejects invalid dates', () => {
  const dates = posts.map((post) => post.date)
  assert.deepEqual(dates, [...dates].sort().reverse())
  assert.throws(() => parsePost('invalid', '---\ntitle: A title\nauthor: Commissioner\ndate: 2025-02-31\n---\nBody'), /YYYY-MM-DD/)
})

it('pins the full newest post and links older posts from home', () => {
  const html = renderToStaticMarkup(el(MemoryRouter, null, el(HomePosts, { posts })))
  const [newest, ...older] = posts
  if (!newest) return assert.ok(html.includes('No recaps have been published'))
  assert.ok(html.includes('Latest recap · Pinned'))
  assert.ok(html.includes(renderToStaticMarkup(el(MemoryRouter, null, el(LeagueMarkdown, null, newest.body)))))
  for (const post of older) assert.ok(html.includes(`href="/blog/${post.slug}"`))
})

it('lists all posts and resolves individual and missing posts', () => {
  const archive = renderToStaticMarkup(el(MemoryRouter, null, el(PostList, { entries: posts })))
  for (const post of posts) {
    assert.ok(archive.includes(`href="/blog/${post.slug}"`))
    const detail = renderToStaticMarkup(el(MemoryRouter, null, el(PostView, { posts, slug: post.slug })))
    assert.ok(detail.includes(post.title))
    assert.ok(detail.includes(renderToStaticMarkup(el(MemoryRouter, null, el(LeagueMarkdown, null, post.body)))))
    assert.ok(detail.includes('Back to the blog'))
    assert.ok(!detail.includes('Page not found'))
  }
  assert.ok(renderToStaticMarkup(el(MemoryRouter, null, el(PostView, { posts, slug: 'not-a-real-post' }))).includes('Page not found'))
})

it('builds navigable constitution contents with distinct IDs', () => {
  assert.ok(renderRoute('/constitution').includes('<h1>Constitution</h1>'))
  const repeated = renderToStaticMarkup(el(LeagueMarkdown, { contents: true }, '## Waivers\n\n## *Waivers*\n\n```\n## Ignore me\n```'))
  assert.ok(repeated.includes('aria-label="Table of contents"'))
  assert.ok(repeated.includes('href="#waivers-2"'))
  assert.ok(repeated.includes('id="waivers-2"'))
  assert.ok(!repeated.includes('href="#ignore-me"'))
})

it('defaults standings to all-time aggregation with medals, clogs, and every recorded champion', () => {
  assert.ok(renderRoute('/standings').includes('Loading league data'))
  const html = renderToStaticMarkup(el(StandingsTable, { standings }))
  assert.ok(html.includes('All-time standings'))
  assert.ok(html.includes('All-time champions'))
  if (standings.length) {
    assert.ok(html.includes('aria-label="All-time standings table"'))
    assert.ok(html.includes('1st place'))
    assert.ok(html.includes('Last place'))
  }
  for (const { season, teams } of standings) {
    if (teams.some(({ finish }) => finish === 1)) assert.ok(html.includes(`class="champion-year">${season}`))
  }
  const aggregated = aggregateStandings([
    {
      season: 2024,
      teams: [
        { team: 'A', owner: 'alice smith', wins: 10, losses: 4, ties: 0, pf: 1500, pa: 1300, finish: 1 },
        { team: 'B', owner: 'Michael Mayer', wins: 8, losses: 6, ties: 0, pf: 1400, pa: 1350, finish: 2 },
        { team: 'C', owner: 'cara jones', wins: 6, losses: 8, ties: 0, pf: 1300, pa: 1400, finish: 3 },
        { team: 'D', owner: 'dan lee', wins: 4, losses: 10, ties: 0, pf: 1200, pa: 1450, finish: 4 },
      ],
    },
    {
      season: 2025,
      teams: [
        { team: 'B2', owner: 'Mike Mayer', wins: 11, losses: 3, ties: 0, pf: 1600, pa: 1200, finish: 1 },
        { team: 'D2', owner: 'dan lee', wins: 5, losses: 9, ties: 0, pf: 1250, pa: 1500, finish: 2 },
        { team: 'C2', owner: 'cara jones', wins: 3, losses: 11, ties: 0, pf: 1100, pa: 1600, finish: 3 },
      ],
    },
  ])
  assert.equal(aggregated[0].owner, 'Mike Mayer')
  assert.equal(aggregated[0].seasons, 2)
  assert.deepEqual(aggregated[0].first, [2025])
  assert.deepEqual(aggregated[0].second, [2024])
  assert.equal(aggregated[aggregated.length - 1].owner, 'Alice Smith')
  assert.equal(aggregated[aggregated.length - 1].seasons, 1)
  assert.deepEqual(aggregated.find((row) => row.owner === 'Dan Lee').last, [2024])
  assert.deepEqual(aggregated.find((row) => row.owner === 'Cara Jones').last, [2025])
  assert.equal(sortAllTimeRows(aggregated, 'owner', 'asc')[0].owner, 'Alice Smith')
  assert.equal(sortAllTimeRows(aggregated, 'owner', 'desc')[0].owner, 'Mike Mayer')
  assert.equal(sortAllTimeRows(aggregated, 'pf', 'desc')[0].owner, 'Mike Mayer')
  assert.equal(sortAllTimeRows(aggregated, 'pf', 'asc')[0].owner, 'Alice Smith')
  const seasonSorted = sortSeasonTeams([
    { team: 'Zeta', owner: 'dan lee', wins: 4, losses: 10, ties: 0, pf: 1200, pa: 1450, finish: 2 },
    { team: 'Alpha', owner: 'alice smith', wins: 10, losses: 4, ties: 0, pf: 1500, pa: 1300, finish: 1 },
  ], 'team', 'desc')
  assert.equal(seasonSorted[0].team, 'Zeta')

  // Verify clog rule switch in 2023: regular-season last place for 2023+, final finish before 2023
  const clogFor = (year) => seasonClogWinner(standings.find((entry) => entry.season === year))?.owner
  assert.equal(clogFor(2022), 'Mike Mayer')
  assert.equal(clogFor(2023), 'Damen Erf')
  assert.equal(clogFor(2024), 'Mike Mayer')
  assert.equal(clogFor(2025), 'Isaac Green')
})

it('groups proposals by year and renders the submission form', () => {
  const html = renderToStaticMarkup(el(ProposalHistory, { proposals }))
  const seasons = [...new Set(proposals.map(({ season }) => season))].sort((a, b) => b - a)
  let previous = -1
  for (const season of seasons) {
    const next = html.indexOf(`>${season} proposals</h2>`)
    assert.ok(next > previous)
    previous = next
  }
  const page = renderRoute('/proposals')
  assert.ok(page.includes('action="/api/proposals"'))
  for (const name of ['name', 'title', 'description', 'rationale', 'website']) assert.ok(page.includes(`name="${name}"`))
})

it('shows the admin sign-in without editors or proposals', () => {
  const html = renderRoute('/admin')
  assert.ok(html.includes('Admin password'))
  assert.ok(!html.includes('>Publish version</button>'))
  assert.ok(!html.includes('Manage proposals'))
})

it('renders archive version history for the admin editor', () => {
  const versions = [
    { version: 2, createdAt: '2026-01-02T00:00:00.000Z', note: 'Second' },
    { version: 1, createdAt: '2026-01-01T00:00:00.000Z', note: 'First' },
  ]
  const onRestore = () => {}
  for (const kind of ['standings', 'constitution']) {
    const html = renderToStaticMarkup(el(ArchiveVersionHistory, { kind, versions, onRestore }))
    assert.ok(html.includes('Version history'))
    assert.ok(html.includes(`previously published ${kind}`))
    assert.ok(html.includes('>v2 ·'))
    assert.ok(html.includes('>v1 ·'))
    assert.ok(html.includes('Load into editor'))
    assert.ok(html.includes('Loading league data'))
  }
  assert.equal(renderToStaticMarkup(el(ArchiveVersionHistory, { kind: 'standings', versions: [], onRestore })), '')
})
