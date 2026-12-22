import { requireAdmin } from '../server/auth.js'
import { api, clientIp, HttpError, methodNotAllowed, readJson, reply } from '../server/http.js'
import { createPost, deletePost, deleteProposal, limitRequest, listProposals, publishArchive, updatePost } from '../server/store.js'
import { object, postSlug, proposalId, publication } from '../server/validation.js'
import { validatePost } from '../src/post-fields.js'

export default api(async (request, response) => {
  if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
  await limitRequest('admin', clientIp(request))
  requireAdmin(request.headers.authorization)
  const body = await readJson(request, 512 * 1024)
  const { action } = object(body, ['action', 'kind', 'note', 'content', 'id', 'post', 'slug'])
  switch (action) {
    case 'list-proposals':
      object(body, ['action'])
      return reply(response, 200, { proposals: await listProposals() })
    case 'publish': {
      const { kind, content, note } = publication(body)
      return reply(response, 201, await publishArchive(kind, content, note))
    }
    case 'delete-proposal': {
      const { id } = object(body, ['action', 'id'])
      await deleteProposal(proposalId(id))
      return reply(response, 200, { ok: true })
    }
    case 'create-post': {
      const { post } = object(body, ['action', 'post'])
      const result = validatePost(post)
      if (!result.post) throw new HttpError(400, result.error)
      await createPost(result.post)
      return reply(response, 201, { post: result.post })
    }
    case 'update-post': {
      const { post } = object(body, ['action', 'post'])
      const result = validatePost(post)
      if (!result.post) throw new HttpError(400, result.error)
      await updatePost(result.post)
      return reply(response, 200, { post: result.post })
    }
    case 'delete-post': {
      const { slug } = object(body, ['action', 'slug'])
      await deletePost(postSlug(slug))
      return reply(response, 200, { ok: true })
    }
    default:
      throw new HttpError(400, 'Unknown admin action.')
  }
})
