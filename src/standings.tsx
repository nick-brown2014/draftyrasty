import { useState } from 'react'
import standings from './data/standings.json'

const seasons = [...standings].sort((a, b) => b.season - a.season)
const points = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })

export function Standings() {
  const [year, setYear] = useState(seasons[0]?.season)
  const season = seasons.find(({ season }) => season === year)

  return <>
    <header className="page-heading">
      <p className="eyebrow">The record book</p>
      <h1>Historical standings</h1>
      <p>Final finishes, regular-season records, and every league champion.</p>
    </header>
    <div className="standings-grid">
      <section className="panel" aria-labelledby="final-standings">
        <div className="section-line">
          <h2 id="final-standings">Final standings</h2>
          {seasons.length > 0 && <label className="season-picker">Season
            <select value={year} onChange={(event) => setYear(Number(event.target.value))}>
              {seasons.map(({ season }) => <option key={season}>{season}</option>)}
            </select>
          </label>}
        </div>
        {season ? <div className="table-scroll" tabIndex={0} role="region" aria-label={`${season.season} standings table`}>
          <table>
            <thead><tr>{['Finish', 'Team', 'Owner', 'W-L-T', 'PF', 'PA'].map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
            <tbody>{[...season.teams].sort((a, b) => a.finish - b.finish).map((team) =>
              <tr key={team.team} className={team.finish === 1 ? 'champion' : undefined}>
                <td>{team.finish}</td>
                <th scope="row">{team.team}{team.finish === 1 && <span className="champion-label">Champion</span>}</th>
                <td>{team.owner}</td>
                <td>{team.wins}-{team.losses}-{team.ties}</td>
                <td>{points.format(team.pf)}</td>
                <td>{points.format(team.pa)}</td>
              </tr>,
            )}</tbody>
          </table>
        </div> : <p>No standings have been published yet.</p>}
      </section>
      <aside className="panel" aria-labelledby="champions">
        <p className="eyebrow">Trophy case</p>
        <h2 id="champions">All-time champions</h2>
        {seasons.length ? <ul className="champions-list">{seasons.flatMap(({ season, teams }) =>
          teams.filter(({ finish }) => finish === 1).map((team) => <li key={`${season}-${team.team}`}>
            <span className="champion-year">{season}</span>
            <div><strong>{team.team}</strong><br /><span>{team.owner}</span></div>
          </li>),
        )}</ul> : <p>No champions recorded yet.</p>}
      </aside>
    </div>
  </>
}
