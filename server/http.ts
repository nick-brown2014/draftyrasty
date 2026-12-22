import type { IncomingMessage, ServerResponse } from 'node:http'
import { isIP } from 'node:net'

export type Request = IncomingMessage & { body?: unknown }
export type Handler = (request: Request, response: ServerResponse) => Promise<void>

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export function api(handler: Handler): Handler {
  return async (request, response) => {
    try {
      await handler(request, response)
    } catch (error) {
      if (error instanceof HttpError) {
        return reply(response, error.status, { error: error.message })
      }
      console.error('League data operation failed.')
      reply(response, 503, { error: 'League data is temporarily unavailable. Please try again later.' })
    }
  }
}

export function reply(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(body))
}

export function methodNotAllowed(response: ServerResponse, methods: string) {
  response.setHeader('Allow', methods)
  reply(response, 405, { error: 'Method not allowed.' })
}

export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'Send the request as JSON.')
  }
  if (Number(request.headers['content-length']) > maxBytes) throw new HttpError(413, 'Request is too large.')
  try {
    let body = request.body
    if (body === undefined) {
      const chunks: Buffer[] = []
      let length = 0
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        length += buffer.length
        if (length > maxBytes) {
          request.resume()
          throw new HttpError(413, 'Request is too large.')
        }
        chunks.push(buffer)
      }
      body = Buffer.concat(chunks)
    }
    const raw = typeof body === 'string' ? body : Buffer.isBuffer(body) ? body.toString() : JSON.stringify(body)
    if (Buffer.byteLength(raw) > maxBytes) throw new HttpError(413, 'Request is too large.')
    return typeof body === 'string' || Buffer.isBuffer(body) ? JSON.parse(raw) : body
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'The request is not valid JSON.')
  }
}

export function clientIp(request: Request) {
  const forwarded = request.headers['x-vercel-forwarded-for']
  const ip = process.env.VERCEL === '1' && typeof forwarded === 'string'
    ? forwarded.split(',')[0].trim()
    : request.socket.remoteAddress
  return ip && isIP(ip) ? ip : 'unknown'
}
