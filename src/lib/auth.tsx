import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  createUserWithEmailAndPassword, onAuthStateChanged, signInWithEmailAndPassword, signOut, User,
} from 'firebase/auth'
import { collection, deleteField, doc, getDoc, getDocs, updateDoc, writeBatch } from 'firebase/firestore/lite'
import { auth, db } from './firebase'
import { init, reset } from './store'
import { isCodeLogin } from './memberLogin'
import { rememberAccount } from './savedAccounts'
import type { Member } from './types'

/** How a person attaches to a family: create a brand-new one or join one by its key. */
export type FamilyChoice = { mode: 'new'; name: string } | { mode: 'join'; key: string }

interface Ctx {
  user: User | null
  me: Member | null
  loading: boolean
  profileError: string
  claim: (name: string, code: string, choice: FamilyChoice) => Promise<void>
  login: (email: string, password: string) => Promise<void>
  signup: (name: string, email: string, password: string, code: string, choice: FamilyChoice) => Promise<void>
  /** Move the signed-in user to another family (join by key) or into a new one. */
  switchFamily: (choice: FamilyChoice) => Promise<void>
  /** Admin: move another member to a different existing family. */
  moveMember: (uid: string, familyKey: string) => Promise<void>
  /** Admin: rename or delete the current family. */
  renameFamily: (name: string) => Promise<void>
  deleteFamily: () => Promise<void>
  logout: () => Promise<void>
}
import { clearGrants } from './grants'
import { clearSessionMark, heartbeat, registerSession } from './sessions'
const C = createContext<Ctx>(null as unknown as Ctx)
export const useAuth = () => useContext(C)

const newKey = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [me, setMe] = useState<Member | null>(null)
  const [loading, setLoading] = useState(true)
  const registering = useRef(false)
  const [profileError, setProfileError] = useState('')

  const loadProfile = useCallback(async (u: User) => {
    setProfileError('')
    const PK = `passbook:profile:${u.uid}`
    const cachedRaw = localStorage.getItem(PK)
    const cached = cachedRaw ? JSON.parse(cachedRaw) as Omit<Member, 'uid'> & { familyName?: string } : null
    const remember = (p: Omit<Member, 'uid'>, familyName?: string) => rememberAccount({ name: p.name, email: p.email, familyName: familyName ?? '', role: p.role, kind: isCodeLogin(p) ? 'code' : 'email' })
    // Known user on this device: open straight from the local cache, then re-check in the background.
    if (cached && localStorage.getItem(`passbook:${u.uid}:${cached.familyKey}`)) {
      setMe({ uid: u.uid, ...cached })
      await init(u.uid, cached.familyKey, cached.role)
      ;(async () => {
        try {
          const snap = await getDoc(doc(db, 'users', u.uid))
          if (!snap.exists()) return
          const p = snap.data() as Omit<Member, 'uid'>
          const fam = await getDoc(doc(db, 'families', p.familyKey))
          if (!fam.exists()) { setMe(null); setProfileError('Your family no longer exists. Create a new family or join another with its key.'); return }
          const fn = (fam.data() as { name?: string }).name
          localStorage.setItem(PK, JSON.stringify({ ...p, familyName: fn }))
          remember(p, fn)
          if (p.role !== cached.role || p.familyKey !== cached.familyKey) { setMe({ uid: u.uid, ...p }); await init(u.uid, p.familyKey, p.role) }
          updateDoc(doc(db, 'users', u.uid), { lastSeen: Date.now() }).catch(() => {})
          registerSession(u.uid).then(ok => { if (!ok) { clearGrants(); signOut(auth) } }).catch(() => {})
        } catch { /* offline: keep working from the cache */ }
      })()
      return
    }
    try {
      const snap = await getDoc(doc(db, 'users', u.uid))
      if (!snap.exists()) { setMe(null); return }
      const p = snap.data() as Omit<Member, 'uid'>
      const fam = await getDoc(doc(db, 'families', p.familyKey))
      if (!fam.exists()) {
        setMe(null)
        setProfileError('Your family no longer exists. Create a new family or join another with its key.')
        return
      }
      const fn = (fam.data() as { name?: string }).name
      localStorage.setItem(PK, JSON.stringify({ ...p, familyName: fn }))
      remember(p, fn)
      setMe({ uid: u.uid, ...p })
      updateDoc(doc(db, 'users', u.uid), { lastSeen: Date.now() }).catch(() => {})
      registerSession(u.uid).then(ok => { if (!ok) { clearGrants(); signOut(auth) } }).catch(() => {})
      await init(u.uid, p.familyKey, p.role)
    } catch (e) {
      if (cached && (!navigator.onLine || /offline|network|unavailable|failed to fetch/i.test((e as Error).message))) {
        setMe({ uid: u.uid, ...cached })
        await init(u.uid, cached.familyKey, cached.role)
        return
      }
      setMe(null)
      setProfileError((e as Error).message)
    }
  }, [])

  useEffect(() => onAuthStateChanged(auth, async u => {
    setUser(u)
    if (u && !registering.current) await loadProfile(u)
    if (!u) { setMe(null); reset() }
    setLoading(false)
  }), [loadProfile])

  // Signed out remotely? The session entry is removed by the person or an admin.
  useEffect(() => {
    if (!user || !me) return
    let alive = true
    const check = () => heartbeat(user.uid).then(ok => { if (alive && !ok) { clearGrants(); signOut(auth) } }).catch(() => undefined)
    const t = setInterval(check, 15_000)
    const vis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', vis)
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [user, me])

  async function login(email: string, password: string) {
    sessionStorage.setItem('passbook:login', '1')
    try { await signInWithEmailAndPassword(auth, email, password) } catch (e) { sessionStorage.removeItem('passbook:login'); throw e }
  }

  async function familyBatch(u: User, choice: FamilyChoice) {
    const batch = writeBatch(db)
    if (choice.mode === 'new') {
      const familyKey = newKey()
      batch.set(doc(db, 'families', familyKey), { name: choice.name || 'My family', createdBy: u.uid, createdAt: Date.now() })
      return { batch, familyKey, role: 'admin' as const }
    }
    const familyKey = choice.key.trim()
    const f = await getDoc(doc(db, 'families', familyKey)).catch(() => null)
    if (!f?.exists()) throw new Error('No family found for that family key')
    return { batch, familyKey, role: 'member' as const }
  }

  /** Writes users/{uid} (+ families/{key} when creating) atomically. `code` is stripped afterwards. */
  async function createProfile(u: User, name: string, code: string, choice: FamilyChoice) {
    const { batch, familyKey, role } = await familyBatch(u, choice)
    batch.set(doc(db, 'users', u.uid), { name, email: u.email ?? '', role, familyKey, userKey: u.uid, code })
    try { await batch.commit() } catch {
      throw new Error('Could not create profile: wrong admin signup password, config/signup missing, or Firestore rules not published')
    }
    await updateDoc(doc(db, 'users', u.uid), { code: deleteField() })
    await loadProfile(u)
  }

  async function switchFamily(choice: FamilyChoice) {
    if (!user) return
    const { batch, familyKey, role } = await familyBatch(user, choice)
    batch.update(doc(db, 'users', user.uid), { familyKey, role })
    await batch.commit()
    await loadProfile(user)
  }

  async function claim(name: string, code: string, choice: FamilyChoice) {
    if (!user) return
    const existing = await getDoc(doc(db, 'users', user.uid)).catch(() => null)
    if (existing?.exists()) await switchFamily(choice)
    else await createProfile(user, name, code, choice)
  }

  async function signup(name: string, email: string, password: string, code: string, choice: FamilyChoice) {
    registering.current = true
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password)
      try { await createProfile(cred.user, name, code, choice) } catch (e) { await cred.user.delete(); throw e }
    } finally {
      registering.current = false
    }
  }

  async function moveMember(uid: string, familyKey: string) {
    const key = familyKey.trim()
    const f = await getDoc(doc(db, 'families', key)).catch(() => null)
    if (!f?.exists()) throw new Error('No family found for that family key')
    await updateDoc(doc(db, 'users', uid), { familyKey: key, role: 'member' })
  }

  async function renameFamily(name: string) {
    if (me) await updateDoc(doc(db, 'families', me.familyKey), { name })
  }

  async function deleteFamily() {
    if (!me || !user) return
    const data = await getDocs(collection(db, 'families', me.familyKey, 'data'))
    const batch = writeBatch(db)
    data.forEach(d => batch.delete(d.ref))
    batch.delete(doc(db, 'families', me.familyKey))
    await batch.commit()
    localStorage.removeItem(`passbook:${user.uid}:${me.familyKey}`)
    await loadProfile(user)
  }

  const logout = async () => { clearGrants(); if (user) clearSessionMark(user.uid); await signOut(auth) }
  // Sign out after 2 hours without any interaction (activity shared across tabs)
  useEffect(() => {
    if (!user) return
    const KEY = 'passbook:active', LIMIT = 2 * 3600 * 1000
    const last = Number(localStorage.getItem(KEY) || 0)
    if (last && Date.now() - last > LIMIT) { logout(); return }
    let t = 0
    const touch = () => { const n = Date.now(); if (n - t > 15000) { t = n; localStorage.setItem(KEY, String(n)) } }
    touch()
    const check = () => { if (Date.now() - Number(localStorage.getItem(KEY) || Date.now()) > LIMIT) logout() }
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    evs.forEach(e => window.addEventListener(e, touch, { passive: true }))
    document.addEventListener('visibilitychange', check)
    const iv = setInterval(check, 60000)
    return () => { evs.forEach(e => window.removeEventListener(e, touch)); document.removeEventListener('visibilitychange', check); clearInterval(iv) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  return (
    <C.Provider value={{ user, me, loading, profileError, claim, login, signup, switchFamily, moveMember, renameFamily, deleteFamily, logout }}>
      {children}
    </C.Provider>
  )
}
