import { useEffect, useState } from 'react'
import type { ArchiveKind } from './league-data'

export async function jsonRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options)
  const body = await response.json().catch(() => null)
  if (!response.ok || !body) {
    throw new Error(typeof body?.error === 'string' ? body.error : 'Could not load league data. Please try again.')
  }
  return body as T
}

export function archiveUrl(kind: ArchiveKind, version?: string | null) {
  const query = new URLSearchParams({ kind })
  if (version !== null && version !== undefined) query.set('version', version)
  return `/api/archive?${query}`
}

export function useRemote<T>(url: string) {
  const [attempt, setAttempt] = useState(0)
  const key = `${url}:${attempt}`
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    jsonRequest<T>(url, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ key, data }) },
      (error) => { if (!controller.signal.aborted) setResult({ key, error: error.message }) },
    )
    return () => controller.abort()
  }, [key, url])
  return {
    data: result?.key === key ? result.data : undefined,
    error: result?.key === key ? result.error : undefined,
    retry: () => setAttempt((previous) => previous + 1),
  }
}
