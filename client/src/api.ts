export const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '') + '/api'
export type PublicFile = { filename: string; size: number; mime: string; expiresAt: string }
export type Ready = { id: string; ownerToken: string; code: string; expiresAt: string; filename: string }
export type Settings = { maxBytes: number; ttlMinutes: number }

export function auth(token: string) { return { Authorization: 'Bearer ' + token } }
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try { response = await fetch(base + path, { signal: AbortSignal.timeout(75_000), ...init }) }
  catch { throw new Error('Could not reach Share. Check your connection and try again.') }
  if (!response.ok) {
    const details = await response.json().catch(() => ({}))
    throw new Error(details.error || 'The service is unavailable. Please try again.')
  }
  return response.status === 204 ? undefined as T : response.json()
}
export function binary(path: string, file: File | null, token: string | null, progress: (amount: number) => void, code?: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(file ? 'PUT' : 'POST', base + path)
    xhr.responseType = 'blob'
    xhr.timeout = 5 * 60_000
    if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token)
    if (file) xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    if (code) xhr.setRequestHeader('Content-Type', 'application/json')
    const target = file ? xhr.upload : xhr
    target.onprogress = event => { if (event.lengthComputable && event.total) progress(Math.round(event.loaded * 100 / event.total)) }
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(new Error('Transfer interrupted. Check your connection and try again.'))
    xhr.onload = async () => {
      if (xhr.status >= 200 && xhr.status < 300) { resolve(xhr.response); return }
      let message = 'Transfer unavailable. Please try again.'
      try { message = JSON.parse(await xhr.response.text()).error || message } catch { /* Non-JSON proxy response */ }
      reject(new Error(message))
    }
    xhr.send(code ? JSON.stringify({ code }) : file)
  })
}
export function bytes(size: number) {
  if (size < 1000) return size + ' B'
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(size / (size < 1e6 ? 1000 : 1e6)) + (size < 1e6 ? ' KB' : ' MB')
}
export const message = (error: unknown) => error instanceof Error ? error.message : 'Please try again.'
