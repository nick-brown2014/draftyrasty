export const proposalFields = [
  { name: 'name', label: 'Your name', maxLength: 80, multiline: false },
  { name: 'title', label: 'Proposal title', maxLength: 120, multiline: false },
  { name: 'description', label: 'Proposed change', maxLength: 2000, multiline: true },
  { name: 'rationale', label: 'Rationale', maxLength: 2000, multiline: true },
] as const

type Field = (typeof proposalFields)[number]['name']
export type ProposalInput = Record<Field, string>

export function validateProposal(input: unknown):
  { proposal: ProposalInput; error?: never } | { error: string; proposal?: never } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { error: 'Enter your name, a title, the proposed change, and your rationale.' }
  }
  const values: ProposalInput = { name: '', title: '', description: '', rationale: '' }
  for (const { name, label, maxLength, multiline } of proposalFields) {
    const raw = (input as Record<string, unknown>)[name]
    if (typeof raw !== 'string' || !raw.trim()) return { error: `${label} is required.` }
    if (raw.length > maxLength) return { error: `${label} must be at most ${maxLength} characters.` }
    if (!multiline && /[\r\n]/.test(raw)) return { error: `${label} must be a single line.` }
    values[name] = raw.trim()
  }
  return { proposal: values }
}
