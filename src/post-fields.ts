import type { Post } from './league-data'

export function slugify(title: string): string {
  return title.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '')
}

export function validatePost(input: unknown): { post: Post; error?: never } | { error: string; post?: never } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { error: 'Enter a title, URL slug, date, author, and body.' }
  }
  const raw = input as Record<string, unknown>
  const slug = raw.slug
  if (typeof slug !== 'string' || slug.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return { error: 'URL slug must use lowercase letters, numbers, and dashes.' }
  }
  const fields = { title: '', author: '', body: '' }
  for (const [key, label, max, multiline] of [
    ['title', 'Title', 200, false],
    ['author', 'Author', 100, false],
    ['body', 'Body', 100_000, true],
  ] as const) {
    const value = raw[key]
    if (typeof value !== 'string' || !value.trim()) return { error: `${label} is required.` }
    if (value.length > max) return { error: `${label} must be at most ${max} characters.` }
    if (!multiline && /[\r\n]/.test(value)) return { error: `${label} must be a single line.` }
    fields[key] = value.trim()
  }
  const date = raw.date
  if (
    typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
  ) {
    return { error: 'Date must be a real YYYY-MM-DD date.' }
  }
  return { post: { slug, title: fields.title, author: fields.author, date, body: fields.body } }
}
