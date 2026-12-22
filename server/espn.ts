import type { SeasonStandings, TeamStanding } from '../src/league-data.js'
import { HttpError } from './http.js'
import { standings as validateStandings } from './validation.js'

const espnBase = 'https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl'
const views = 'view=mTeam&view=mStandings&view=mSettings'
const batchSize = 5

export interface EspnImportOptions {
  leagueId: string
  swid?: string
  espnS2?: string
  currentYear?: number
  fetchImpl?: typeof fetch
}

export interface EspnImportResult {
  leagueId: string
  leagueName: string | null
  standings: SeasonStandings[]
  skippedSeasons: number[]
}

interface EspnMember {
  id?: string
  firstName?: string
  lastName?: string
  displayName?: string
}

interface EspnRecord {
  wins?: number
  losses?: number
  ties?: number
  pointsFor?: number
  pointsAgainst?: number
}

interface EspnTeam {
  id?: number
  name?: string
  location?: string
  nickname?: string
  primaryOwner?: string
  owners?: string[]
  rankCalculatedFinal?: number
  rankFinal?: number
  record?: { overall?: EspnRecord }
}

interface EspnLeaguePayload {
  id?: number
  seasonId?: number
  settings?: { name?: string }
  status?: { previousSeasons?: number[] }
  members?: EspnMember[]
  teams?: EspnTeam[]
}

function cleanText(value: unknown) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

function roundPoints(value: unknown) {
  const n = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
  return Math.round(n * 100) / 100
}

function normalizeCookieValue(value: string | undefined, label: string) {
  if (!value) return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (/[\r\n;]/.test(trimmed) || trimmed.length > 2048) {
    throw new HttpError(400, `${label} is not a valid cookie value.`)
  }
  return trimmed
}

function buildHeaders(swid?: string, espnS2?: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  const cleanSwid = normalizeCookieValue(swid, 'SWID')
  const cleanS2 = normalizeCookieValue(espnS2, 'espn_s2')
  const parts: string[] = []
  if (cleanSwid) {
    const formatted = cleanSwid.startsWith('{') && cleanSwid.endsWith('}') ? cleanSwid : `{${cleanSwid}}`
    parts.push(`SWID=${formatted}`)
  }
  if (cleanS2) parts.push(`espn_s2=${cleanS2}`)
  if (parts.length) headers.Cookie = parts.join('; ')
  return headers
}

function seasonUrl(leagueId: string, year: number) {
  return year >= 2018
    ? `${espnBase}/seasons/${year}/segments/0/leagues/${leagueId}?${views}`
    : `${espnBase}/leagueHistory/${leagueId}?seasonId=${year}&${views}`
}

async function fetchSeason(
  leagueId: string,
  year: number,
  headers: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<EspnLeaguePayload | null> {
  let response: Response
  try {
    response = await fetchImpl(seasonUrl(leagueId, year), {
      headers,
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new HttpError(502, 'Could not reach ESPN Fantasy Football. Please try again.')
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError(400, 'ESPN rejected the request. For private leagues, check your SWID and espn_s2 cookies.')
  }
  if (response.status === 404) return null
  if (!response.ok) {
    throw new HttpError(502, `ESPN returned HTTP ${response.status} for season ${year}.`)
  }
  const raw: unknown = await response.json()
  const payload = Array.isArray(raw) ? raw[0] : raw
  if (!payload || typeof payload !== 'object') return null
  return payload as EspnLeaguePayload
}

const ownerAliases: Record<string, string> = {
  'michael mayer': 'Mike Mayer',
}

function memberName(member: EspnMember | undefined) {
  if (!member) return 'Unknown'
  const full = [cleanText(member.firstName), cleanText(member.lastName)].filter(Boolean).join(' ')
  const raw = (full || cleanText(member.displayName) || 'Unknown').slice(0, 100)
  return ownerAliases[raw.toLowerCase()] ?? raw
}

export function parseEspnSeason(year: number, payload: EspnLeaguePayload): SeasonStandings | null {
  const rawTeams = Array.isArray(payload.teams) ? payload.teams : []
  if (rawTeams.length === 0) return null

  const members = new Map<string, EspnMember>()
  for (const member of payload.members ?? []) {
    if (member.id) members.set(member.id, member)
  }

  const finishes = new Set<number>()
  for (const team of rawTeams) {
    const finish = team.rankCalculatedFinal || team.rankFinal || 0
    if (!Number.isInteger(finish) || finish < 1 || finish > rawTeams.length || finishes.has(finish)) {
      return null
    }
    finishes.add(finish)
  }

  const usedNames = new Set<string>()
  const teams: TeamStanding[] = rawTeams.map((team, index) => {
    const ownerId = team.primaryOwner ?? team.owners?.[0]
    const owner = memberName(ownerId ? members.get(ownerId) : undefined)
    const fallbackName = `Team ${team.id ?? index + 1}`
    let name = cleanText(team.name) || cleanText(`${team.location ?? ''} ${team.nickname ?? ''}`) || fallbackName
    name = name.slice(0, 100)
    if (usedNames.has(name.toLowerCase())) {
      const suffix = ` (#${team.id ?? index + 1})`
      name = `${name.slice(0, 100 - suffix.length)}${suffix}`
    }
    usedNames.add(name.toLowerCase())

    const overall = team.record?.overall
    return {
      team: name,
      owner,
      wins: Math.max(0, Math.trunc(overall?.wins ?? 0)),
      losses: Math.max(0, Math.trunc(overall?.losses ?? 0)),
      ties: Math.max(0, Math.trunc(overall?.ties ?? 0)),
      pf: roundPoints(overall?.pointsFor),
      pa: roundPoints(overall?.pointsAgainst),
      finish: (team.rankCalculatedFinal || team.rankFinal) as number,
    }
  })

  teams.sort((a, b) => a.finish - b.finish)
  return { season: year, teams }
}

export async function importEspnStandings(options: EspnImportOptions): Promise<EspnImportResult> {
  const leagueId = options.leagueId.trim()
  if (!/^\d{1,12}$/.test(leagueId)) {
    throw new HttpError(400, 'ESPN League ID must be a number (1 to 12 digits).')
  }
  const headers = buildHeaders(options.swid, options.espnS2)
  const fetchImpl = options.fetchImpl ?? fetch
  const startYear = options.currentYear ?? new Date().getUTCFullYear()

  let latest: EspnLeaguePayload | null = null
  let latestYear = startYear
  for (const year of [startYear, startYear - 1, startYear - 2]) {
    const candidate = await fetchSeason(leagueId, year, headers, fetchImpl)
    if (candidate && candidate.id) {
      latest = candidate
      latestYear = candidate.seasonId ?? year
      break
    }
  }
  if (!latest) {
    throw new HttpError(404, 'ESPN league not found. Check the League ID.')
  }

  const allYears = [...new Set([latestYear, ...(latest.status?.previousSeasons ?? [])])]
    .filter((year) => Number.isInteger(year) && year >= 1900 && year <= 9999)
    .sort((a, b) => b - a)

  const payloads = new Map<number, EspnLeaguePayload | null>([[latestYear, latest]])
  const remaining = allYears.filter((year) => year !== latestYear)

  for (let index = 0; index < remaining.length; index += batchSize) {
    const batch = remaining.slice(index, index + batchSize)
    const results = await Promise.all(
      batch.map(async (year) => [year, await fetchSeason(leagueId, year, headers, fetchImpl)] as const),
    )
    for (const [year, payload] of results) payloads.set(year, payload)
  }

  const parsed: SeasonStandings[] = []
  const skippedSeasons: number[] = []
  for (const year of allYears) {
    const payload = payloads.get(year)
    const season = payload ? parseEspnSeason(year, payload) : null
    if (season) parsed.push(season)
    else skippedSeasons.push(year)
  }

  if (parsed.length === 0) {
    throw new HttpError(404, 'No completed seasons were found for that ESPN league.')
  }

  return {
    leagueId,
    leagueName: cleanText(latest.settings?.name) || null,
    standings: validateStandings(parsed),
    skippedSeasons,
  }
}
