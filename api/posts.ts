import { api, methodNotAllowed, reply } from '../server/http.js'
import { listPosts } from '../server/store.js'

export default api(async (request, response) => {
  if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
  reply(response, 200, { posts: await listPosts() })
})
