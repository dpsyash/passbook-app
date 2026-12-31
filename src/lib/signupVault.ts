/** Keeps the admin signup password on this device, locked with the admin's own login password/PIN (PBKDF2 + AES-GCM). */
const K = (uid: string) => `passbook:sv:${uid}`
const enc = new TextEncoder()
const b = (u: Uint8Array) => btoa(String.fromCharCode(...u))
const ub = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), c => c.charCodeAt(0))

async function key(pw: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150_000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export const hasVault = (uid: string) => !!localStorage.getItem(K(uid))
export const clearVault = (uid: string) => localStorage.removeItem(K(uid))

export async function saveVault(uid: string, pw: string, signupCode: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)); const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(pw, salt), enc.encode(signupCode)))
  localStorage.setItem(K(uid), JSON.stringify({ s: b(salt), i: b(iv), c: b(ct) }))
}

/** Returns the signup password if `pw` unlocks the vault, else null. */
export async function openVault(uid: string, pw: string): Promise<string | null> {
  const raw = localStorage.getItem(K(uid)); if (!raw) return null
  try {
    const v = JSON.parse(raw)
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub(v.i) }, await key(pw, ub(v.s)), ub(v.c))
    return new TextDecoder().decode(pt)
  } catch { return null }
}
