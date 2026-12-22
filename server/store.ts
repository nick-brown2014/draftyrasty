import { Redis } from '@upstash/redis'
import type { ArchiveContent, ArchiveKind, ArchiveResponse, Post, PublicProposal, StoredProposal, VersionMetadata } from '../src/league-data.js'
import { HttpError } from './http.js'

let redis: Redis | undefined
const prefix = '{draftyrasty:v1}'
const proposalsKey = `${prefix}:proposals`
const seedKey = `${prefix}:proposals-seeded`
const postsKey = `${prefix}:posts`
const postsSeedKey = `${prefix}:posts-seeded`

export function connection() {
  if (!redis) {
    const [url, token] = ['KV_REST_API', 'UPSTASH_REDIS_REST', 'PROD_KV_REST_API']
      .map((name) => [process.env[`${name}_URL`], process.env[`${name}_TOKEN`]])
      .find(([url, token]) => url && token) ?? []
    if (!url || !token) throw new HttpError(503, 'League storage is not configured.')
    redis = new Redis({ url, token, enableTelemetry: false, enableAutoPipelining: false })
  }
  return redis
}

const limits = { submit: [5, 10 * 60_000], admin: [20, 60_000] } as const

export async function limitRequest(scope: 'submit' | 'admin', ip: string) {
  const [max, windowMs] = limits[scope]
  const key = `${prefix}:limit:${scope}:${ip}:${Math.floor(Date.now() / windowMs)}`
  const [count] = await connection().eval<[number], [number, number]>(`
    local count = redis.call('INCR', KEYS[1])
    if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
    return {count, redis.call('PTTL', KEYS[1])}
  `, [key], [windowMs])
  if (count > max) throw new HttpError(429, 'Too many requests. Please wait and try again.')
}

function archiveKeys(kind: ArchiveKind): [string, string] {
  return [`${prefix}:${kind}:content`, `${prefix}:${kind}:metadata`]
}

type Stamp = Omit<VersionMetadata, 'version'>

export async function readArchive<K extends ArchiveKind>(kind: K, version?: number): Promise<ArchiveResponse<K>> {
  const [contentKey, metadataKey] = archiveKeys(kind)
  const stamps = await connection().lrange<Stamp>(metadataKey, 0, -1)
  const versions = stamps.map((stamp, index) => ({ ...stamp, version: index + 1 })).reverse()
  if (!versions.length && version === undefined) return { versions, current: null }
  const selected = version ?? versions.length
  const metadata = versions[versions.length - selected]
  if (!metadata) throw new HttpError(404, 'That version does not exist.')
  const record: { content: ArchiveContent[K] } | null = await connection().lindex(contentKey, selected - 1)
  if (!record) throw new Error('Missing archive content')
  return { versions, current: { ...metadata, content: record.content } }
}

export async function publishArchive<K extends ArchiveKind>(kind: K, content: ArchiveContent[K], note: string) {
  const [contentKey, metadataKey] = archiveKeys(kind)
  const stamp = { createdAt: new Date().toISOString(), note }
  const [version] = await connection().multi()
    .rpush(contentKey, { content })
    .rpush(metadataKey, stamp)
    .exec<[number, number]>()
  return { version, ...stamp }
}

export async function seedArchive<K extends ArchiveKind>(kind: K, content: ArchiveContent[K]) {
  return connection().eval<unknown[], number>(`
    if redis.call('LLEN', KEYS[2]) ~= 0 then return 0 end
    redis.call('RPUSH', KEYS[1], ARGV[1])
    redis.call('RPUSH', KEYS[2], ARGV[2])
    return 1
  `, archiveKeys(kind), [
    JSON.stringify({ content }),
    JSON.stringify({ createdAt: new Date().toISOString(), note: 'Imported from the original league site.' }),
  ])
}

export async function seedProposals(proposals: StoredProposal[]) {
  return connection().eval<unknown[], number>(`
    if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
    for i = 1, #ARGV, 2 do redis.call('HSETNX', KEYS[1], ARGV[i], ARGV[i + 1]) end
    redis.call('SET', KEYS[2], '1')
    return 1
  `, [proposalsKey, seedKey], proposals.flatMap((proposal) => [proposal.id, JSON.stringify(proposal)]))
}

export async function listProposals() {
  const proposals: StoredProposal[] = await connection().hvals(proposalsKey)
  return proposals.sort((a, b) =>
    b.season - a.season || (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || a.id.localeCompare(b.id),
  )
}

export function publicProposals(proposals: StoredProposal[]): PublicProposal[] {
  return proposals.map(({ id, season, title, description, rationale }) => ({ id, season, title, description, rationale }))
}

export async function createProposal(proposal: StoredProposal) {
  if (!await connection().hsetnx(proposalsKey, proposal.id, proposal)) throw new Error('Duplicate proposal ID')
}

export async function deleteProposal(id: string) {
  if (!await connection().hdel(proposalsKey, id)) throw new HttpError(404, 'That proposal does not exist.')
}

export async function listPosts() {
  const posts: Post[] = await connection().hvals(postsKey)
  return posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug))
}

export async function createPost(post: Post) {
  if (!await connection().hsetnx(postsKey, post.slug, post)) {
    throw new HttpError(409, 'A post with that URL slug already exists.')
  }
}

export async function updatePost(post: Post) {
  const updated = await connection().eval<unknown[], number>(`
    if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 0 then return 0 end
    redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
    return 1
  `, [postsKey], [post.slug, JSON.stringify(post)])
  if (!updated) throw new HttpError(404, 'That post does not exist.')
}

export async function deletePost(slug: string) {
  if (!await connection().hdel(postsKey, slug)) throw new HttpError(404, 'That post does not exist.')
}

export async function seedPosts(posts: Post[]) {
  return connection().eval<unknown[], number>(`
    if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
    for i = 1, #ARGV, 2 do redis.call('HSETNX', KEYS[1], ARGV[i], ARGV[i + 1]) end
    redis.call('SET', KEYS[2], '1')
    return 1
  `, [postsKey, postsSeedKey], posts.flatMap((post) => [post.slug, JSON.stringify(post)]))
}
