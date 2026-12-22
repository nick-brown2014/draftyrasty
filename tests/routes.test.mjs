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
const { StandingsTable } = await vite.ssrLoadModule('/src/standings.tsx')
const { ProposalHistory } = await vite.ssrLoadModule('/src/proposals.tsx')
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

it('defaults standings to the latest season and shows every recorded champion', () => {
  assert.ok(renderRoute('/standings').includes('Loading league data'))
  const html = renderToStaticMarkup(el(StandingsTable, { standings }))
  assert.ok(html.includes('All-time champions'))
  if (standings.length) {
    const latest = Math.max(...standings.map(({ season }) => season))
    assert.ok(html.includes(`aria-label="${latest} standings table"`))
    if (standings.find(({ season }) => season === latest).teams.some(({ finish }) => finish === 1)) {
      assert.ok(html.includes('class="champion"'))
    }
  }
  for (const { season, teams } of standings) {
    if (teams.some(({ finish }) => finish === 1)) assert.ok(html.includes(`class="champion-year">${season}`))
  }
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
