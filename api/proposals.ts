import type { IncomingMessage, ServerResponse } from 'node:http'
import { validateProposal } from '../src/proposal-fields.js'

type VercelRequest = IncomingMessage & { body?: unknown }

function reply(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

export default async function handler(request: VercelRequest, response: ServerResponse) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return reply(response, 405, { error: 'Use POST to submit a proposal.' })
  }
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply(response, 415, { error: 'Send the proposal as JSON.' })
  }

  let input: unknown
  try {
    input = request.body
    if (typeof input === 'string') input = JSON.parse(input)
  } catch {
    return reply(response, 400, { error: 'The proposal is not valid JSON.' })
  }
  const result = validateProposal(input)
  if (!result.proposal) return reply(response, 400, { error: result.error })

  const { RESEND_API_KEY, PROPOSALS_TO_EMAIL, PROPOSALS_FROM_EMAIL } = process.env
  if (!RESEND_API_KEY || !PROPOSALS_TO_EMAIL || !PROPOSALS_FROM_EMAIL) {
    return reply(response, 503, { error: 'Proposal submissions are not configured yet. Please contact the commissioner.' })
  }
  const { name, title, description, rationale } = result.proposal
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
        text: `Submitted by: ${name}\n\nProposed change:\n${description}\n\nRationale:\n${rationale}`,
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (email.ok) return reply(response, 200, { ok: true })
    console.error('Resend rejected the proposal email:', email.status)
  } catch {
    console.error('Cannot reach Resend to deliver the proposal email.')
  }
  return reply(response, 502, { error: 'Could not send your proposal. Please try again later.' })
}
