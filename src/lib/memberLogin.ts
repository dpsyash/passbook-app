import { deleteApp, initializeApp } from 'firebase/app'
import { createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth'
import { deleteDoc, doc, getDoc, getFirestore, setDoc, updateDoc, deleteField } from 'firebase/firestore/lite'
import { db, firebaseConfig } from './firebase'
import type { Member } from './types'

const DOMAIN = '@members.passbook.invalid'
export const isCodeLogin = (m: { email: string }) => m.email.endsWith(DOMAIN)
export const slugOf = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')
const dirId = (name: string) => encodeURIComponent(slugOf(name)).replace(/%/g, '_')

/** kind 'email' = signs in with email + password (the email is not published; the person types it). */
export interface DirEntry { name: string; email: string; kind?: 'email' }
export interface Directory { familyKey: string; name: string; members: DirEntry[] }

/** Public lookup used by the login screen: family name → members who sign in with a code. */
export async function findFamily(name: string): Promise<Directory | null> {
  if (!slugOf(name)) return null
  const s = await getDoc(doc(db, 'directory', dirId(name))).catch(() => null)
  return s?.exists() ? (s.data() as Directory) : null
}

/** Admin: publish the code-login members of the family so they can pick themselves on the login screen. */
export async function syncDirectory(familyKey: string, familyName: string, members: Member[], oldName?: string) {
  const entries: DirEntry[] = members.filter(m => !m.managed).map(m => isCodeLogin(m) ? { name: m.name, email: m.email } : { name: m.name, email: '', kind: 'email' as const })
  if (oldName && dirId(oldName) !== dirId(familyName)) await deleteDoc(doc(db, 'directory', dirId(oldName))).catch(() => undefined)
  if (!entries.length) { await deleteDoc(doc(db, 'directory', dirId(familyName))).catch(() => undefined); return }
  await setDoc(doc(db, 'directory', dirId(familyName)), { familyKey, name: familyName, members: entries })
}

export const genCode = () => {
  const a = new Uint32Array(1); crypto.getRandomValues(a)
  return String(a[0] % 100000000).padStart(8, '0')
}

/** Creates a Firebase login for a member using a separate app instance, so the admin stays signed in. */
export async function createMemberLogin(name: string, familyKey: string, signupCode: string, ttlMs: number) {
  const email = `${crypto.randomUUID().slice(0, 12)}${DOMAIN}`
  const code = genCode()
  const app2 = initializeApp(firebaseConfig, 'member-' + Date.now())
  try {
    const a2 = getAuth(app2); const db2 = getFirestore(app2)
    const cred = await createUserWithEmailAndPassword(a2, email, code)
    const ref = doc(db2, 'users', cred.user.uid)
    try {
      await setDoc(ref, { name, email, role: 'member', familyKey, userKey: cred.user.uid, code: signupCode })
    } catch {
      await cred.user.delete().catch(() => undefined)
      throw new Error('Could not create the login — wrong admin signup password, or Firestore rules not published')
    }
    await updateDoc(ref, { code: deleteField(), otpUntil: Date.now() + ttlMs, inv: toB64(code) })
    await signOut(a2)
    return { uid: cred.user.uid, email, code }
  } finally {
    await deleteApp(app2).catch(() => undefined)
  }
}

export const FIRST_TTL = 24 * 3600 * 1000
export const RESET_TTL = 15 * 60 * 1000
const reqId = (email: string) => '_' + encodeURIComponent(email).replace(/%/g, '_')

/** Member (not signed in): ask the family admin to approve a PIN reset. */
export async function requestReset(familyKey: string, email: string, name: string) {
  await setDoc(doc(db, 'resetRequests', reqId(email)), { familyKey, email, name, at: Date.now() })
}
export async function getResetRequest(email: string): Promise<number | null> {
  const s = await getDoc(doc(db, 'resetRequests', reqId(email))).catch(() => null)
  return s?.exists() ? (s.data().at as number) : null
}
export const clearResetRequest = (email: string) => deleteDoc(doc(db, 'resetRequests', reqId(email))).catch(() => undefined)

/** Base64 is obfuscation only (keeps values unreadable at a glance), not encryption. */
const b64 = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))))
const rev = (s: string) => [...s].reverse().join('')
/** text → base64 → reversed → base64 again. Obfuscation only, not encryption. */
export const toB64 = (text: string) => b64(rev(b64(text)))
/** Inverse of toB64. Falls back to the earlier single-base64 format for values already issued. */
export const fromB64 = (s: string) => {
  try { return unb64(rev(unb64(s))) } catch { return unb64(s) }
}

export interface InviteToken { f: string; m: string; c: string; e: number }
/** Opaque login-link token: family name, member email, one-time code and expiry. */
export const encodeInvite = (t: InviteToken) => toB64(JSON.stringify(t))
export function decodeInvite(tok: string): InviteToken | null {
  try {
    const t = JSON.parse(fromB64(tok))
    return t && typeof t.f === 'string' && typeof t.m === 'string' && typeof t.c === 'string' && typeof t.e === 'number' ? t : null
  } catch { return null }
}
