import {
  archiveKinds, proposalStatuses,
  type ArchiveKind, type SeasonStandings, type TeamStanding, type Votes, type ProposalStatus,
} from '../src/league-data.js'
import { HttpError } from './http.js'

export function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (
    typeof value !== 'object' || value === null || Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  ) throw new HttpError(400, 'Unexpected request fields.')
  return value as Record<string, unknown>
}

function text(value: unknown, label: string, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new HttpError(400, `${label} must have between 1 and ${max} characters.`)
  }
  return value.trim()
}

function number(value: unknown, label: string, max: number, integer = true, min = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new HttpError(400, `${label} must be ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}.`)
  }
  return value
}

export function archiveKind(value: unknown): ArchiveKind {
  if (typeof value === 'string' && archiveKinds.some((kind) => kind === value)) return value as ArchiveKind
  throw new HttpError(400, 'Choose constitution or standings.')
}

export function archiveVersion(value: string | null) {
  if (value === null) return undefined
  if (/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))) return Number(value)
  throw new HttpError(400, 'Choose a valid version number.')
}

export function standings(value: unknown): SeasonStandings[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) {
    throw new HttpError(400, 'Standings must be an array of 1 to 200 seasons.')
  }
  const years = new Set<number>()
  return value.map((entry: unknown) => {
    const raw = object(entry, ['season', 'teams'])
    const season = number(raw.season, 'Season', 9999, true, 1900)
    if (years.has(season)) throw new HttpError(400, `Season ${season} is listed more than once.`)
    years.add(season)
    if (!Array.isArray(raw.teams) || raw.teams.length < 1 || raw.teams.length > 32) {
      throw new HttpError(400, `Season ${season} must have 1 to 32 teams.`)
    }
    const finishes = new Set<number>()
    const names = new Set<string>()
    const totalTeams = raw.teams.length
    const teams = raw.teams.map((entry: unknown): TeamStanding => {
      const row = object(entry, ['team', 'owner', 'wins', 'losses', 'ties', 'pf', 'pa', 'finish'])
      const team = text(row.team, 'Team', 100)
      const finish = number(row.finish, 'Finish', totalTeams, true, 1)
      if (names.has(team.toLowerCase()) || finishes.has(finish)) {
        throw new HttpError(400, `Season ${season} cannot have duplicate team names or finishes.`)
      }
      names.add(team.toLowerCase())
      finishes.add(finish)
      return {
        team,
        owner: text(row.owner, 'Owner', 100),
        wins: number(row.wins, 'Wins', 99),
        losses: number(row.losses, 'Losses', 99),
        ties: number(row.ties, 'Ties', 99),
        pf: number(row.pf, 'Points for', 1_000_000, false),
        pa: number(row.pa, 'Points against', 1_000_000, false),
        finish,
      }
    })
    return { season, teams }
  })
}

export function publication(value: unknown) {
  const input = object(value, ['action', 'kind', 'note', 'content'])
  const kind = archiveKind(input.kind)
  const note = text(input.note, 'Change note', 240)
  return kind === 'constitution'
    ? { kind, note, content: text(input.content, 'Constitution', 100_000) }
    : { kind, note, content: standings(input.content) }
}

function optionalText(value: unknown, label: string, max: number) {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || value.length > max) {
    throw new HttpError(400, `${label} must be at most ${max} characters.`)
  }
  return value.trim() || undefined
}

export function espnImport(value: unknown): { leagueId?: string; swid?: string; espnS2?: string } {
  const input = object(value, ['action', 'leagueId', 'swid', 'espnS2'])
  return {
    leagueId: optionalText(input.leagueId, 'ESPN League ID', 12),
    swid: optionalText(input.swid, 'SWID', 256),
    espnS2: optionalText(input.espnS2, 'espn_s2', 2048),
  }
}

export function proposalId(value: unknown) {
  if (typeof value === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(value)) return value
  throw new HttpError(400, 'Invalid proposal ID.')
}

export function proposalUpdate(value: unknown): { id: string; status: ProposalStatus; votes: Votes } {
  const input = object(value, ['action', 'id', 'status', 'votes'])
  const status = proposalStatuses.find((candidate) => candidate === input.status)
  if (!status) throw new HttpError(400, 'Choose a valid proposal status.')
  const votes = object(input.votes, ['yes', 'no', 'abstain'])
  return {
    id: proposalId(input.id), status,
    votes: {
      yes: number(votes.yes, 'Yes votes', 1000),
      no: number(votes.no, 'No votes', 1000),
      abstain: number(votes.abstain, 'Abstentions', 1000),
    },
  }
}
