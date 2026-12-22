import { useEffect } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { formatDate } from './content'
import type { ArchiveKind, ArchiveResponse, VersionMetadata } from './league-data'
import { LeagueMarkdown } from './Markdown'
import { archiveUrl, useRemote } from './remote'

export function LoadState({ error, retry }: { error?: string; retry: () => void }) {
  return <div className="panel">{error
    ? <><p role="alert">{error}</p><button className="action-button" type="button" onClick={retry}>Try again</button></>
    : <p role="status">Loading league data…</p>}
  </div>
}

export function useArchive<K extends ArchiveKind>(kind: K) {
  const [params, setParams] = useSearchParams()
  const requested = params.get('version')
  const remote = useRemote<ArchiveResponse<K>>(archiveUrl(kind, requested))
  return {
    ...remote,
    chooseVersion: (version: string) => {
      const query = new URLSearchParams(params)
      if (version === 'latest') query.delete('version')
      else query.set('version', version)
      setParams(query)
    },
    selectValue: requested ?? 'latest',
  }
}

export function VersionPicker({ versions, current, value, onChange }: {
  versions: VersionMetadata[]
  current: VersionMetadata
  value: string
  onChange: (version: string) => void
}) {
  return <div className="panel version-bar">
    <div><strong>Version {current.version}</strong><p className="muted">{formatDate(current.createdAt)} · {current.note}</p></div>
    <label className="season-picker">Version
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="latest">Latest (v{versions[0].version})</option>
        {versions.map(({ version, createdAt }) => <option value={version} key={version}>v{version} · {formatDate(createdAt)}</option>)}
      </select>
    </label>
  </div>
}

export function scrollToFragment(hash: string) {
  try {
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView()
  } catch {
    // A malformed URL fragment has no matching heading.
  }
}

export function Constitution() {
  const { data, error, retry, chooseVersion, selectValue } = useArchive('constitution')
  const { hash } = useLocation()
  useEffect(() => {
    if (data?.current && hash) scrollToFragment(hash)
  }, [data, hash])
  return <article className="reading-width">
    <header className="page-heading">
      <p className="eyebrow">The rulebook</p>
      <h1>Constitution</h1>
      <p>League rules, from draft day to the championship.</p>
    </header>
    {!data ? <>
      <LoadState error={error} retry={retry} />
      {error && selectValue !== 'latest' && <button className="action-button archive-reset" onClick={() => chooseVersion('latest')}>Show latest version</button>}
    </> : data.current ? <>
      <VersionPicker versions={data.versions} current={data.current} value={selectValue} onChange={chooseVersion} />
      <div className="panel rulebook"><LeagueMarkdown contents>{data.current.content}</LeagueMarkdown></div>
    </> : <p className="panel">No constitution has been published yet.</p>}
  </article>
}
