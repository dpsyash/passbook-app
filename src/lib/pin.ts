/** Client-side PIN + brute-force throttle. Per-user (uid for PIN, email for password login). */
const enc = new TextEncoder()
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')

async function hash(pin: string, salt: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 150000, hash: 'SHA-256' }, k, 256))
}

const pinKey = (uid: string) => `passbook:pin:${uid}`
export const hasPin = (uid: string) => !!localStorage.getItem(pinKey(uid))
export async function setPin(uid: string, pin: string) {
  const salt = crypto.randomUUID()
  localStorage.setItem(pinKey(uid), JSON.stringify({ salt, h: await hash(pin, salt) }))
  clearFails('pin:' + uid)
}
export const removePin = (uid: string) => { localStorage.removeItem(pinKey(uid)); clearFails('pin:' + uid) }
export async function checkPin(uid: string, pin: string) {
  const r = JSON.parse(localStorage.getItem(pinKey(uid)) ?? 'null') as { salt: string; h: string } | null
  return !!r && (await hash(pin, r.salt)) === r.h
}

/** 5 wrong tries -> lock; each further round of 5 locks longer (30s, 1m, 5m, 15m, 1h). */
const STEPS = [30, 60, 300, 900, 3600]
interface Fails { n: number; round: number; until: number }
const fk = (id: string) => `passbook:fails:${id.toLowerCase()}`
const read = (id: string): Fails => JSON.parse(localStorage.getItem(fk(id)) ?? 'null') ?? { n: 0, round: 0, until: 0 }
export function lockLeft(id: string) { return Math.max(0, Math.ceil((read(id).until - Date.now()) / 1000)) }
export function triesLeft(id: string) { return 5 - read(id).n }
export function recordFail(id: string) {
  const f = read(id); f.n++
  if (f.n >= 5) { f.until = Date.now() + STEPS[Math.min(f.round, STEPS.length - 1)] * 1000; f.round++; f.n = 0 }
  localStorage.setItem(fk(id), JSON.stringify(f))
}
export function clearFails(id: string) { localStorage.removeItem(fk(id)) }
export const fmtWait = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`)

/** Admin-issued one-time reset code (6 digits, valid 24h). Only its hash is stored on the member's profile. */
export interface ResetRec { salt: string; h: string; exp: number }
export async function makeReset(): Promise<{ code: string; rec: ResetRec }> {
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
  const salt = crypto.randomUUID()
  return { code, rec: { salt, h: await hash(code, salt), exp: Date.now() + 24 * 3600 * 1000 } }
}
export async function checkReset(rec: ResetRec | undefined, code: string) {
  return !!rec && rec.exp > Date.now() && (await hash(code, rec.salt)) === rec.h
}
