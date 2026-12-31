import { autoRetire } from './salary'
import { useMemo, useSyncExternalStore } from 'react'
import { collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction, where } from 'firebase/firestore/lite'
import { db } from './firebase'
import { canEditEntries, itemsOnly, monitorLevel, Monitors, perm, Perm } from './access'
import type { Access, Activity, Account, Bank, Data, Emi, EmiRevision, Family, Investment, Member, Txn } from './types'

import { checkIntegrity } from './integrity'
import { dueAt, emiFor, monthsToClear, today } from './utils'
type ListKey = 'banks' | 'accounts' | 'emis' | 'recurring' | 'investments' | 'deposits' | 'people' | 'events' | 'settings' | 'models' | 'records' | 'salary'

export type Coll = keyof Data
export interface Conflict { coll: Coll; id: string; mine: unknown | null; theirs: unknown | null }
export interface Change { coll: Coll; id: string; kind: 'added' | 'changed' | 'removed'; item: unknown; before?: unknown }
export interface ChangeLog { at: number; changes: Change[] }
const COLLS: Coll[] = ['banks', 'accounts', 'txns', 'emis', 'recurring', 'investments', 'deposits', 'people', 'events', 'settings', 'activity', 'models', 'records', 'salary']
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const byId = (l: unknown[]) => new Map((l as { id: string }[]).map(x => [x.id, x]))

/** What changed going from `from` to `to`. */
export function diffData(from: Data, to: Data): Change[] {
  const out: Change[] = []
  for (const c of COLLS) {
    const a = byId(from[c] as unknown[]), b = byId(to[c] as unknown[])
    b.forEach((v, id) => { const o = a.get(id); if (!o) out.push({ coll: c, id, kind: 'added', item: v }); else if (!same(o, v)) out.push({ coll: c, id, kind: 'changed', item: v, before: o }) })
    a.forEach((v, id) => { if (!b.has(id)) out.push({ coll: c, id, kind: 'removed', item: v }) })
  }
  return out
}

interface State {
  uid: string | null
  role: Member['role']
  familyKey: string | null
  family: Family | null
  data: Data
  members: Member[]
  rev: Record<string, number> // remote revision each doc was loaded at
  dirty: Record<string, boolean> // docs changed locally, not yet pushed
  base: Data // copy of the cloud data as last synced; local changes are diffed against it
  incoming: ChangeLog | null // what the last refresh brought in
  conflicts: Conflict[]
  lastSync: number | null
  busy: boolean
  error: string
  showArchived: boolean
}

const emptyData = (): Data => ({ banks: [], accounts: [], txns: [], emis: [], recurring: [], investments: [], deposits: [], people: [], events: [], settings: [], activity: [], models: [], records: [], salary: [] })
const empty = (): State => ({
  uid: null, role: 'member', familyKey: null, family: null, data: emptyData(), members: [], rev: {}, dirty: {}, base: emptyData(), incoming: null, conflicts: [], lastSync: null, busy: false, error: '', showArchived: false,
})

import { sessionGrants } from './grants'
/** Session unlocks that are still backed by a non-revoked request of mine. */
type GrantReq = { kind?: string; accountId?: string; requester?: string; status?: string; until?: number; want?: { bal: boolean; book: boolean }; updatedAt?: string }
/** My live unlock for an account: a used request, still in this session, whose access window hasn't ended. */
export const grantOf = (id: string): GrantReq | undefined => sessionGrants().includes(id) ? (state.data.settings as unknown as GrantReq[]).find(x => x.kind === 'accessReq' && x.accountId === id && x.requester === state.uid && x.status === 'used' && (x.until ?? 0) > Date.now()) : undefined
export const grantedIds = () => sessionGrants().filter(id => !!grantOf(id))
export const grantBal = (id: string) => { const g = grantOf(id); return !!g && (g.want?.bal ?? true) }
export const grantBook = (id: string) => { const g = grantOf(id); return !!g && (g.want?.book ?? true) }
let expiryTimer: ReturnType<typeof setTimeout> | undefined
/** Re-render when the nearest access window ends so the account locks again by itself. */
function armExpiry() {
  clearTimeout(expiryTimer)
  const next = Math.min(...(state.data.settings as unknown as GrantReq[]).filter(x => x.kind === 'accessReq' && x.requester === state.uid && x.status === 'used' && (x.until ?? 0) > Date.now()).map(x => x.until as number))
  if (Number.isFinite(next)) expiryTimer = setTimeout(() => set({}), Math.min(next - Date.now() + 200, 2_000_000_000))
}
export function removeRequests(ids: string[]) {
  if (!canWrite() || !ids.length) return
  set({ data: { ...state.data, settings: state.data.settings.filter(x => !ids.includes(x.id)) }, dirty: { ...state.dirty, settings: true } })
}
let state: State = empty()
const subs = new Set<() => void>()

export function set(p: Partial<State>) {
  state = { ...state, ...p }
  if (state.uid) {
    const { data, members, rev, dirty, lastSync, family, base, incoming, conflicts } = state
    localStorage.setItem(`passbook:${state.uid}:${state.familyKey}`, JSON.stringify({ data, members, rev, dirty, lastSync, family, base, incoming, conflicts }))
  }
  armExpiry()
  subs.forEach(f => f())
}

const useRaw = () => useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, () => state)

export const monitorsOf = (d: Data) => (d.settings.find(x => x.id === 'family') as { monitors?: Monitors } | undefined)?.monitors
/** The used request that unlocked this account for me (for the 🔓 badge and its time). */
export const unlockOf = (id: string) => grantOf(id)
const myPerm = (a: Account | undefined): Perm => { if (!a) return 'none'; const p = perm(a, state.uid ?? '', state.role, monitorsOf(state.data)); return p === 'none' && grantedIds().includes(a.id) ? 'view' : p }

/** State as seen by the signed-in user: accounts they can't view (and their transactions) are hidden. */
export function useStore(): State {
  const s = useRaw()
  return useMemo(() => {
    const mons = monitorsOf(s.data)
    const monitoring = (owner: string) => monitorLevel(mons, owner, s.uid ?? '') !== 'none'
    const hidden = new Set(s.showArchived ? [] : s.data.accounts.filter(a => a.archivedOn).map(a => a.id))
    const visible = new Set(s.data.accounts.filter(a => !hidden.has(a.id) && (perm(a, s.uid ?? '', s.role, mons) !== 'none' || grantedIds().includes(a.id))).map(a => a.id))
    const admin = s.role === 'admin'
    const accById = new Map(s.data.accounts.map(a => [a.id, a]))
    const shareMap = (s.data.settings.find(x => x.id === 'family') as { itemShare?: Record<string, string[]> } | undefined)?.itemShare ?? {}
    const seesOwner = (owner?: string) => admin || !owner || owner === s.uid || !!shareMap[owner]?.includes(s.uid ?? '') || monitoring(owner)
    const live = <T extends { accountId?: string; userId?: string }>(x: T) => (x.accountId ? !hidden.has(x.accountId) && visible.has(x.accountId) : seesOwner(x.userId))
    const okLink = (e: { userId?: string; link?: { kind: string; id: string } }) => {
      if (admin || e.userId === s.uid || !e.link) return true
      const l = e.link, hiddenAcc = (id: string) => !visible.has(id)
      if (l.kind === 'account') return !hiddenAcc(l.id)
      if (l.kind === 'txn') { const t = s.data.txns.find(x => x.id === l.id); return !t || visible.has(t.accountId) }
      const src = l.kind === 'emi' ? s.data.emis.find(x => x.id === l.id) : l.kind === 'recurring' ? s.data.recurring.find(x => x.id === l.id) : s.data.deposits.find(x => x.id === l.id)
      return !src || (!!(src as { accountId?: string }).accountId ? visible.has((src as { accountId: string }).accountId) : seesOwner(src.userId))
    }
    const itemsOnlyOf = (a?: Account) => !!a && !grantOf(a.id) && itemsOnly(a, s.uid ?? '', s.role, mons)
    const balOnly = (a?: Account) => itemsOnlyOf(a) || !!a && !admin && a.userId !== s.uid && !monitoring(a.userId) && !!grantOf(a.id) && !grantBook(a.id)
    const rawBal = (a: Account) => s.data.txns.reduce((t, x) => (x.accountId === a.id ? t + (x.direction === 'in' ? x.amount : -x.amount) : t), a.opening)
    const data: Data = {
      ...s.data,
      accounts: s.data.accounts.filter(a => visible.has(a.id)).map(a => (!admin && !grantBal(a.id) && a.userId !== s.uid && !monitoring(a.userId) && (a.hideBal?.includes(s.uid ?? '') || itemsOnlyOf(a)) ? { ...a, opening: 0, balHidden: true, log: undefined, limit: undefined } : a)).map(a => (balOnly(a) && !itemsOnlyOf(a) ? { ...a, opening: rawBal(a), log: undefined } : a)).sort((a, b) =>
        (s.members.find(m => m.uid === a.userId)?.name ?? '').localeCompare(s.members.find(m => m.uid === b.userId)?.name ?? '') ||
        (s.data.banks.find(x => x.id === a.bankId)?.name ?? '').localeCompare(s.data.banks.find(x => x.id === b.bankId)?.name ?? '') ||
        a.name.localeCompare(b.name)),
      txns: s.data.txns.filter(t => {
        if (!visible.has(t.accountId)) return false
        const a = accById.get(t.accountId)
        if (balOnly(a)) return false
        if (!admin && a && !grantBal(a.id) && a.userId !== s.uid && !monitoring(a.userId) && a.hideBal?.includes(s.uid ?? '') && /adjust|opening/i.test(t.type + ' ' + (t.category ?? ''))) return false
        if (admin || !a?.hideTx || grantBook(a.id) || a.userId === s.uid || monitoring(a.userId)) return true
        const h = a.hideTx
        return ![t.category, t.direction === 'in' ? '@in' : '@out'].some(k => k && h[k]?.includes(s.uid ?? ''))
      }),
      recurring: s.data.recurring.filter(live),
      events: s.data.events.filter(okLink),
      activity: admin ? s.data.activity : s.data.activity.filter(a => a.uid === s.uid),
      investments: [...s.data.investments.filter(live), ...autoRetire(s.data.salary.filter(x => seesOwner(x.userId)), s.data.investments, u => s.members.find(m => m.uid === u)?.name ?? s.data.people.find(p => p.id === u)?.name ?? '', new Date().toISOString().slice(0, 7), new Date().toISOString().slice(0, 10))],
      salary: s.data.salary.filter(x => seesOwner(x.userId)),
      deposits: s.data.deposits.filter(d => live(d) && !(d.fdAccountId && hidden.has(d.fdAccountId))),
      emis: s.data.emis.filter(e => !(e.accountId && hidden.has(e.accountId)) && !(e.loanAccountId && hidden.has(e.loanAccountId))).filter(e => !e.accountId || visible.has(e.accountId) || e.userId === s.uid || s.role === 'admin'),
    }
    const detail = new Map(s.data.people.map(p => [p.id, p]))
    const users = s.members.map(m => ({ ...m, details: detail.get(m.uid) }))
    const people: Member[] = s.data.people.filter(p => !s.members.some(m => m.uid === p.id))
      .map(p => ({ uid: p.id, name: p.name, email: '', role: 'member', familyKey: s.familyKey ?? '', userKey: p.id, managed: true, details: p }))
    return { ...s, data, members: [...users, ...people] }
  }, [s])
}

/** Permission lookup for one account, for the signed-in user. */
export function useAccess() {
  const s = useRaw()
  return useMemo(() => (accountId: string): Perm => myPerm(s.data.accounts.find(a => a.id === accountId)), [s])
}

export const deny = (msg: string) => { set({ error: msg }); return false }
export const clearError = () => set({ error: '' })
const canWrite = () => state.role !== 'viewer' || deny('Your role is read-only.')

export const getState = () => state
/** Collections marked unsaved that really differ from the last synced copy (stale flags, e.g. after undoing an edit, don't count). */
export const dirtyCount = (s: State) => {
  const keys = Object.keys(s.dirty).filter(k => s.dirty[k])
  if (!keys.length) return 0
  const changed = new Set(diffData(state.base, state.data).map(c => c.coll as string))
  return keys.filter(k => changed.has(k.startsWith('tx_') ? 'txns' : k)).length
}
export const newId = () => crypto.randomUUID()
const clean = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const txDoc = (date: string) => `tx_${date.slice(0, 4)}`

/** Load the local cache for this user. Hits Firestore only when no cache exists. */
export async function init(uid: string, familyKey: string, role: Member['role'] = 'member') {
  const raw = localStorage.getItem(`passbook:${uid}:${familyKey}`)
  state = empty()
  state.uid = uid
  state.familyKey = familyKey
  state.role = role
  if (raw) {
    const c = JSON.parse(raw)
    state = { ...state, ...c, data: { ...emptyData(), ...c.data }, base: { ...emptyData(), ...(c.base ?? c.data) }, conflicts: c.conflicts ?? [], uid, familyKey, role, busy: false, error: '' }
    subs.forEach(f => f())
  } else {
    subs.forEach(f => f())
    await refresh(true)
  }
  if (sessionStorage.getItem('passbook:login') === '1') { sessionStorage.removeItem('passbook:login'); logActivity('login', 'Signed in') }
}

const deviceName = () => {
  const u = navigator.userAgent
  const os = /iPhone|iPad/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : 'Device'
  const br = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Browser'
  return `${br} on ${os}${localStorage.getItem('passbook:sn') ? ` #${localStorage.getItem('passbook:sn')}` : ''}`
}

/** Append to the audit trail. It is saved with the next Update like any other change. */
function logActivity(kind: Activity['kind'], summary: string, details?: Activity['details']) {
  if (!state.uid || state.role === 'viewer') return
  const name = state.members.find(m => m.uid === state.uid)?.name ?? ''
  const entry: Activity = { id: newId(), at: new Date().toISOString(), uid: state.uid, name, kind, summary, device: deviceName(), ...(details ? { details } : {}) }
  set({ data: { ...state.data, activity: pruneActivity([...state.data.activity, entry]).slice(-1000) }, dirty: { ...state.dirty, activity: true } })
}

/** Days to keep history (family-wide, in the shared settings item). 0 / unset = keep forever. */
export const activityTtl = (d: Data = state.data) => Number((d.settings.find(x => x.id === 'family') as { historyTtlDays?: number } | undefined)?.historyTtlDays) || 0
const pruneActivity = (list: Activity[]) => {
  const ttl = activityTtl()
  if (!ttl) return list
  const cut = new Date(Date.now() - ttl * 864e5).toISOString()
  return list.filter(a => a.at >= cut)
}

/** Admin: delete history up to and including `date` (YYYY-MM-DD). Returns how many entries went. */
export function clearActivity(date: string): number {
  if (state.role !== 'admin') { deny('Only a family admin can delete history.'); return 0 }
  const keep = state.data.activity.filter(a => a.at.slice(0, 10) > date)
  const n = state.data.activity.length - keep.length
  if (n) set({ data: { ...state.data, activity: keep }, dirty: { ...state.dirty, activity: true } })
  return n
}

/** Admin: delete specific history entries by id (empty list = nothing). */
export function removeActivity(ids: string[]): number {
  if (state.role !== 'admin') { deny('Only a family admin can delete history.'); return 0 }
  const gone = new Set(ids)
  const keep = state.data.activity.filter(a => !gone.has(a.id))
  const n = state.data.activity.length - keep.length
  if (n) set({ data: { ...state.data, activity: keep }, dirty: { ...state.dirty, activity: true } })
  return n
}

/** Admin: keep history for this many days (0 = forever); older entries are dropped now and on every new entry. */
export function setActivityTtl(days: number) {
  if (state.role !== 'admin') { deny('Only a family admin can change the history retention.'); return }
  const cur = state.data.settings.find(x => x.id === 'family') ?? { id: 'family' }
  const settings = [...state.data.settings.filter(x => x.id !== 'family'), { ...cur, historyTtlDays: days, updatedAt: new Date().toISOString() }]
  const activity = pruneActivity.call(null, state.data.activity)
  set({ data: { ...state.data, settings }, dirty: { ...state.dirty, settings: true } })
  const kept = pruneActivity(state.data.activity)
  if (kept.length !== activity.length || kept.length !== state.data.activity.length) set({ data: { ...state.data, activity: kept }, dirty: { ...state.dirty, activity: true, settings: true } })
}

export function reset() {
  state = empty()
  subs.forEach(f => f())
}

/** Pull everything from Firestore (data docs + family members + family doc). */
export async function refresh(force = false) {
  if (!state.uid) return
  set({ busy: true, error: '' })
  try {
    const fk = state.familyKey!
    const [snap, mem, fam] = await Promise.all([
      getDocs(collection(db, 'families', fk, 'data')),
      getDocs(query(collection(db, 'users'), where('familyKey', '==', fk))),
      getDoc(doc(db, 'families', fk)),
    ])
    const data = emptyData()
    const rev: Record<string, number> = {}
    snap.forEach(d => {
      const { items = [], rev: r = 0 } = d.data() as { items: unknown[]; rev: number }
      rev[d.id] = r
      if (d.id.startsWith('tx_')) data.txns.push(...(items as Txn[]))
      else if (d.id in data) (data as unknown as Record<string, unknown[]>)[d.id].push(...items)
    })
    const members = mem.docs.map(m => ({ uid: m.id, ...(m.data() as Omit<Member, 'uid'>) }))
    const family = fam.exists() ? ({ id: fk, ...(fam.data() as Omit<Family, 'id'>) }) : null
    // three-way merge by id: remote wins unless I changed the same item locally
    const incoming = diffData(state.base, data)
    const mine = diffData(state.base, state.data)
    const merged = emptyData() as unknown as Record<Coll, { id: string }[]>
    const conflicts: Conflict[] = [...state.conflicts.filter(c => mine.some(m => m.coll === c.coll && m.id === c.id) && !same(c.mine, (byId(data[c.coll] as unknown[]).get(c.id) ?? null)))]
    const dirty: Record<string, boolean> = { ...state.dirty }
    for (const c of COLLS) {
      const remote = byId(data[c] as unknown[]) as Map<string, { id: string }>
      const local = byId(state.data[c] as unknown[]) as Map<string, { id: string }>
      const out = new Map(remote)
      for (const m of mine.filter(x => x.coll === c)) {
        if (same(remote.get(m.id) ?? null, local.get(m.id) ?? null)) continue // identical on both sides: nothing to merge
        const theirs = incoming.find(x => x.coll === c && x.id === m.id)
        if (theirs && !same(theirs.kind === 'removed' ? null : theirs.item, local.get(m.id) ?? null)) {
          if (!conflicts.some(k => k.coll === c && k.id === m.id)) conflicts.push({ coll: c, id: m.id, mine: local.get(m.id) ?? null, theirs: remote.get(m.id) ?? null })
        }
        if (m.kind === 'removed') out.delete(m.id); else out.set(m.id, local.get(m.id)!)
        dirty[c === 'txns' ? `tx_${(m.item as Txn).date.slice(0, 4)}` : c] = true
      }
      merged[c] = [...out.values()]
    }
    const seen = new Set<string>()
    const keepDirty: Record<string, boolean> = {}
    Object.keys(dirty).forEach(k => { if (dirty[k] && !seen.has(k)) keepDirty[k] = true })
    set({ data: merged as unknown as Data, base: clean(data), incoming: { at: Date.now(), changes: incoming }, conflicts, members, family, rev, dirty: keepDirty, lastSync: Date.now(), busy: false })
  } catch (e) {
    set({ busy: false, error: (e as Error).message })
  }
}

/** Push only the changed collection docs (1 transaction per dirty doc). */
export async function push() {
  const real = diffData(state.base, state.data).filter(c => c.coll !== 'activity')
  if (real.length) {
    const n = (k: string) => real.filter(c => c.kind === k).length
    const lbl = (c: Change) => { const x = c.item as Record<string, unknown>; return String(x.name ?? x.title ?? x.note ?? x.category ?? x.id) + (typeof x.amount === 'number' ? ` · ${x.amount}` : '') }
    logActivity('update', [n('added') && `${n('added')} added`, n('changed') && `${n('changed')} changed`, n('removed') && `${n('removed')} removed`].filter(Boolean).join(', '),
      real.slice(0, 100).map(c => ({ coll: c.coll, kind: c.kind, label: lbl(c) })))
  }
  const ids = Object.keys(state.dirty)
  if (!ids.length) return
  set({ busy: true, error: '' })
  const rev = { ...state.rev }
  const dirty = { ...state.dirty }
  try {
    for (const id of ids) {
      const items = id.startsWith('tx_')
        ? state.data.txns.filter(t => txDoc(t.date) === id)
        : (state.data as unknown as Record<string, unknown[]>)[id]
      const ref = doc(db, 'families', state.familyKey!, 'data', id)
      const newRev = await runTransaction(db, async tx => {
        const snap = await tx.get(ref)
        const remote = snap.exists() ? (snap.data().rev as number) : 0
        if (remote !== (rev[id] ?? 0)) throw new Error(`Someone else saved "${id}" meanwhile. Press Refresh — your changes are kept and merged, then Update again.`)
        tx.set(ref, { items: clean(items), rev: remote + 1, updatedAt: Date.now() })
        return remote + 1
      })
      rev[id] = newRev
      delete dirty[id]
    }
    set({ rev, dirty, base: Object.keys(dirty).length ? state.base : clean(state.data), conflicts: Object.keys(dirty).length ? state.conflicts : [], lastSync: Date.now(), busy: false })
  } catch (e) {
    set({ rev, dirty, busy: false, error: (e as Error).message })
  }
}

/** Replace (or delete, with null) one item by id and mark its document unsaved. */
export function setItem(coll: Coll, id: string, item: unknown | null) {
  if (!canWrite()) return
  const old = (state.data[coll] as { id: string }[]).find(x => x.id === id) as Txn | undefined
  const list = (state.data[coll] as { id: string }[]).filter(x => x.id !== id)
  const data = { ...state.data, [coll]: item ? [...list, item as { id: string }] : list }
  const ref = (item ?? old) as Txn | undefined
  const key = coll === 'txns' ? `tx_${(ref?.date ?? '').slice(0, 4)}` : coll
  const dirty = { ...state.dirty, [key]: true }
  if (coll === 'txns' && old && item && old.date.slice(0, 4) !== (item as Txn).date.slice(0, 4)) dirty[`tx_${old.date.slice(0, 4)}`] = true
  set({ data, dirty, conflicts: state.conflicts.filter(k => !(k.coll === coll && k.id === id)) })
}

export function ackIncoming(coll: Coll, id: string) {
  if (state.incoming) set({ incoming: { ...state.incoming, changes: state.incoming.changes.filter(c => !(c.coll === coll && c.id === id)) } })
}

export function resolveConflict(c: Conflict, pick: 'mine' | 'theirs') {
  let data = state.data
  if (pick === 'theirs') {
    const list = (data[c.coll] as { id: string }[]).filter(x => x.id !== c.id)
    const next = c.theirs ? [...list, c.theirs as { id: string }] : list
    data = { ...data, [c.coll]: next }
  }
  set({ data, conflicts: state.conflicts.filter(k => !(k.coll === c.coll && k.id === c.id)) })
}

/** Throw away one pending local change and go back to the last synced version. */
export function revertChange(ch: Change) {
  const list = (state.data[ch.coll] as { id: string }[]).filter(x => x.id !== ch.id)
  const next = ch.kind === 'added' ? list : [...list, (ch.kind === 'changed' ? ch.before : ch.item) as { id: string }]
  const data = { ...state.data, [ch.coll]: next }
  set({ data, dirty: diffData(state.base, data).length ? state.dirty : {}, conflicts: state.conflicts.filter(k => !(k.coll === ch.coll && k.id === ch.id)) })
}

export function upsert<K extends ListKey>(k: K, item: Data[K][number]) {
  if (!canWrite()) return
  const list = state.data[k] as { id: string }[]
  const i = list.findIndex(x => x.id === item.id)
  if (k === 'accounts') {
    const old = state.data.accounts.find(a => a.id === item.id)
    if (old && (item as Account).balHidden) item = { ...(item as Account), opening: old.opening, balHidden: undefined, log: old.log, limit: old.limit } as Data[K][number]
    if (old && myPerm(old) !== 'edit') { deny('You only have read access to this account.'); return }
    // ownership and sharing only change through handover()/setSharing()
    if (old && state.data.txns.some(t => t.accountId === old.id) && (item as Account).opening !== old.opening) { deny('Opening balance is locked once an account has transactions — use Adjust balance.'); item = { ...(item as Account), opening: old.opening } as Data[K][number] }
    if (!old && (item as Account).access === undefined) {
      const d = (state.data.settings.find(x => x.id === 'family') as { defaultAccess?: Access } | undefined)?.defaultAccess
      if (d) item = { ...(item as Account), access: d } as Data[K][number]
    }
    if (old) item = { ...(item as Account), userId: old.userId, access: old.access, shared: old.shared, hideTx: old.hideTx, hideBal: old.hideBal, history: old.history } as Data[K][number]
  }
  const next = i >= 0 ? list.map(x => (x.id === item.id ? item : x)) : [...list, item]
  set({ data: { ...state.data, [k]: next }, dirty: { ...state.dirty, [k]: true } })
}

export const isAdmin = () => state.role === 'admin'
const adminOnly = () => isAdmin() || deny('Only a family admin can delete.')

export function remove(k: ListKey, id: string) {
  if (!canWrite() || !adminOnly()) return
  if (k === 'accounts' && state.data.txns.some(t => t.accountId === id)) { deny('This account has transactions — close it instead; its passbook and history are kept.'); return }
  if (k === 'banks' && state.data.accounts.some(a => a.bankId === id)) { deny('This bank still has accounts (active or closed) — its history is kept.'); return }
  if (k === 'accounts') {
    const a = state.data.accounts.find(x => x.id === id)
    if (a && !isOwnerOrAdmin(a)) { deny('Only the owner or a family admin can delete this account.'); return }
  }
  const list = state.data[k] as { id: string }[]
  set({ data: { ...state.data, [k]: list.filter(x => x.id !== id) }, dirty: { ...state.dirty, [k]: true } })
}

const balanceOf = (accountId: string) => {
  const a = state.data.accounts.find(x => x.id === accountId)
  return state.data.txns.reduce((s, t) => (t.accountId === accountId ? s + (t.direction === 'in' ? t.amount : -t.amount) : s), a?.opening ?? 0)
}
/** Savings and current accounts can't go negative (loans and cards are the ones that carry a debt). */
export const wouldOverdraw = (accountId: string, amount: number) => {
  const a = state.data.accounts.find(x => x.id === accountId)
  return !!a && (a.type === 'savings' || a.type === 'current') && balanceOf(accountId) - amount < -0.005
}
const overdrawMsg = (accountId: string, amount: number) => {
  const a = state.data.accounts.find(x => x.id === accountId)
  return `Not enough balance in ${a?.name ?? 'this account'}: it has ${balanceOf(accountId).toLocaleString('en-IN')} and ${amount.toLocaleString('en-IN')} is needed. Add money first (income or transfer).`
}

export function upsertTxn(t: Txn): boolean {
  if (!canWrite()) return false
  const acc = state.data.accounts.find(a => a.id === t.accountId)
  if (acc && myPerm(acc) !== 'edit') { deny('You only have read access to this account.'); return false }
  const old = state.data.txns.find(x => x.id === t.id)
  if (!old && t.direction === 'out' && !t.tags.includes('recurring') && wouldOverdraw(t.accountId, t.amount)) { deny(overdrawMsg(t.accountId, t.amount)); return false }
  // a transaction always belongs to the person who owns its account
  if (acc) t = { ...t, userId: acc.userId }
  const nowIso = new Date().toISOString()
  if (old) {
    const locked = (['amount', 'date', 'accountId', 'direction', 'type'] as const).filter(k => old[k] !== t[k])
    if (locked.length) { deny('A posted transaction can\'t be changed — reverse it and enter the correct one. History is never rewritten.'); return false }
    const log = [...(old.log ?? [])]
    ;([['Category', old.category, t.category], ['Note', old.note, t.note], ['Tags', old.tags.join(','), t.tags.join(',')]] as const).forEach(([field, from, to]) => { if (from !== to) log.push({ at: nowIso, by: state.uid ?? '', field, from, to }) })
    t = { ...t, log, reversalOf: old.reversalOf, reversedBy: old.reversedBy }
  }
  t = { ...t, createdAt: old?.createdAt ?? t.createdAt ?? nowIso, updatedAt: nowIso }
  const txns = old ? state.data.txns.map(x => (x.id === t.id ? t : x)) : [...state.data.txns, t]
  const dirty = { ...state.dirty, [txDoc(t.date)]: true }
  if (old) dirty[txDoc(old.date)] = true
  set({ data: { ...state.data, txns }, dirty })
  return true
}

/** Banking rule: posted entries are never deleted. Use reverseTxn() to correct one. */
/** Full edit of one entry (owner or admin): any field, logged on the entry. */
export function editTxn(next: Txn): boolean {
  if (!canWrite()) return false
  const old = state.data.txns.find(x => x.id === next.id)
  if (!old) return false
  const a = state.data.accounts.find(x => x.id === old.accountId)
  if (!a || !canEditEntries(a, state.uid ?? '', state.role, monitorsOf(state.data))) { deny('Changing entries needs “Edit + transactions” access to this account.'); return false }
  if (!(next.amount > 0)) { deny('Enter an amount above zero.'); return false }
  const at = new Date().toISOString()
  const log = [...(old.log ?? [])]
  ;(['date', 'amount', 'direction', 'type', 'category', 'note'] as const).forEach(k => { if (old[k] !== next[k]) log.push({ at, field: k, from: String(old[k]), to: String(next[k]) } as NonNullable<Txn['log']>[number]) })
  const t = { ...next, accountId: old.accountId, userId: old.userId, log, updatedAt: at }
  const dirty: Record<string, boolean> = { ...state.dirty, [txDoc(old.date)]: true, [txDoc(t.date)]: true }
  // The other leg of a transfer / EMI / part-payment follows the new date and amount so both passbooks stay in step.
  const moved = old.date !== t.date || old.amount !== t.amount
  const txns = state.data.txns.map(x => {
    if (x.id === t.id) return t
    if (!moved || !old.transferId || x.transferId !== old.transferId || x.reversedBy || x.reversalOf) return x
    dirty[txDoc(x.date)] = true; dirty[txDoc(t.date)] = true
    const split = x.emiSplit ? { principal: Math.max(0, t.amount - x.emiSplit.interest), interest: Math.min(x.emiSplit.interest, t.amount) } : undefined
    return { ...x, date: t.date, amount: t.amount, ...(split ? { emiSplit: split } : {}), updatedAt: at }
  })
  set({ data: { ...state.data, txns }, dirty })
  return true
}

/** Hard-delete one entry from a passbook (owner or admin). Prefer Reverse when you want to keep an audit trail. */
export function removeTxn(id: string) {
  if (!canWrite() || !adminOnly()) return
  const t = state.data.txns.find(x => x.id === id)
  if (!t) return
  const a = state.data.accounts.find(x => x.id === t.accountId)
  if (!a || !isOwnerOrAdmin(a)) { deny('Only the account owner or a family admin can delete entries.'); return }
  const dirty = { ...state.dirty, [txDoc(t.date)]: true }
  const txns = state.data.txns.filter(x => x.id !== id).map(x => (x.reversedBy === id ? { ...x, reversedBy: undefined } : x))
  set({ data: { ...state.data, txns }, dirty })
}

export function reverseTxn(id: string, reason: string) {
  const first = state.data.txns.find(x => x.id === id)
  if (!first) return
  const group = first.transferId ? state.data.txns.filter(x => x.transferId === first.transferId) : [first]
  const nowIso = new Date().toISOString(), date = nowIso.slice(0, 10)
  for (const old of group) {
    const acc = state.data.accounts.find(a => a.id === old.accountId)
    if (acc && myPerm(acc) !== 'edit') { deny('You only have read access to the account(s) involved.'); return }
    if (acc?.closedOn) { deny('An account involved is closed.'); return }
    if (old.reversedBy || old.reversalOf) { deny('This entry is already reversed (or is itself a reversal).'); return }
  }
  if (!canWrite()) return
  let txns = state.data.txns
  const dirty = { ...state.dirty, [txDoc(date)]: true }
  for (const old of group) {
    const rid = `rev-${old.id}`
    const rev: Txn = { ...old, id: rid, date, direction: old.direction === 'in' ? 'out' : 'in', note: `Reversal of ${old.date} ${old.category || old.type}: ${reason}`, tags: ['reversal'], reversalOf: old.id, reversedBy: undefined, log: undefined, createdAt: nowIso, updatedAt: nowIso }
    const orig: Txn = { ...old, reversedBy: rid, log: [...(old.log ?? []), { at: nowIso, by: state.uid ?? '', field: 'Reversed', from: '', to: reason }] }
    txns = txns.map(x => (x.id === old.id ? orig : x)).concat(rev)
    dirty[txDoc(old.date)] = true
  }
  set({ data: { ...state.data, txns }, dirty })
}

/** Move money between two accounts: two linked entries that don't count as income or spending. */
export function postTransfer(fromId: string, toId: string, amount: number, date: string, note: string) {
  const f = state.data.accounts.find(x => x.id === fromId), t = state.data.accounts.find(x => x.id === toId)
  if (!f || !t || fromId === toId) { deny('Pick two different accounts.'); return false }
  if (!(amount > 0)) { deny('Enter an amount above zero.'); return false }
  if (f.closedOn || t.closedOn) { deny('A closed account can\'t be used.'); return false }
  if (wouldOverdraw(fromId, amount)) { deny(overdrawMsg(fromId, amount)); return false }
  if (myPerm(f) !== 'edit' || myPerm(t) !== 'edit') { deny('You need edit access to both accounts.'); return false }
  if (!canWrite()) return false
  const nowIso = new Date().toISOString(), tid = newId()
  const mk = (a: Account, dir: 'in' | 'out', other: Account): Txn => ({ id: newId(), accountId: a.id, userId: a.userId, date, amount, direction: dir, type: 'transfer', category: 'Transfer', note: `${dir === 'out' ? 'To' : 'From'} ${other.name}${note ? ': ' + note : ''}`, tags: ['transfer'], transferId: tid, createdAt: nowIso, updatedAt: nowIso })
  set({ data: { ...state.data, txns: [...state.data.txns, mk(f, 'out', t), mk(t, 'in', f)] }, dirty: { ...state.dirty, [txDoc(date)]: true } })
  return true
}

/** Reconcile with the bank: posts an adjustment entry for the difference; nothing in the past is altered. */
export function adjustBalance(accountId: string, actual: number, date: string, reason: string) {
  const a = state.data.accounts.find(x => x.id === accountId)
  if (!a || !canWrite()) return
  if (myPerm(a) !== 'edit') { deny('You only have read access to this account.'); return }
  if (a.closedOn) { deny('This account is closed.'); return }
  const current = state.data.txns.reduce((s, t) => (t.accountId === accountId ? s + (t.direction === 'in' ? t.amount : -t.amount) : s), a.opening)
  const diff = Math.round((actual - current) * 100) / 100
  if (!diff) return
  const nowIso = new Date().toISOString()
  const t: Txn = { id: newId(), accountId, userId: a.userId, date, amount: Math.abs(diff), direction: diff > 0 ? 'in' : 'out', type: 'adjustment', category: 'Balance adjustment', note: `Reconciled to ${actual}: ${reason}`, tags: ['adjustment'], createdAt: nowIso, updatedAt: nowIso }
  const log = [...(a.log ?? []), { date, field: 'Balance adjusted', from: String(current), to: `${actual} (${reason})` }]
  set({ data: { ...state.data, txns: [...state.data.txns, t], accounts: state.data.accounts.map(x => (x.id === accountId ? { ...x, log } : x)) }, dirty: { ...state.dirty, [txDoc(date)]: true, accounts: true } })
}

const isOwnerOrAdmin = (a: Account) => state.role === 'admin' || a.userId === state.uid

function patchAccount(id: string, fn: (a: Account) => Account) {
  const a = state.data.accounts.find(x => x.id === id)
  if (!a) return
  if (!isOwnerOrAdmin(a)) { deny('Only the owner or a family admin can change ownership and sharing.'); return }
  if (!canWrite()) return
  set({ data: { ...state.data, accounts: state.data.accounts.map(x => (x.id === id ? fn(x) : x)) }, dirty: { ...state.dirty, accounts: true } })
}

/** Transfer an account (and, optionally, its transactions' person) to another member. */
/** Admin: a login-less person got a real login, so every reference to their old id now points at the new uid. */
export function rekeyPerson(oldId: string, newId: string) {
  if (!isAdmin()) return deny('Only a family admin can do this.')
  const data = { ...state.data } as unknown as Record<string, unknown[]>
  const dirty = { ...state.dirty }
  for (const k of Object.keys(data)) {
    const txt = JSON.stringify(data[k])
    if (!txt.includes(oldId)) continue
    data[k] = JSON.parse(txt.split(oldId).join(newId))
    if (k === 'txns') for (const t of data.txns as Txn[]) dirty[txDoc(t.date)] = true
    else dirty[k] = true
  }
  set({ data: data as unknown as Data, dirty })
}

export function handover(id: string, toUid: string, moveTxns: boolean) {
  const from = state.data.accounts.find(a => a.id === id)?.userId ?? ''
  patchAccount(id, a => ({
    ...a, userId: toUid,
    history: [...(a.history ?? []), { date: new Date().toISOString().slice(0, 10), from, to: toUid, by: state.uid ?? '' }],
  }))
  if (moveTxns && state.data.accounts.find(a => a.id === id)?.userId === toUid) {
    const touched = new Set<string>()
    const txns = state.data.txns.map(t => {
      if (t.accountId !== id || t.userId === toUid) return t
      touched.add(txDoc(t.date))
      return { ...t, userId: toUid }
    })
    const dirty = { ...state.dirty }
    touched.forEach(d => { dirty[d] = true })
    set({ data: { ...state.data, txns }, dirty })
  }
}

export function setHideBal(id: string, hideBal: string[]) {
  patchAccount(id, a => ({ ...a, hideBal }))
}

export function setHideTx(id: string, hideTx: Account['hideTx']) {
  patchAccount(id, a => ({ ...a, hideTx }))
}

export function setSharing(id: string, access: Account['access'], shared: Account['shared']) {
  patchAccount(id, a => ({ ...a, access, shared }))
}

/** Who may monitor `subject`'s accounts: admin, the subject, or someone with edit-level monitoring of them. */
export function setMonitors(subject: string, grants: Monitors[string]) {
  const me = state.uid ?? ''
  if (state.role !== 'admin' && monitorLevel(monitorsOf(state.data), subject, me) !== 'edit') { deny('Only the person, a family admin or their editor-level monitor can change this.'); return }
  if (!canWrite()) return
  const fam = (state.data.settings.find(x => x.id === 'family') ?? { id: 'family' }) as { id: string; monitors?: Monitors }
  const monitors = { ...(fam.monitors ?? {}) }
  if (Object.keys(grants).length) monitors[subject] = grants; else delete monitors[subject]
  upsert('settings', { ...fam, monitors } as never)
}

export function setMembers(members: Member[]) { set({ members }) }
export function setFamily(family: Family | null) { set({ family }) }

export type { Account, Bank, Emi, Investment }

/** Apply the automatic fixes from checkIntegrity() and mark every changed document for saving. */
export function repairData() {
  if (!canWrite()) return
  const { fixed } = checkIntegrity(state.data, state.members)
  const dirty = { ...state.dirty }
  ;(['banks', 'accounts', 'emis', 'recurring', 'investments', 'deposits', 'people'] as const).forEach(k => {
    if (JSON.stringify(fixed[k]) !== JSON.stringify(state.data[k])) dirty[k] = true
  })
  const before = new Map(state.data.txns.map(t => [t.id, t]))
  fixed.txns.forEach(t => { const o = before.get(t.id); if (o && JSON.stringify(o) !== JSON.stringify(t)) dirty[txDoc(t.date)] = true })
  set({ data: fixed, dirty })
}

/** Deposits whose savings account is missing (never set, or no longer there). */
export const orphanDeposits = (d: Data) => d.deposits.filter(x => x.bankId && !d.accounts.some(a => a.id === x.accountId && !a.archivedOn))
/**
 * Every deposit hangs under one savings account per person per bank: use the person's existing one, or create "<Bank> Savings".
 * Only links; no money moves. Returns how many deposits were linked.
 */
export function linkDepositsToSavings(): number {
  if (!canWrite()) return 0
  const orphans = orphanDeposits(state.data).filter(x => state.role === 'admin' || x.userId === state.uid)
  if (!orphans.length) return 0
  let accounts = [...state.data.accounts], deposits = [...state.data.deposits]
  for (const dep of orphans) {
    let sv = accounts.find(a => a.userId === dep.userId && a.bankId === dep.bankId && a.type === 'savings' && !a.closedOn && !a.archivedOn)
    if (!sv) {
      const bank = state.data.banks.find(b => b.id === dep.bankId)?.name ?? 'Bank'
      sv = { id: newId(), userId: dep.userId, bankId: dep.bankId, name: `${bank} Savings`, type: 'savings', last4: '', opening: 0, openedOn: dep.startDate, note: 'Auto-created to hold linked deposits' }
      accounts = [...accounts, sv]
    }
    const svId = sv.id
    accounts = accounts.map(a => a.id === svId ? { ...a, linked: [...new Set([...(a.linked ?? []), ...(dep.fdAccountId ? [dep.fdAccountId] : [])])] } : a)
    deposits = deposits.map(x => x.id === dep.id ? { ...x, accountId: svId } : x)
  }
  set({ data: { ...state.data, accounts, deposits }, dirty: { ...state.dirty, accounts: true, deposits: true } })
  return orphans.length
}

/** Outstanding principal of a loan account (0 when cleared or not a loan). */
export const loanOutstanding = (loanId: string) => Math.abs(balanceOf(loanId))
/** Direction that reduces a loan's debt (older loans were entered with a positive opening balance). */
const repayDir = (loanId: string): 'in' | 'out' => (balanceOf(loanId) <= 0 ? 'in' : 'out')

/**
 * Posts one EMI instalment: the full EMI leaves the paying (savings) account, and the principal part
 * is credited to the loan account (interest for the month = outstanding × rate / 12).
 * Returns false (nothing posted) if the paying account can't cover it.
 */
export function postEmi(x: Emi, k: number, due: string, auto: boolean): boolean {
  const pay = x.accountId ? state.data.accounts.find(a => a.id === x.accountId) : undefined
  const loan = x.loanAccountId ? state.data.accounts.find(a => a.id === x.loanAccountId) : undefined
  if (pay && wouldOverdraw(pay.id, x.monthly)) { deny(`EMI ${k} of ${x.title} not paid: ${overdrawMsg(pay.id, x.monthly)}`); return false }
  const id = auto ? `emi-${x.id}-${k}` : newId()
  let split: { principal: number; interest: number } | undefined
  if (loan && !loan.closedOn) {
    const out = loanOutstanding(loan.id)
    if (out > 0) {
      const interest = Math.min(Math.round(out * (loan.rate ?? x.rate) / 1200 * 100) / 100, x.monthly)
      split = { principal: Math.min(out, Math.round((x.monthly - interest) * 100) / 100), interest }
    }
  }
  const note = `EMI ${k}/${x.tenure}${auto ? ' (auto)' : ''}${split ? ` · principal ${split.principal}, interest ${split.interest}` : ''}`
  if (pay && !upsertTxn({ id, accountId: pay.id, userId: pay.userId, date: due, amount: x.monthly, direction: 'out', type: 'emi', category: x.title, note, tags: auto ? ['emi', 'auto'] : ['emi'], transferId: split ? id : undefined })) return false
  if (loan && split && split.principal > 0) upsertTxn({ id: `emip-${id}`, accountId: loan.id, userId: loan.userId, date: due, amount: split.principal, direction: repayDir(loan.id), type: 'transfer', category: x.title, note: `Principal repaid by EMI ${k}/${x.tenure} from ${pay?.name ?? 'cash'}`, tags: ['emi-principal'], transferId: pay ? id : undefined, emiSplit: split })
  return true
}

/** Records instalments whose due date has already passed as paid history on the loan only (savings are not touched). */
export function backfillEmi(x: Emi, loan: Account, principal: number, count: number) {
  const dir = repayDir(loan.id)
  let bal = principal
  for (let k = 1; k <= count && bal > 0; k++) {
    const interest = Math.min(Math.round(bal * x.rate / 1200 * 100) / 100, x.monthly)
    const pr = Math.min(bal, Math.round((x.monthly - interest) * 100) / 100)
    upsertTxn({ id: `emih-${x.id}-${k}`, accountId: loan.id, userId: loan.userId, date: dueAt(x, k - 1), amount: pr, direction: dir, type: 'transfer', category: x.title, note: `EMI ${k}/${x.tenure} paid (past due date) · principal ${pr}, interest ${interest}`, tags: ['emi-principal', 'historical'], emiSplit: { principal: pr, interest } })
    bal -= pr
  }
}

/** Returns the EMI with a revision entry appended (the opening entry is added if missing). */
export function withRevision(prev: Emi | null, next: Emi, kind: EmiRevision['kind'], date: string, extra: Partial<EmiRevision> = {}): Emi {
  const hist = [...(prev?.revisions ?? next.revisions ?? [])]
  if (kind === 'opening') return { ...next, revisions: [{ date, kind, emi: next.monthly, tenure: next.tenure, outstanding: next.principal, note: 'Opening EMI', ...extra }] }
  if (!hist.length && prev) hist.push({ date: prev.startDate, kind: 'opening', emi: prev.monthly, tenure: prev.tenure, outstanding: prev.principal, note: 'Opening EMI' })
  return { ...next, revisions: [...hist, { date, kind, emi: next.monthly, tenure: next.tenure, ...extra }] }
}

/** Part-payment (prepayment): reduces the principal now; either shortens the tenure or lowers the EMI. */
export function prepayLoan(loanId: string, payFromId: string, amount: number, date: string, mode: 'tenure' | 'emi' | 'none') {
  const loan = state.data.accounts.find(a => a.id === loanId), pay = state.data.accounts.find(a => a.id === payFromId)
  const emi = state.data.emis.find(e => e.loanAccountId === loanId && (e.status ?? 'active') !== 'closed')
  if (!loan || (!pay && mode !== 'none')) return deny('Pick the account the part-payment comes from.')
  const out = loanOutstanding(loanId)
  if (!(amount > 0) || amount > out) return deny(`Enter an amount between 1 and the outstanding ${out.toLocaleString('en-IN')}.`)
  if (pay && date >= today() && wouldOverdraw(payFromId, amount)) return deny(overdrawMsg(payFromId, amount))
  const id = newId()
  const ok = !pay || upsertTxn({ id, accountId: pay.id, userId: pay.userId, date, amount, direction: 'out', type: 'emi', category: 'Loan part-payment', note: `Part-payment to ${loan.name}`, tags: ['prepayment'], transferId: id })
  if (!ok) return false
  upsertTxn({ id: `emip-${id}`, accountId: loan.id, userId: loan.userId, date, amount, direction: repayDir(loan.id), type: 'transfer', category: 'Loan part-payment', note: pay ? `Part-payment from ${pay.name}` : 'Part-payment (recorded, paid outside the app)', tags: ['prepayment'], ...(pay ? { transferId: id } : {}), emiSplit: { principal: amount, interest: 0 } })
  const left = out - amount
  let change = `Part-payment ${amount}`
  if (emi && mode !== 'none') {
    const rate = loan.rate ?? emi.rate, remaining = Math.max(1, emi.tenure - emi.paid)
    let next = emi
    if (left <= 0) next = { ...emi, status: 'closed', paid: emi.tenure }
    else if (mode === 'tenure') { const n = monthsToClear(left, rate, emi.monthly); if (isFinite(n)) next = { ...emi, tenure: emi.paid + n } }
    else next = { ...emi, monthly: Math.max(1, Math.round(emiFor(left, rate, remaining))) }
    change += mode === 'tenure' ? ` · tenure ${emi.tenure}→${next.tenure}` : ` · EMI ${emi.monthly}→${next.monthly}`
    upsert('emis', withRevision(emi, next, 'part-payment', date, { prepaid: amount, outstanding: left, txnId: `emip-${id}`, note: mode === 'tenure' ? 'EMI kept, tenure shortened' : 'Tenure kept, EMI lowered' }))
  }
  upsert('accounts', { ...loan, log: [...(loan.log ?? []), { date, field: 'Part-payment', from: String(out), to: `${left} outstanding (${change})` }] })
  return true
}

/**
 * Admin only: permanently erases data for a fresh start. 'transactions' clears every ledger entry (accounts stay, balances return to opening);
 * 'finance' also clears banks, accounts, EMIs, recurring, investments and deposits (family members are kept).
 */
export async function wipeData(scope: 'transactions' | 'finance') {
  if (state.role !== 'admin' || !state.familyKey) return deny('Only the family admin can erase data.')
  set({ busy: true, error: '' })
  try {
    const colls: Coll[] = scope === 'finance' ? ['banks', 'accounts', 'emis', 'recurring', 'investments', 'deposits'] : []
    const snap = await getDocs(collection(db, 'families', state.familyKey, 'data'))
    const kill = snap.docs.map(d => d.id).filter(id => id.startsWith('tx_') || (colls as string[]).includes(id))
    for (const id of kill) await deleteDoc(doc(db, 'families', state.familyKey, 'data', id))
    const data = { ...state.data, txns: [] as Txn[] } as Data
    colls.forEach(c => { (data as unknown as Record<string, unknown[]>)[c] = [] })
    const rev = { ...state.rev }
    kill.forEach(id => delete rev[id])
    const dirty = Object.fromEntries(Object.entries(state.dirty).filter(([k]) => !kill.includes(k)))
    set({ data, base: clean(data), rev, dirty, conflicts: [], incoming: null, lastSync: Date.now(), busy: false })
    return true
  } catch (e) {
    set({ busy: false, error: (e as Error).message })
    return false
  }
}

export const setShowArchived = (showArchived: boolean) => set({ showArchived })

/** Everything that belongs to an account: used to preview a delete. */
export function accountFootprint(id: string) {
  const d = state.data
  const txns = d.txns.filter(t => t.accountId === id)
  const txnIds = new Set(txns.map(t => t.id))
  const otherLegs = d.txns.filter(t => t.accountId !== id && t.transferId && txns.some(x => x.transferId === t.transferId))
  const emis = d.emis.filter(e => e.accountId === id || e.loanAccountId === id)
  const recurring = d.recurring.filter(r => r.accountId === id)
  const investments = d.investments.filter(i => i.accountId === id)
  const deposits = d.deposits.filter(x => x.accountId === id || x.fdAccountId === id)
  const refs = new Set([id, ...emis.map(e => e.id), ...recurring.map(r => r.id), ...deposits.map(x => x.id), ...txnIds])
  const events = d.events.filter(e => e.link && refs.has(e.link.id))
  const linkedFrom = d.accounts.filter(a => a.id !== id && a.linked?.includes(id))
  return { txns, otherLegs, emis, recurring, investments, deposits, events, linkedFrom }
}

/** Soft delete: the account and all its entries are hidden until "Show archived" is on. */
export function archiveAccount(id: string) {
  if (!canWrite() || !adminOnly()) return
  const a = state.data.accounts.find(x => x.id === id)
  if (!a) return
  if (!isOwnerOrAdmin(a)) { deny('Only the owner or a family admin can delete this account.'); return }
  const log = [...(a.log ?? []), { date: new Date().toISOString().slice(0, 10), field: 'Account archived', from: '', to: '' }]
  set({ data: { ...state.data, accounts: state.data.accounts.map(x => (x.id === id ? { ...x, archivedOn: log[log.length - 1].date, log } : x)) }, dirty: { ...state.dirty, accounts: true } })
}

export function restoreAccount(id: string) {
  if (!canWrite()) return
  const a = state.data.accounts.find(x => x.id === id)
  if (!a) return
  if (!isOwnerOrAdmin(a)) { deny('Only the owner or a family admin can restore this account.'); return }
  const log = [...(a.log ?? []), { date: new Date().toISOString().slice(0, 10), field: 'Account restored', from: '', to: '' }]
  set({ data: { ...state.data, accounts: state.data.accounts.map(x => (x.id === id ? { ...x, archivedOn: undefined, log } : x)) }, dirty: { ...state.dirty, accounts: true } })
}

/** Hard delete (admin only): the account and everything that belongs to it, no trace. */
export function eraseAccount(id: string) {
  if (state.role !== 'admin') { deny('Only a family admin can permanently erase an account.'); return }
  const fp = accountFootprint(id)
  const gone = (arr: { id: string }[]) => new Set(arr.map(x => x.id))
  const tx = gone(fp.txns), em = gone(fp.emis), rc = gone(fp.recurring), inv = gone(fp.investments), dp = gone(fp.deposits), ev = gone(fp.events)
  const dirty: Record<string, boolean> = { ...state.dirty, accounts: true }
  fp.txns.forEach(t => { dirty[txDoc(t.date)] = true })
  if (em.size) dirty.emis = true
  if (rc.size) dirty.recurring = true
  if (inv.size) dirty.investments = true
  if (dp.size) dirty.deposits = true
  if (ev.size) dirty.events = true
  const d = state.data
  set({
    data: {
      ...d,
      txns: d.txns.filter(t => !tx.has(t.id)),
      emis: d.emis.filter(x => !em.has(x.id)),
      recurring: d.recurring.filter(x => !rc.has(x.id)),
      investments: d.investments.filter(x => !inv.has(x.id)),
      deposits: d.deposits.filter(x => !dp.has(x.id)),
      events: d.events.filter(x => !ev.has(x.id)),
      accounts: d.accounts.filter(a => a.id !== id).map(a => (a.linked?.includes(id) ? { ...a, linked: a.linked.filter(x => x !== id) } : a)),
    },
    dirty,
  })
  if (fp.linkedFrom.length) dirty.accounts = true
}
