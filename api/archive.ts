import { api, methodNotAllowed, reply } from '../server/http.js'
import { readArchive } from '../server/store.js'
import { archiveKind, archiveVersion } from '../server/validation.js'

export default api(async (request, response) => {
  if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
  const { searchParams } = new URL(request.url ?? '', 'http://localhost')
  const kind = archiveKind(searchParams.get('kind'))
  const version = archiveVersion(searchParams.get('version'))
  reply(response, 200, await readArchive(kind, version))
})
