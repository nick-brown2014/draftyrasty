import { useState, type FormEvent } from 'react'
import { LoadState } from './archive'
import type { PublicProposal } from './league-data'
import { proposalFields, validateProposal } from './proposal-fields'
import { useRemote } from './remote'

function ProposalForm() {
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState<{ error: boolean; message: string }>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending) return
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    const { proposal, error } = validateProposal(fields)
    if (error) {
      setFeedback({ error: true, message: error })
      return
    }
    setFeedback(undefined)
    setSending(true)
    try {
      const response = await fetch('/api/proposals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...proposal, website: fields.website }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok || body?.ok !== true) {
        setFeedback({ error: true, message: typeof body?.error === 'string'
          ? body.error : 'Could not send your proposal. Please try again later.' })
        return
      }
      form.reset()
      setFeedback({ error: false, message: 'Proposal submitted for commissioner review.' })
    } catch {
      setFeedback({ error: true, message: 'Could not send your proposal. Please try again later.' })
    } finally {
      setSending(false)
    }
  }

  return <section className="panel propose-panel" aria-labelledby="submit-proposal">
    <p className="eyebrow">Have an idea?</p>
    <h2 id="submit-proposal">Submit a proposal</h2>
    <p className="muted">Your proposal goes to the commissioner for review before it appears here.</p>
    <form onSubmit={submit} method="post" action="/api/proposals" aria-busy={sending}>
      <fieldset disabled={sending}>
        <div hidden><label>Leave this field empty<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
        {proposalFields.map(({ name, label, maxLength, multiline }) => <label key={name}>
          {label}
          {multiline ? <textarea name={name} rows={4} maxLength={maxLength} required />
            : <input name={name} type="text" maxLength={maxLength} required autoComplete={name === 'name' ? 'name' : 'off'} />}
        </label>)}
        <button type="submit">{sending ? 'Sending…' : 'Send proposal'}</button>
      </fieldset>
    </form>
    {feedback && <p className={feedback.error ? 'feedback error' : 'feedback'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
  </section>
}

export function Proposals() {
  const { data, error, retry } = useRemote<{ proposals: PublicProposal[] }>('/api/proposals')
  return <>
    <header className="page-heading">
      <p className="eyebrow">League business</p>
      <h1>Proposals</h1>
      <p>Review the proposed rule changes and see how past votes landed. Voting takes place at the start of each league year.</p>
    </header>
    <div className="proposals-grid">
      {data ? <ProposalHistory proposals={data.proposals} /> : <LoadState error={error} retry={retry} />}
      <ProposalForm />
    </div>
  </>
}

export function ProposalHistory({ proposals: proposalData }: { proposals: PublicProposal[] }) {
  const bySeason = [...new Set(proposalData.map(({ season }) => season))].sort((a, b) => b - a)
  return (
      <div className="proposal-history">
        {bySeason.length === 0 && <p className="panel">No proposals have been published yet.</p>}
        {bySeason.map((season) => <section key={season} aria-labelledby={`proposals-${season}`}>
          <h2 className="season-heading" id={`proposals-${season}`}>{season} proposals</h2>
          {proposalData.filter((proposal) => proposal.season === season).map((proposal) => <article className="panel proposal-card" key={proposal.id}>
            <span className={`status ${proposal.status.replaceAll(' ', '-')}`}>{proposal.status}</span>
            <h3>{proposal.title}</h3>
            <p>{proposal.description}</p>
            <p className="muted"><strong>Rationale:</strong> {proposal.rationale}</p>
            <ul className="votes" aria-label="Vote counts">
              <li><strong>{proposal.votes.yes}</strong> Yes</li>
              <li><strong>{proposal.votes.no}</strong> No</li>
              <li><strong>{proposal.votes.abstain}</strong> Abstain</li>
            </ul>
          </article>)}
        </section>)}
      </div>
  )
}
