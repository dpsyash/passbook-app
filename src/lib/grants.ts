/** Approved access requests unlock an account for this browser session only (the request itself lives in the shared DB). */
const KEY = 'passbook:grants'
export function sessionGrants(): string[] {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') } catch { return [] }
}
export function clearGrants() { sessionStorage.removeItem(KEY) }
export function saveGrants(ids: string[]) { sessionStorage.setItem(KEY, JSON.stringify([...new Set([...sessionGrants(), ...ids])])) }
export async function otpHash(reqId: string, code: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(reqId + ':' + code))
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
}
