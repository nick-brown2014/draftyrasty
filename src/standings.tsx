import { useState } from 'react'
import { LoadState, useArchive, VersionPicker } from './archive'
import { normalizeOwnerName, type SeasonStandings, type TeamStanding } from './league-data'

const points = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })

export type SortDirection = 'asc' | 'desc'
export type AllTimeSortColumn = 'rank' | 'owner' | 'seasons' | 'record' | 'pf' | 'pa'
export type SeasonSortColumn = 'finish' | 'team' | 'owner' | 'record' | 'pf' | 'pa'

export interface OwnerAggregate {
  rank: number
  owner: string
  seasons: number
  wins: number
  losses: number
  ties: number
  pf: number
  pa: number
  first: number[]
  second: number[]
  third: number[]
  last: number[]
}

function winPct(wins: number, losses: number, ties: number) {
  const games = wins + losses + ties
  return games > 0 ? (wins + ties * 0.5) / games : 0
}

function compareBestFinishes(a: Omit<OwnerAggregate, 'rank'>, b: Omit<OwnerAggregate, 'rank'>) {
  return (
    b.first.length - a.first.length ||
    b.second.length - a.second.length ||
    b.third.length - a.third.length ||
    a.last.length - b.last.length ||
    winPct(b.wins, b.losses, b.ties) - winPct(a.wins, a.losses, a.ties) ||
    b.wins - a.wins ||
    b.pf - a.pf ||
    a.owner.localeCompare(b.owner)
  )
}

const regularSeasonClogStart = 2023

export function seasonClogWinner({ season, teams }: SeasonStandings): TeamStanding | null {
  if (teams.length <= 1) return null
  if (season >= regularSeasonClogStart) {
    return [...teams].sort((a, b) =>
      winPct(a.wins, a.losses, a.ties) - winPct(b.wins, b.losses, b.ties) ||
      a.wins - b.wins ||
      a.pf - b.pf ||
      b.finish - a.finish,
    )[0]
  }
  return [...teams].sort((a, b) => b.finish - a.finish)[0]
}

export function aggregateStandings(standings: SeasonStandings[]): OwnerAggregate[] {
  const byOwner = new Map<string, Omit<OwnerAggregate, 'rank'>>()
  const chronological = [...standings].sort((a, b) => a.season - b.season)

  for (const entry of chronological) {
    const { season, teams } = entry
    const clogTeam = seasonClogWinner(entry)
    for (const team of teams) {
      const owner = normalizeOwnerName(team.owner)
      const key = owner.toLowerCase()
      const current = byOwner.get(key) ?? {
        owner,
        seasons: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        pf: 0,
        pa: 0,
        first: [],
        second: [],
        third: [],
        last: [],
      }
      current.seasons += 1
      current.wins += team.wins
      current.losses += team.losses
      current.ties += team.ties
      current.pf += team.pf
      current.pa += team.pa
      if (team.finish === 1) current.first.push(season)
      else if (team.finish === 2) current.second.push(season)
      else if (team.finish === 3) current.third.push(season)
      if (team === clogTeam) current.last.push(season)
      byOwner.set(key, current)
    }
  }

  return [...byOwner.values()]
    .sort((a, b) => b.seasons - a.seasons || compareBestFinishes(a, b))
    .map((row, index) => ({ ...row, rank: index + 1 }))
}

export function sortAllTimeRows(rows: OwnerAggregate[], column: AllTimeSortColumn, direction: SortDirection): OwnerAggregate[] {
  const factor = direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    let cmp = 0
    switch (column) {
      case 'rank':
        cmp = a.rank - b.rank
        break
      case 'owner':
        cmp = a.owner.localeCompare(b.owner)
        break
      case 'seasons':
        cmp = a.seasons - b.seasons || (direction === 'desc' ? -compareBestFinishes(a, b) : compareBestFinishes(a, b))
        break
      case 'record':
        cmp = winPct(a.wins, a.losses, a.ties) - winPct(b.wins, b.losses, b.ties) || a.wins - b.wins || b.losses - a.losses
        break
      case 'pf':
        cmp = a.pf - b.pf
        break
      case 'pa':
        cmp = a.pa - b.pa
        break
    }
    return cmp * factor || a.rank - b.rank
  })
}

export function sortSeasonTeams(teams: TeamStanding[], column: SeasonSortColumn, direction: SortDirection): TeamStanding[] {
  const factor = direction === 'asc' ? 1 : -1
  return [...teams].sort((a, b) => {
    let cmp = 0
    switch (column) {
      case 'finish':
        cmp = a.finish - b.finish
        break
      case 'team':
        cmp = a.team.localeCompare(b.team)
        break
      case 'owner':
        cmp = normalizeOwnerName(a.owner).localeCompare(normalizeOwnerName(b.owner))
        break
      case 'record':
        cmp = winPct(a.wins, a.losses, a.ties) - winPct(b.wins, b.losses, b.ties) || a.wins - b.wins || b.losses - a.losses
        break
      case 'pf':
        cmp = a.pf - b.pf
        break
      case 'pa':
        cmp = a.pa - b.pa
        break
    }
    return cmp * factor || a.finish - b.finish
  })
}

const medalStyles = {
  1: { fill: '#eab839', rim: '#b88214', text: '#5c3c00', ribbon: '#244536', label: '1st place' },
  2: { fill: '#cfd6de', rim: '#84909c', text: '#2e3842', ribbon: '#244536', label: '2nd place' },
  3: { fill: '#d38a56', rim: '#965428', text: '#4a250d', ribbon: '#244536', label: '3rd place' },
} as const

function MedalIcon({ place, season }: { place: 1 | 2 | 3; season?: number }) {
  const style = medalStyles[place]
  const label = season ? `${style.label} (${season})` : style.label
  return (
    <span className="award-icon" title={label} aria-label={label} role="img">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M7 2h4l1 7H9L7 2Zm10 0h-4l-1 7h3l2-7Z" fill={style.ribbon} />
        <circle cx="12" cy="14.5" r="7" fill={style.fill} stroke={style.rim} strokeWidth="1.5" />
        <text x="12" y="17.8" textAnchor="middle" fontSize="9.5" fontWeight="800" fill={style.text} fontFamily="system-ui, sans-serif">{place}</text>
      </svg>
    </span>
  )
}

function WoodenClogIcon({ season }: { season?: number }) {
  const label = season ? `Last place (${season})` : 'Last place'
  return (
    <span className="award-icon" title={label} aria-label={label} role="img">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M3.5 11.5c0-1.6 1.2-2.8 2.8-2.8h4.2c1.2 0 2.1.7 2.8 1.8.9 1.4 2.4 2.1 4.4 1.8 1.4-.2 2.6-.9 3.3-1.6.5.8.6 2 .2 3.2-.7 2.2-2.7 3.8-5.4 4.1H6.2c-1.7 0-2.7-1.1-2.7-2.6v-3.9Z"
          fill="#c98b49"
          stroke="#6b3e17"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <ellipse cx="7.4" cy="10.4" rx="2.7" ry="1.4" fill="#522f12" />
        <path d="M4.2 16.3h12.2c1.8 0 3.3-.6 4.2-1.7" fill="none" stroke="#8a5220" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    </span>
  )
}

function OwnerAwards({ first, second, third, last }: Pick<OwnerAggregate, 'first' | 'second' | 'third' | 'last'>) {
  if (!first.length && !second.length && !third.length && !last.length) return null
  return (
    <span className="owner-awards">
      {first.map((season) => <MedalIcon key={`1-${season}`} place={1} season={season} />)}
      {second.map((season) => <MedalIcon key={`2-${season}`} place={2} season={season} />)}
      {third.map((season) => <MedalIcon key={`3-${season}`} place={3} season={season} />)}
      {last.map((season) => <WoodenClogIcon key={`last-${season}`} season={season} />)}
    </span>
  )
}

function SortHeader<C extends string>({ label, column, activeColumn, direction, onSort }: {
  label: string
  column: C
  activeColumn: C
  direction: SortDirection
  onSort: (column: C) => void
}) {
  const active = activeColumn === column
  const ariaSort = active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'
  return (
    <th scope="col" aria-sort={ariaSort}>
      <button type="button" className={active ? 'sort-button active' : 'sort-button'} onClick={() => onSort(column)}>
        <span>{label}</span>
        <span className="sort-indicator" aria-hidden="true">{active ? (direction === 'asc' ? '▲' : '▼') : '⇅'}</span>
      </button>
    </th>
  )
}

const allTimeColumns: { key: AllTimeSortColumn; label: string; initialDirection: SortDirection }[] = [
  { key: 'rank', label: 'Rank', initialDirection: 'asc' },
  { key: 'owner', label: 'Owner', initialDirection: 'asc' },
  { key: 'seasons', label: 'Seasons', initialDirection: 'desc' },
  { key: 'record', label: 'W-L-T', initialDirection: 'desc' },
  { key: 'pf', label: 'PF', initialDirection: 'desc' },
  { key: 'pa', label: 'PA', initialDirection: 'desc' },
]

const seasonColumns: { key: SeasonSortColumn; label: string; initialDirection: SortDirection }[] = [
  { key: 'finish', label: 'Finish', initialDirection: 'asc' },
  { key: 'team', label: 'Team', initialDirection: 'asc' },
  { key: 'owner', label: 'Owner', initialDirection: 'asc' },
  { key: 'record', label: 'W-L-T', initialDirection: 'desc' },
  { key: 'pf', label: 'PF', initialDirection: 'desc' },
  { key: 'pa', label: 'PA', initialDirection: 'desc' },
]

export function Standings() {
  const { data, error, retry, chooseVersion, selectValue } = useArchive('standings')
  return <>
    <header className="page-heading">
      <p className="eyebrow">The record book</p>
      <h1>Historical standings</h1>
      <p>All-time finishes, medals, wooden clogs, and season-by-season records.</p>
    </header>
    {!data ? <>
      <LoadState error={error} retry={retry} />
      {error && selectValue !== 'latest' && <button className="action-button archive-reset" onClick={() => chooseVersion('latest')}>Show latest version</button>}
    </> : data.current ? <>
      <VersionPicker versions={data.versions} current={data.current} value={selectValue} onChange={chooseVersion} />
      <StandingsTable key={data.current.version} standings={data.current.content} />
    </> : <p className="panel">No standings have been published yet.</p>}
  </>
}

export function StandingsTable({ standings }: { standings: SeasonStandings[] }) {
  const seasons = [...standings].sort((a, b) => b.season - a.season)
  const [selected, setSelected] = useState<'all-time' | number>('all-time')
  const [allTimeSort, setAllTimeSort] = useState<{ column: AllTimeSortColumn; direction: SortDirection }>({ column: 'seasons', direction: 'desc' })
  const [seasonSort, setSeasonSort] = useState<{ column: SeasonSortColumn; direction: SortDirection }>({ column: 'finish', direction: 'asc' })

  const season = selected === 'all-time' ? undefined : seasons.find(({ season }) => season === selected)
  const allTime = sortAllTimeRows(aggregateStandings(standings), allTimeSort.column, allTimeSort.direction)
  const seasonClogTeam = season ? seasonClogWinner(season) : null
  const seasonRows = season ? sortSeasonTeams(season.teams, seasonSort.column, seasonSort.direction) : []

  function toggleAllTimeSort(column: AllTimeSortColumn) {
    setAllTimeSort((current) => current.column === column
      ? { column, direction: current.direction === 'desc' ? 'asc' : 'desc' }
      : { column, direction: allTimeColumns.find((entry) => entry.key === column)?.initialDirection ?? 'desc' })
  }

  function toggleSeasonSort(column: SeasonSortColumn) {
    setSeasonSort((current) => current.column === column
      ? { column, direction: current.direction === 'desc' ? 'asc' : 'desc' }
      : { column, direction: seasonColumns.find((entry) => entry.key === column)?.initialDirection ?? 'desc' })
  }

  function handleSelectView(value: string) {
    setSelected(value === 'all-time' ? 'all-time' : Number(value))
    setAllTimeSort({ column: 'seasons', direction: 'desc' })
    setSeasonSort({ column: 'finish', direction: 'asc' })
  }

  return <div className="standings-grid">
    <section className="panel" aria-labelledby="final-standings">
      <div className="section-line">
        <h2 id="final-standings">{selected === 'all-time' ? 'All-time standings' : `${selected} standings`}</h2>
        {seasons.length > 0 && <label className="season-picker">View
          <select value={String(selected)} onChange={(event) => handleSelectView(event.target.value)}>
            <option value="all-time">All-time</option>
            {seasons.map(({ season }) => <option key={season} value={String(season)}>{season}</option>)}
          </select>
        </label>}
      </div>
      {seasons.length === 0 ? <p>No standings have been published yet.</p> : selected === 'all-time' ? <>
        <p className="award-legend muted">
          <span><MedalIcon place={1} /> 1st</span>
          <span><MedalIcon place={2} /> 2nd</span>
          <span><MedalIcon place={3} /> 3rd</span>
          <span><WoodenClogIcon /> Last</span>
        </p>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="All-time standings table">
          <table>
            <thead><tr>{allTimeColumns.map(({ key, label }) =>
              <SortHeader key={key} label={label} column={key} activeColumn={allTimeSort.column} direction={allTimeSort.direction} onSort={toggleAllTimeSort} />,
            )}</tr></thead>
            <tbody>{allTime.map((row) =>
              <tr key={row.owner}>
                <td>{row.rank}</td>
                <th scope="row">
                  <span className="owner-cell">
                    <span className="owner-name">{row.owner}</span>
                    <OwnerAwards first={row.first} second={row.second} third={row.third} last={row.last} />
                  </span>
                </th>
                <td>{row.seasons}</td>
                <td>{row.wins}-{row.losses}-{row.ties}</td>
                <td>{points.format(row.pf)}</td>
                <td>{points.format(row.pa)}</td>
              </tr>,
            )}</tbody>
          </table>
        </div>
      </> : season ? <div className="table-scroll" tabIndex={0} role="region" aria-label={`${season.season} standings table`}>
        <table>
          <thead><tr>{seasonColumns.map(({ key, label }) =>
            <SortHeader key={key} label={label} column={key} activeColumn={seasonSort.column} direction={seasonSort.direction} onSort={toggleSeasonSort} />,
          )}</tr></thead>
          <tbody>{seasonRows.map((team) => {
            const owner = normalizeOwnerName(team.owner)
            return <tr key={team.team} className={team.finish === 1 ? 'champion' : undefined}>
              <td>{team.finish}</td>
              <th scope="row">{team.team}{team.finish === 1 && <span className="champion-label">Champion</span>}</th>
              <td>
                <span className="owner-cell">
                  <span className="owner-name">{owner}</span>
                  {team.finish === 1 && <MedalIcon place={1} season={season.season} />}
                  {team.finish === 2 && <MedalIcon place={2} season={season.season} />}
                  {team.finish === 3 && <MedalIcon place={3} season={season.season} />}
                  {team === seasonClogTeam && <WoodenClogIcon season={season.season} />}
                </span>
              </td>
              <td>{team.wins}-{team.losses}-{team.ties}</td>
              <td>{points.format(team.pf)}</td>
              <td>{points.format(team.pa)}</td>
            </tr>
          })}</tbody>
        </table>
      </div> : <p>No standings have been published yet.</p>}
    </section>
    <aside className="panel" aria-labelledby="champions">
      <p className="eyebrow">Trophy case</p>
      <h2 id="champions">All-time champions</h2>
      {seasons.length ? <ul className="champions-list">{seasons.flatMap(({ season, teams }) =>
        teams.filter(({ finish }) => finish === 1).map((team) => <li key={`${season}-${team.team}`}>
          <span className="champion-year">{season}</span>
          <div><strong>{team.team}</strong><br /><span>{normalizeOwnerName(team.owner)}</span></div>
        </li>),
      )}</ul> : <p>No champions recorded yet.</p>}
    </aside>
  </div>
}
