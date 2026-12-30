import { useState, type FormEvent } from 'react'
import { LoadState } from './archive'
import { formatDate } from './content'
import {
  type ArchiveContent, type ArchiveKind, type ArchiveResponse, type Post, type SeasonStandings, type StoredProposal, type VersionMetadata,
} from './league-data'
import { LeagueMarkdown } from './Markdown'
import { slugify, validatePost } from './post-fields'
import { archiveUrl, jsonRequest, useRemote } from './remote'
import { StandingsTable } from './standings'

function adminRequest<T>(password: string, body: object) {
  return jsonRequest<T>('/api/admin', {
    method: 'POST',
    headers: { Authorization: `Bearer ${password}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

type Feedback = { error?: boolean; text: string }
type Section = ArchiveKind | 'posts' | 'proposals'
const sections: Record<Section, string> = { posts: 'Blog posts', constitution: 'Constitution', standings: 'Standings', proposals: 'Proposals' }

function FeedbackMessage({ feedback }: { feedback?: Feedback }) {
  return feedback ? <p className={feedback.error ? 'feedback error' : 'feedback'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p> : null
}

function failure(error: unknown): Feedback {
  return { error: true, text: error instanceof Error ? error.message : 'The request failed. Please try again.' }
}

export function Admin() {
  const [password, setPassword] = useState('')
  const [proposals, setProposals] = useState<StoredProposal[]>([])
  const [section, setSection] = useState<Section>('posts')
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending) return
    const form = event.currentTarget
    const supplied = String(new FormData(form).get('password') ?? '')
    setSending(true)
    setFeedback(undefined)
    try {
      const data = await adminRequest<{ proposals: StoredProposal[] }>(supplied, { action: 'list-proposals' })
      form.reset()
      setProposals(data.proposals)
      setPassword(supplied)
    } catch (error) {
      setFeedback(failure(error))
    } finally {
      setSending(false)
    }
  }

  function signOut() {
    setPassword('')
    setProposals([])
    setSection('posts')
  }

  return <>
    <header className="page-heading">
      <p className="eyebrow">League business</p>
      <h1>Commissioner admin</h1>
      <p>Publish league records, manage blog posts, and review submitted proposals.</p>
    </header>
    {!password ? <section className="panel reading-width" aria-labelledby="admin-sign-in">
      <h2 id="admin-sign-in">Sign in</h2>
      <form className="admin-form" onSubmit={signIn} method="post">
        <fieldset disabled={sending}>
          <label>Admin password<input name="password" type="password" autoComplete="current-password" maxLength={256} required /></label>
          <button type="submit" className="action-button">{sending ? 'Signing in…' : 'Sign in'}</button>
        </fieldset>
      </form>
      <FeedbackMessage feedback={feedback} />
    </section> : <>
      <div className="admin-toolbar" aria-label="Admin sections">
        {(Object.keys(sections) as Section[]).map((key) =>
          <button key={key} aria-pressed={section === key} type="button" className="action-button secondary" onClick={() => setSection(key)}>{sections[key]}</button>,
        )}
        <button className="action-button secondary" type="button" onClick={signOut}>Sign out</button>
      </div>
      {section === 'posts' ? <PostManager password={password} />
        : section === 'proposals'
          ? <ProposalManager password={password} proposals={proposals} onChange={setProposals} />
          : <ArchiveEditor key={section} kind={section} password={password} />}
    </>}
  </>
}

function ArchiveEditor({ kind, password }: { kind: ArchiveKind; password: string }) {
  const { data, error, retry } = useRemote<ArchiveResponse<ArchiveKind>>(archiveUrl(kind))
  if (!data) return <LoadState error={error} retry={retry} />
  const current = data.current
  const initial = current ? typeof current.content === 'string' ? current.content : JSON.stringify(current.content, null, 2)
    : kind === 'standings' ? '[\n  { "season": 2026, "teams": [] }\n]' : ''
  return <PublicationForm kind={kind} password={password} initial={initial} current={current} versions={data.versions} />
}

type EspnImportResponse = {
  leagueId: string
  leagueName: string | null
  standings: SeasonStandings[]
  skippedSeasons: number[]
}

function EspnImporter({ password, onImport }: {
  password: string
  onImport: (result: EspnImportResponse) => void
}) {
  const [importing, setImporting] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()

  async function importHistory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (importing) return
    const form = event.currentTarget
    const data = new FormData(form)
    const leagueId = String(data.get('leagueId') ?? '').trim()
    const swid = String(data.get('swid') ?? '').trim()
    const espnS2 = String(data.get('espnS2') ?? '').trim()
    setImporting(true)
    setFeedback(undefined)
    try {
      const result = await adminRequest<EspnImportResponse>(password, {
        action: 'import-espn',
        ...(leagueId ? { leagueId } : {}),
        ...(swid ? { swid } : {}),
        ...(espnS2 ? { espnS2 } : {}),
      })
      for (const name of ['swid', 'espnS2']) {
        const input = form.elements.namedItem(name)
        if (input instanceof HTMLInputElement) input.value = ''
      }
      const years = result.standings.map(({ season }) => season)
      const range = years.length > 1 ? `${Math.min(...years)}–${Math.max(...years)}` : String(years[0])
      const skipped = result.skippedSeasons.length ? ` Skipped unfinalized: ${result.skippedSeasons.join(', ')}.` : ''
      onImport(result)
      setFeedback({ text: `Imported ${result.standings.length} seasons (${range}) into the editor below.${skipped} Review and click Publish version to save.` })
    } catch (error) {
      setFeedback(failure(error))
    } finally {
      setImporting(false)
    }
  }

  return <section className="panel reading-width admin-espn" aria-labelledby="import-espn">
    <h2 id="import-espn">Import from ESPN</h2>
    <p className="muted">Fetch completed seasons from ESPN Fantasy Football into the standings editor. Leave fields blank to use server-configured ESPN environment variables.</p>
    <form className="admin-form" onSubmit={importHistory}>
      <fieldset disabled={importing}>
        <label>ESPN League ID
          <input name="leagueId" inputMode="numeric" maxLength={12} placeholder="e.g. 955881 (or leave blank for server default)" />
        </label>
        <div className="admin-espn-cookies">
          <label>SWID cookie (private leagues)
            <input name="swid" type="password" autoComplete="off" maxLength={256} placeholder="Optional" />
          </label>
          <label>espn_s2 cookie (private leagues)
            <input name="espnS2" type="password" autoComplete="off" maxLength={2048} placeholder="Optional" />
          </label>
        </div>
        <div className="admin-actions">
          <button className="action-button secondary" type="submit">{importing ? 'Importing from ESPN…' : 'Import from ESPN'}</button>
        </div>
      </fieldset>
    </form>
    <FeedbackMessage feedback={feedback} />
  </section>
}

function PublicationForm({ kind, password, initial, current, versions: initialVersions }: {
  kind: ArchiveKind
  password: string
  initial: string
  current: VersionMetadata | null
  versions: VersionMetadata[]
}) {
  const [draft, setDraft] = useState(initial)
  const [note, setNote] = useState('')
  const [published, setPublished] = useState(current)
  const [versions, setVersions] = useState(initialVersions)
  const [preview, setPreview] = useState(false)
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()

  function handleEspnImport(result: EspnImportResponse) {
    const years = result.standings.map(({ season }) => season)
    const range = years.length > 1 ? `${Math.min(...years)}-${Math.max(...years)}` : String(years[0])
    setDraft(JSON.stringify(result.standings, null, 2))
    setNote(`Imported ${result.standings.length} seasons (${range}) from ESPN league ${result.leagueId}.`)
    setFeedback(undefined)
  }

  function handleRestore(version: VersionMetadata & { content: ArchiveContent[ArchiveKind] }) {
    setDraft(typeof version.content === 'string' ? version.content : JSON.stringify(version.content, null, 2))
    setNote(`Restored ${sections[kind].toLowerCase()} from version ${version.version}.`)
    setFeedback({ text: `Loaded version ${version.version} into the editor. Review and click Publish version to make it current.` })
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending) return
    let content: unknown = draft
    if (kind === 'standings') {
      try {
        content = JSON.parse(draft)
      } catch {
        setFeedback({ error: true, text: 'Enter valid standings JSON before publishing.' })
        return
      }
    }
    setSending(true)
    setFeedback(undefined)
    try {
      const version = await adminRequest<VersionMetadata>(password, { action: 'publish', kind, note, content })
      setPublished(version)
      setVersions((list) => [version, ...list])
      setNote('')
      setFeedback({ text: `Published ${sections[kind].toLowerCase()} version ${version.version}.` })
    } catch (error) {
      setFeedback(failure(error))
    } finally {
      setSending(false)
    }
  }

  return <>
    {kind === 'standings' && <EspnImporter password={password} onImport={handleEspnImport} />}
    <ArchiveVersionHistory kind={kind} versions={versions} onRestore={handleRestore} />
    <section className="panel reading-width" aria-labelledby="publish-version">
      <h2 id="publish-version">Publish {sections[kind].toLowerCase()}</h2>
      <p className="muted">{published ? `Current: version ${published.version} · ${formatDate(published.createdAt)} · ${published.note}` : 'No versions published.'} Publishing creates a new version and keeps previous versions available.</p>
      <form className="admin-form" onSubmit={publish}>
        <fieldset disabled={sending}>
          <label>Change note<input name="note" maxLength={240} value={note} onChange={(event) => setNote(event.target.value)} required /></label>
          <label>{kind === 'constitution' ? 'Constitution Markdown' : 'Standings JSON'}
            <textarea name="content" rows={14} spellCheck={false} value={draft} onChange={(event) => setDraft(event.target.value)} required />
          </label>
          <div className="admin-actions">
            {kind === 'constitution' && <button className="action-button secondary" type="button" aria-expanded={preview} onClick={() => setPreview(!preview)}>{preview ? 'Hide preview' : 'Preview Markdown'}</button>}
            <button className="action-button" type="submit">{sending ? 'Publishing…' : 'Publish version'}</button>
          </div>
        </fieldset>
      </form>
      <FeedbackMessage feedback={feedback} />
      {preview && <div className="admin-preview"><h3>Preview</h3><LeagueMarkdown>{draft}</LeagueMarkdown></div>}
    </section>
  </>
}

export function ArchiveVersionHistory<K extends ArchiveKind>({ kind, versions, onRestore }: {
  kind: K
  versions: VersionMetadata[]
  onRestore: (version: VersionMetadata & { content: ArchiveContent[K] }) => void
}) {
  const [selected, setSelected] = useState(versions[0]?.version ?? 0)
  const { data, error, retry } = useRemote<ArchiveResponse<K>>(archiveUrl(kind, String(selected)))
  if (versions.length === 0) return null
  return <section className="admin-history" aria-labelledby={`${kind}-version-history`}>
    <div className="panel version-bar">
      <div>
        <h2 id={`${kind}-version-history`}>Version history</h2>
        <p className="muted">Browse previously published {sections[kind].toLowerCase()}. Loading a version copies it into the editor below; publish to make it current.</p>
      </div>
      <label className="season-picker">Version
        <select value={String(selected)} onChange={(event) => setSelected(Number(event.target.value))}>
          {versions.map(({ version, createdAt, note }, index) =>
            <option key={version} value={version}>v{version} · {formatDate(createdAt)} · {note}{index === 0 ? ' (current)' : ''}</option>,
          )}
        </select>
      </label>
      <button className="action-button secondary" type="button" disabled={!data?.current}
        onClick={() => data?.current && onRestore(data.current)}>Load into editor</button>
    </div>
    {!data ? <LoadState error={error} retry={retry} />
      : data.current ? <>
        <p className="muted">Version {data.current.version} · {formatDate(data.current.createdAt)} · {data.current.note}</p>
        {kind === 'standings'
          ? <StandingsTable key={data.current.version} standings={data.current.content as SeasonStandings[]} />
          : <div className="panel rulebook"><LeagueMarkdown>{data.current.content as string}</LeagueMarkdown></div>}
      </> : null}
  </section>
}

function ProposalManager({ password, proposals, onChange }: {
  password: string
  proposals: StoredProposal[]
  onChange: (proposals: StoredProposal[]) => void
}) {
  const [feedback, setFeedback] = useState<Feedback>()
  const [refreshing, setRefreshing] = useState(false)

  async function refresh() {
    setRefreshing(true)
    setFeedback(undefined)
    try {
      const data = await adminRequest<{ proposals: StoredProposal[] }>(password, { action: 'list-proposals' })
      onChange(data.proposals)
    } catch (error) {
      setFeedback(failure(error))
    } finally {
      setRefreshing(false)
    }
  }

  return <section aria-labelledby="manage-proposals">
    <div className="section-line">
      <h2 id="manage-proposals">Manage proposals</h2>
      <button className="action-button secondary" type="button" disabled={refreshing} onClick={refresh}>{refreshing ? 'Refreshing…' : 'Refresh proposals'}</button>
    </div>
    <p className="muted">Proposals are public as soon as they're submitted. Delete any that shouldn't be listed.</p>
    <FeedbackMessage feedback={feedback} />
    {proposals.length === 0 && <p className="panel">No proposals received.</p>}
    {proposals.map((proposal) => <ProposalEditor
      key={proposal.id}
      password={password}
      proposal={proposal}
      onDelete={() => {
        onChange(proposals.filter(({ id }) => id !== proposal.id))
        setFeedback({ text: 'Proposal deleted.' })
      }}
    />)}
  </section>
}

function ProposalEditor({ password, proposal, onDelete }: {
  password: string
  proposal: StoredProposal
  onDelete: () => void
}) {
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()
  const { id } = proposal

  async function remove() {
    if (sending || !window.confirm(`Delete “${proposal.title}”? This cannot be undone.`)) return
    setSending(true)
    setFeedback(undefined)
    try {
      await adminRequest(password, { action: 'delete-proposal', id })
      onDelete()
    } catch (error) {
      setFeedback(failure(error))
    } finally {
      setSending(false)
    }
  }

  return <article className="panel proposal-card">
    <h3>{proposal.title}</h3>
    <p className="muted">{proposal.season} · {proposal.submitter ?? 'Imported proposal'}{proposal.createdAt ? ` · ${formatDate(proposal.createdAt)}` : ''}</p>
    <p>{proposal.description}</p>
    <p><strong>Rationale:</strong> {proposal.rationale}</p>
    <div className="admin-actions">
      <button className="action-button secondary" type="button" disabled={sending} onClick={remove}>Delete proposal</button>
    </div>
    <FeedbackMessage feedback={feedback} />
  </article>
}

function todayLocalDate() {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function PostManager({ password }: { password: string }) {
  const { data, error, retry } = useRemote<{ posts: Post[] }>('/api/posts')
  const [draft, setDraft] = useState<Post | 'new' | null>(null)
  const [feedback, setFeedback] = useState<Feedback>()

  async function remove(post: Post) {
    if (!window.confirm(`Delete “${post.title}”? This cannot be undone.`)) return
    try {
      await adminRequest(password, { action: 'delete-post', slug: post.slug })
      retry()
      setFeedback({ text: 'Post deleted.' })
    } catch (error) {
      setFeedback(failure(error))
    }
  }

  if (draft) return <PostEditor
    password={password}
    post={draft === 'new' ? undefined : draft}
    onCancel={() => setDraft(null)}
    onSaved={() => {
      setDraft(null)
      retry()
      setFeedback({ text: 'Post saved.' })
    }}
  />

  return <section aria-labelledby="manage-posts">
    <div className="section-line">
      <h2 id="manage-posts">Blog posts</h2>
      <button className="action-button" type="button" onClick={() => setDraft('new')}>New post</button>
    </div>
    <FeedbackMessage feedback={feedback} />
    {!data ? <LoadState error={error} retry={retry} />
      : data.posts.length === 0 ? <p className="panel">No posts yet.</p>
        : data.posts.map((post) => <article className="panel proposal-card" key={post.slug}>
          <h3>{post.title}</h3>
          <p className="muted">{formatDate(post.date)} · {post.author}</p>
          <div className="admin-actions">
            <button className="action-button secondary" type="button" onClick={() => setDraft(post)}>Edit</button>
            <button className="action-button secondary" type="button" onClick={() => remove(post)}>Delete</button>
          </div>
        </article>)}
  </section>
}

function PostEditor({ password, post, onSaved, onCancel }: {
  password: string
  post?: Post
  onSaved: () => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(post?.title ?? '')
  const [slug, setSlug] = useState(post?.slug ?? '')
  const [slugEdited, setSlugEdited] = useState(Boolean(post))
  const [date, setDate] = useState(post?.date ?? todayLocalDate())
  const [author, setAuthor] = useState(post?.author ?? '')
  const [body, setBody] = useState(post?.body ?? '')
  const [preview, setPreview] = useState(false)
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending) return
    const result = validatePost({ slug, title, date, author, body })
    if (!result.post) {
      setFeedback({ error: true, text: result.error })
      return
    }
    setSending(true)
    setFeedback(undefined)
    try {
      await adminRequest(password, { action: post ? 'update-post' : 'create-post', post: result.post })
      onSaved()
    } catch (error) {
      setFeedback(failure(error))
    } finally {
      setSending(false)
    }
  }

  return <section className="panel reading-width" aria-labelledby="edit-post">
    <h2 id="edit-post">{post ? `Edit “${post.title}”` : 'New post'}</h2>
    <form className="admin-form" onSubmit={save}>
      <fieldset disabled={sending}>
        <label>Title<input value={title} maxLength={200} required
          onChange={(event) => {
            setTitle(event.target.value)
            if (!slugEdited) setSlug(slugify(event.target.value))
          }} /></label>
        <label>URL slug<input value={slug} maxLength={80} required disabled={Boolean(post)}
          onChange={(event) => { setSlug(event.target.value); setSlugEdited(true) }} /></label>
        {slug && <p className="muted">/blog/{slug}</p>}
        <label>Date<input type="date" value={date} required onChange={(event) => setDate(event.target.value)} /></label>
        <label>Author<input value={author} maxLength={100} required onChange={(event) => setAuthor(event.target.value)} /></label>
        <label>Body<textarea rows={14} spellCheck={false} value={body} maxLength={100_000} required onChange={(event) => setBody(event.target.value)} /></label>
        <div className="admin-actions">
          <button className="action-button secondary" type="button" aria-expanded={preview} onClick={() => setPreview(!preview)}>{preview ? 'Hide preview' : 'Preview Markdown'}</button>
          <button className="action-button" type="submit">{sending ? 'Saving…' : 'Save post'}</button>
          <button className="action-button secondary" type="button" onClick={onCancel}>Cancel</button>
        </div>
      </fieldset>
    </form>
    <FeedbackMessage feedback={feedback} />
    {preview && <div className="admin-preview"><h3>Preview</h3><LeagueMarkdown>{body}</LeagueMarkdown></div>}
  </section>
}
