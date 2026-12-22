import { parse } from 'yaml'
import rawConstitution from './content/constitution.md?raw'

export interface Post {
  slug: string
  title: string
  date: string
  author: string
  body: string
}

const files = import.meta.glob<string>('./content/posts/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})

export function parsePost(slug: string, source: string): Post {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)
  if (!match) throw new Error(`Missing frontmatter in ${slug}.md`)
  const { title, date, author } = parse(match[1]) ?? {}
  if (
    typeof title !== 'string' || !title.trim() ||
    typeof author !== 'string' || !author.trim() ||
    typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
  ) {
    throw new Error(`Expected title, author, and a YYYY-MM-DD date in ${slug}.md`)
  }
  return { slug, title, date, author, body: source.slice(match[0].length).trim() }
}

export const posts = Object.entries(files)
  .map(([path, source]) => parsePost(path.split('/').at(-1)!.slice(0, -3), source))
  .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug))

export const constitution = rawConstitution

export function formatDate(date: string) {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(date))
}
