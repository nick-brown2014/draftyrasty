import { Redis } from '@upstash/redis'
import { Ratelimit } from '@upstash/ratelimit'
import type { ArchiveContent, ArchiveKind, ArchiveResponse, PublicProposal, StoredProposal, VersionMetadata } from '../src/league-data.js'
import { HttpError } from './http.js'

let redis: Redis | undefined
const prefix = '{draftyrasty:v1}'
const proposalsKey = `${prefix}:proposals`
const seedKey = `${prefix}:proposals-seeded`

export function connection() {
  if (!redis) {
    const { KV_REST_API_URL, KV_REST_API_TOKEN, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN } = process.env
    const [url, token] = KV_REST_API_URL && KV_REST_API_TOKEN
      ? [KV_REST_API_URL, KV_REST_API_TOKEN]
      : [UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN]
    if (!url || !token) throw new HttpError(503, 'League storage is not configured.')
    redis = new Redis({ url, token, enableTelemetry: false, enableAutoPipelining: false })
  }
  return redis
}

const limiters = new Map<string, Ratelimit>()

export async function limitRequest(scope: 'submit' | 'admin', ip: string) {
  let limiter = limiters.get(scope)
  if (!limiter) {
    limiter = new Ratelimit({
      redis: connection(),
      limiter: Ratelimit.fixedWindow(scope === 'submit' ? 5 : 20, scope === 'submit' ? '10 m' : '1 m'),
      prefix: `${prefix}:limit:${scope}`,
      ephemeralCache: false,
      timeout: 0,
    })
    limiters.set(scope, limiter)
  }
  const result = await limiter.limit(ip)
  if (!result.success) throw new HttpError(429, 'Too many requests. Please wait and try again.')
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
  return proposals.flatMap(({ id, season, title, description, rationale, status, votes }) =>
    status === 'submitted' ? [] : [{ id, season, title, description, rationale, status, votes }],
  )
}

export async function createProposal(proposal: StoredProposal) {
  if (!await connection().hsetnx(proposalsKey, proposal.id, proposal)) throw new Error('Duplicate proposal ID')
}

export async function updateProposal(update: Pick<StoredProposal, 'id' | 'status' | 'votes'>) {
  const updated = await connection().eval<unknown[], number>(`
    local raw = redis.call('HGET', KEYS[1], ARGV[1])
    if not raw then return 0 end
    local proposal = cjson.decode(raw)
    proposal.status = ARGV[2]
    proposal.votes = cjson.decode(ARGV[3])
    redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(proposal))
    return 1
  `, [proposalsKey], [update.id, update.status, JSON.stringify(update.votes)])
  if (!updated) throw new HttpError(404, 'That proposal does not exist.')
}

export async function deleteProposal(id: string) {
  if (!await connection().hdel(proposalsKey, id)) throw new HttpError(404, 'That proposal does not exist.')
}
