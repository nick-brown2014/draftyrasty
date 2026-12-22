import { randomUUID } from 'node:crypto'
import { api, clientIp, HttpError, methodNotAllowed, readJson, reply } from '../server/http.js'
import { createProposal, limitRequest, listProposals, publicProposals } from '../server/store.js'
import { object } from '../server/validation.js'
import type { StoredProposal } from '../src/league-data.js'
import { proposalFields, validateProposal } from '../src/proposal-fields.js'

async function notify({ submitter, title, description, rationale }: StoredProposal) {
  const { RESEND_API_KEY, PROPOSALS_TO_EMAIL, PROPOSALS_FROM_EMAIL } = process.env
  if (!RESEND_API_KEY || !PROPOSALS_TO_EMAIL || !PROPOSALS_FROM_EMAIL) return
  try {
    const email = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: PROPOSALS_FROM_EMAIL,
        to: [PROPOSALS_TO_EMAIL],
        subject: `Drafty Rasty proposal: ${title}`,
        text: `Submitted by: ${submitter}\n\nProposed change:\n${description}\n\nRationale:\n${rationale}`,
      }),
      signal: AbortSignal.timeout(3000),
    })
    if (!email.ok) console.error('Resend rejected the proposal notification:', email.status)
  } catch {
    console.error('Cannot reach Resend to deliver the proposal notification.')
  }
}

export default api(async (request, response) => {
  if (request.method === 'GET') return reply(response, 200, { proposals: publicProposals(await listProposals()) })
  if (request.method !== 'POST') return methodNotAllowed(response, 'GET, POST')
  const body = object(await readJson(request, 32 * 1024), [...proposalFields.map(({ name }) => name), 'website'])
  await limitRequest('submit', clientIp(request))
  if (body.website !== undefined && typeof body.website !== 'string') throw new HttpError(400, 'Unexpected request fields.')
  if (body.website) return reply(response, 201, { ok: true })
  const result = validateProposal(body)
  if (!result.proposal) throw new HttpError(400, result.error)

  const { name, title, description, rationale } = result.proposal
  const now = new Date()
  const proposal: StoredProposal = {
    id: randomUUID(), season: now.getUTCFullYear(), title, description, rationale,
    submitter: name, createdAt: now.toISOString(), status: 'submitted', votes: { yes: 0, no: 0, abstain: 0 },
  }
  await createProposal(proposal)
  await notify(proposal)
  reply(response, 201, { ok: true })
})
