import { useEffect } from 'react'
import { useLocation } from 'react-router'
import type { ArchiveResponse } from './league-data'
import { LeagueMarkdown } from './Markdown'
import { archiveUrl, useRemote } from './remote'

export function LoadState({ error, retry }: { error?: string; retry: () => void }) {
  return <div className="panel">{error
    ? <><p role="alert">{error}</p><button className="action-button" type="button" onClick={retry}>Try again</button></>
    : <p role="status">Loading league data…</p>}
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
  const { data, error, retry } = useRemote<ArchiveResponse<'constitution'>>(archiveUrl('constitution'))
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
    {!data ? <LoadState error={error} retry={retry} />
      : data.current ? <div className="panel rulebook"><LeagueMarkdown contents>{data.current.content}</LeagueMarkdown></div>
      : <p className="panel">No constitution has been published yet.</p>}
  </article>
}
