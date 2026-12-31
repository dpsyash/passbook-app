import { deleteApp, initializeApp } from 'firebase/app'
import { createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth'
import { deleteDoc, doc, getDoc, getFirestore, setDoc, updateDoc, deleteField } from 'firebase/firestore/lite'
import { db, firebaseConfig } from './firebase'
import type { Member } from './types'

const DOMAIN = '@members.passbook.invalid'
export const isCodeLogin = (m: { email: string }) => m.email.endsWith(DOMAIN)
export const slugOf = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')
const dirId = (name: string) => encodeURIComponent(slugOf(name)).replace(/%/g, '_')

export interface DirEntry { name: string; email: string }
export interface Directory { familyKey: string; name: string; members: DirEntry[] }

/** Public lookup used by the login screen: family name → members who sign in with a code. */
export async function findFamily(name: string): Promise<Directory | null> {
  if (!slugOf(name)) return null
  const s = await getDoc(doc(db, 'directory', dirId(name))).catch(() => null)
  return s?.exists() ? (s.data() as Directory) : null
}

/** Admin: publish the code-login members of the family so they can pick themselves on the login screen. */
export async function syncDirectory(familyKey: string, familyName: string, members: Member[], oldName?: string) {
  const entries = members.filter(isCodeLogin).map(m => ({ name: m.name, email: m.email }))
  if (oldName && dirId(oldName) !== dirId(familyName)) await deleteDoc(doc(db, 'directory', dirId(oldName))).catch(() => undefined)
  if (!entries.length) { await deleteDoc(doc(db, 'directory', dirId(familyName))).catch(() => undefined); return }
  await setDoc(doc(db, 'directory', dirId(familyName)), { familyKey, name: familyName, members: entries })
}

export const genCode = () => {
  const a = new Uint32Array(1); crypto.getRandomValues(a)
  return String(a[0] % 100000000).padStart(8, '0')
}

/** Creates a Firebase login for a member using a separate app instance, so the admin stays signed in. */
export async function createMemberLogin(name: string, familyKey: string, signupCode: string, version: number) {
  const email = `${crypto.randomUUID().slice(0, 8)}-v${version}${DOMAIN}`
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
    await updateDoc(ref, { code: deleteField() })
    await signOut(a2)
    return { uid: cred.user.uid, email, code }
  } finally {
    await deleteApp(app2).catch(() => undefined)
  }
}
