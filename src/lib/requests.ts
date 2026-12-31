import { newId, removeRequests, upsert } from './store'
import { otpHash, saveGrants } from './grants'
import type { Data } from './types'

export const OTP_TTL = 3 * 60_000
export const DEFAULT_MINS = 5
export type Want = { bal: boolean; book: boolean }
export type ReqStatus = 'pending' | 'approved' | 'denied' | 'used' | 'revoked'
export interface AccessReq { id: string; kind: 'accessReq'; accountId: string; owner: string; requester: string; reason: string; at: number; status: ReqStatus; hash?: string; exp?: number; updatedAt: string; want?: Want; mins?: number; until?: number; usedAt?: number; endedAt?: number }

export const requestsOf = (d: Data) => (d.settings as unknown as { id: string; kind?: string }[]).filter(x => x.kind === 'accessReq') as unknown as AccessReq[]
const save = (r: AccessReq) => upsert('settings', { ...r, updatedAt: new Date().toISOString() } as never)

export function sendRequest(accountId: string, owner: string, requester: string, reason: string, want: Want, mins: number) {
  save({ id: 'req_' + newId(), kind: 'accessReq', accountId, owner, requester, reason, want, mins, at: Date.now(), status: 'pending', updatedAt: '' })
}
export async function approve(r: AccessReq, want: Want = r.want ?? { bal: true, book: true }, mins: number = r.mins ?? DEFAULT_MINS): Promise<string> {
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
  localStorage.setItem('passbook:otp:' + r.id, code)
  save({ ...r, want, mins, status: 'approved', hash: await otpHash(r.id, code), exp: Date.now() + OTP_TTL })
  return code
}
export const deny = (r: AccessReq) => save({ ...r, status: 'denied', hash: undefined, exp: undefined })
export async function redeem(r: AccessReq, code: string) {
  if (r.status !== 'approved' || !r.exp || r.exp < Date.now()) throw new Error('This code has expired — ask the owner again')
  if (r.hash !== await otpHash(r.id, code.trim())) throw new Error('Wrong code')
  save({ ...r, status: 'used', hash: undefined, exp: undefined, usedAt: Date.now(), until: Date.now() + (r.mins ?? DEFAULT_MINS) * 60_000 })
  saveGrants([r.accountId])
}
export const revoke = (r: AccessReq) => save({ ...r, status: 'revoked', hash: undefined, exp: undefined, endedAt: r.status === 'used' ? Math.min(Date.now(), r.until ?? Date.now()) : undefined })
/** A live code or access window: it must stay on record until it has ended. */
export const isLive = (r: AccessReq, now = Date.now()) => (r.status === 'approved' && (r.exp ?? 0) > now) || (r.status === 'used' && (r.until ?? 0) > now)
/** Time the account was actually open (ms). */
export const activeMs = (r: AccessReq, now = Date.now()) => r.usedAt ? Math.max(0, Math.min(r.endedAt ?? Infinity, r.until ?? now, now) - r.usedAt) : 0
export const fmtDur = (ms: number) => { const s = Math.round(ms / 1000); return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s` }
export const DEFAULT_TTL_DAYS = 30
export const ttlDays = (d: Data) => { const v = Number((d.settings.find(x => x.id === 'family') as { requestTtlDays?: number } | undefined)?.requestTtlDays); return Number.isFinite(v) && v > 0 ? v : DEFAULT_TTL_DAYS }
export function purgeOld(d: Data, uid: string, admin: boolean) {
  const cutoff = Date.now() - ttlDays(d) * 86_400_000
  removeRequests(requestsOf(d).filter(r => !isLive(r) && r.at < cutoff && r.status !== 'pending' && (admin || r.owner === uid || r.requester === uid)).map(r => r.id))
}
export const deleteRequests = (rs: AccessReq[]) => removeRequests(rs.filter(r => !isLive(r)).map(r => r.id))
/** The code is kept on the approver's device only (the DB stores just its hash), so it can be shown again. */
export const savedCode = (r: AccessReq) => (r.status === 'approved' && (r.exp ?? 0) > Date.now() ? localStorage.getItem('passbook:otp:' + r.id) : null)
