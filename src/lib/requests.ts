import { newId, upsert } from './store'
import { otpHash, saveGrants } from './grants'
import type { Data } from './types'

export const OTP_TTL = 15 * 60_000
export type ReqStatus = 'pending' | 'approved' | 'denied' | 'used'
export interface AccessReq { id: string; kind: 'accessReq'; accountId: string; owner: string; requester: string; reason: string; at: number; status: ReqStatus; hash?: string; exp?: number; updatedAt: string }

export const requestsOf = (d: Data) => (d.settings as unknown as { id: string; kind?: string }[]).filter(x => x.kind === 'accessReq') as unknown as AccessReq[]
const save = (r: AccessReq) => upsert('settings', { ...r, updatedAt: new Date().toISOString() } as never)

export function sendRequest(accountId: string, owner: string, requester: string, reason: string) {
  save({ id: 'req_' + newId(), kind: 'accessReq', accountId, owner, requester, reason, at: Date.now(), status: 'pending', updatedAt: '' })
}
export async function approve(r: AccessReq): Promise<string> {
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
  save({ ...r, status: 'approved', hash: await otpHash(r.id, code), exp: Date.now() + OTP_TTL })
  return code
}
export const deny = (r: AccessReq) => save({ ...r, status: 'denied', hash: undefined, exp: undefined })
export async function redeem(r: AccessReq, code: string) {
  if (r.status !== 'approved' || !r.exp || r.exp < Date.now()) throw new Error('This code has expired — ask the owner again')
  if (r.hash !== await otpHash(r.id, code.trim())) throw new Error('Wrong code')
  save({ ...r, status: 'used', hash: undefined, exp: undefined })
  saveGrants([r.accountId])
}
