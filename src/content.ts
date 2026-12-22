import { parse } from 'yaml'
import type { Post } from './league-data'
import { validatePost } from './post-fields'

export function parsePost(slug: string, source: string): Post {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)
  if (!match) throw new Error(`Missing frontmatter in ${slug}.md`)
  const { title, date, author } = parse(match[1]) ?? {}
  const result = validatePost({ slug, title, date, author, body: source.slice(match[0].length) })
  if (!result.post) throw new Error(`${slug}.md: ${result.error}`)
  return result.post
}

export function formatDate(date: string) {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(date))
}
