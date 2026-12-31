import { newId, removeRequests, upsert } from './store'
import { otpHash, saveGrants } from './grants'
import type { Data } from './types'

export const OTP_TTL = 3 * 60_000
export const DEFAULT_MINS = 5
export type Want = { bal: boolean; book: boolean }
export type ReqStatus = 'pending' | 'approved' | 'denied' | 'used' | 'revoked'
export interface AccessReq { id: string; kind: 'accessReq'; accountId: string; owner: string; requester: string; reason: string; at: number; status: ReqStatus; hash?: string; exp?: number; updatedAt: string; want?: Want; mins?: number; until?: number }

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
  save({ ...r, status: 'used', hash: undefined, exp: undefined, until: Date.now() + (r.mins ?? DEFAULT_MINS) * 60_000 })
  saveGrants([r.accountId])
}
export const revoke = (r: AccessReq) => save({ ...r, status: 'revoked', hash: undefined, exp: undefined, until: undefined })
export const DEFAULT_TTL_DAYS = 30
export const ttlDays = (d: Data) => { const v = Number((d.settings.find(x => x.id === 'family') as { requestTtlDays?: number } | undefined)?.requestTtlDays); return Number.isFinite(v) && v > 0 ? v : DEFAULT_TTL_DAYS }
export function purgeOld(d: Data, uid: string, admin: boolean) {
  const cutoff = Date.now() - ttlDays(d) * 86_400_000
  removeRequests(requestsOf(d).filter(r => r.at < cutoff && r.status !== 'pending' && (admin || r.owner === uid || r.requester === uid)).map(r => r.id))
}
export const deleteRequests = (rs: AccessReq[]) => removeRequests(rs.map(r => r.id))
/** The code is kept on the approver's device only (the DB stores just its hash), so it can be shown again. */
export const savedCode = (r: AccessReq) => (r.status === 'approved' && (r.exp ?? 0) > Date.now() ? localStorage.getItem('passbook:otp:' + r.id) : null)
