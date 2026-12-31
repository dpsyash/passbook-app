import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore/lite'
import { db } from './firebase'

/** One-time view codes: the owner picks accounts and gets a short-lived code; whoever redeems it sees those accounts for this browser session only. */
export const GRANT_TTL = 5 * 60_000
const KEY = 'passbook:grants'

export function sessionGrants(): string[] {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') } catch { return [] }
}
export function clearGrants() { sessionStorage.removeItem(KEY) }
export function saveGrants(ids: string[]) { sessionStorage.setItem(KEY, JSON.stringify([...new Set([...sessionGrants(), ...ids])])) }

async function hash(familyKey: string, code: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(familyKey + ':' + code))
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
}

export async function createGrant(familyKey: string, owner: string, accountIds: string[]): Promise<{ code: string; exp: number }> {
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
  const exp = Date.now() + GRANT_TTL
  await setDoc(doc(db, 'families', familyKey, 'grants', await hash(familyKey, code)), { owner, accountIds, exp, used: false })
  return { code, exp }
}

/** Redeems a code (single use) and returns the account ids it unlocks. */
export async function redeemGrant(familyKey: string, code: string): Promise<string[]> {
  const ref = doc(db, 'families', familyKey, 'grants', await hash(familyKey, code.trim()))
  const snap = await getDoc(ref)
  const g = snap.data() as { accountIds: string[]; exp: number; used: boolean } | undefined
  if (!g || g.used || g.exp < Date.now()) throw new Error('Code is invalid, used or expired')
  await updateDoc(ref, { used: true })
  saveGrants(g.accountIds)
  return g.accountIds
}
