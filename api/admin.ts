import { requireAdmin } from '../server/auth.js'
import { api, clientIp, HttpError, methodNotAllowed, readJson, reply } from '../server/http.js'
import { deleteProposal, limitRequest, listProposals, publishArchive, updateProposal } from '../server/store.js'
import { object, proposalId, proposalUpdate, publication } from '../server/validation.js'

export default api(async (request, response) => {
  if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
  await limitRequest('admin', clientIp(request))
  requireAdmin(request.headers.authorization)
  const body = await readJson(request, 512 * 1024)
  const { action } = object(body, ['action', 'kind', 'note', 'content', 'id', 'status', 'votes'])
  switch (action) {
    case 'list-proposals':
      object(body, ['action'])
      return reply(response, 200, { proposals: await listProposals() })
    case 'publish': {
      const { kind, content, note } = publication(body)
      return reply(response, 201, await publishArchive(kind, content, note))
    }
    case 'update-proposal':
      await updateProposal(proposalUpdate(body))
      return reply(response, 200, { ok: true })
    case 'delete-proposal': {
      const { id } = object(body, ['action', 'id'])
      await deleteProposal(proposalId(id))
      return reply(response, 200, { ok: true })
    }
    default:
      throw new HttpError(400, 'Unknown admin action.')
  }
})
