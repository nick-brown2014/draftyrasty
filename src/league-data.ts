const ownerAliases: Record<string, string> = {
  'michael mayer': 'Mike Mayer',
}

export function normalizeOwnerName(value: string): string {
  const cleaned = value.replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'Unknown'
  const aliased = ownerAliases[cleaned.toLowerCase()] ?? cleaned
  return aliased.replace(/(^|\s)(\S)/g, (_, space: string, char: string) => `${space}${char.toUpperCase()}`)
}

export const archiveKinds = ['constitution', 'standings'] as const
export type ArchiveKind = (typeof archiveKinds)[number]

export interface TeamStanding {
  team: string
  owner: string
  wins: number
  losses: number
  ties: number
  pf: number
  pa: number
  finish: number
}

export interface SeasonStandings {
  season: number
  teams: TeamStanding[]
}

export interface ArchiveContent {
  constitution: string
  standings: SeasonStandings[]
}

export interface VersionMetadata {
  version: number
  createdAt: string
  note: string
}

export interface ArchiveResponse<K extends ArchiveKind> {
  versions: VersionMetadata[]
  current: (VersionMetadata & { content: ArchiveContent[K] }) | null
}

export const proposalStatuses = ['submitted', 'pending vote', 'passed', 'failed'] as const
export type ProposalStatus = (typeof proposalStatuses)[number]
export type Votes = Record<'yes' | 'no' | 'abstain', number>

export interface PublicProposal {
  id: string
  season: number
  title: string
  description: string
  rationale: string
  status: ProposalStatus
  votes: Votes
}

export interface StoredProposal extends PublicProposal {
  submitter: string | null
  createdAt: string | null
}
