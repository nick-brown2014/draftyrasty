import { createHash, timingSafeEqual } from 'node:crypto'
import { HttpError } from './http.js'

function digest(value: string) {
  return createHash('sha256').update(value).digest()
}

export function requireAdmin(authorization: string | undefined) {
  const password = process.env.ADMIN_PASSWORD
  if (!password) throw new HttpError(503, 'Admin access is not configured.')
  const supplied = authorization?.startsWith('Bearer ') ? authorization.slice(7) : ''
  if (!supplied || !timingSafeEqual(digest(supplied), digest(password))) {
    throw new HttpError(401, 'Incorrect admin password.')
  }
}
