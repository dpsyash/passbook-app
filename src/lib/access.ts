import type { Account, Member } from './types'

export type Perm = 'none' | 'view' | 'edit'
/** monitors[subject][monitor] = what `monitor` may do across everything `subject` owns. `chain`: the monitor's own monitors inherit it too. */
export type Monitors = Record<string, Record<string, { level: 'view' | 'edit'; chain?: boolean }>>
const rank: Record<Perm, number> = { none: 0, view: 1, edit: 2 }
const max = (a: Perm, b: Perm): Perm => (rank[a] >= rank[b] ? a : b)
const min = (a: Perm, b: Perm): Perm => (rank[a] <= rank[b] ? a : b)

/** How much `viewer` may monitor `subject` (direct grant, or inherited through a chain of grants). */
export function monitorLevel(m: Monitors | undefined, subject: string, viewer: string, seen: Set<string> = new Set()): Perm {
  if (!m || !subject || !viewer) return 'none'
  if (subject === viewer) return 'edit'
  if (seen.has(subject)) return 'none'
  seen.add(subject)
  let best: Perm = 'none'
  for (const [grantee, g] of Object.entries(m[subject] ?? {})) {
    if (grantee === viewer) best = max(best, g.level)
    else if (g.chain) best = max(best, min(g.level, monitorLevel(m, grantee, viewer, seen)))
  }
  return best
}

/** Effective permission of a user on an account. Admins and owners edit; viewers never edit. */
export function perm(a: Account, uid: string, role: Member['role'], monitors?: Monitors): Perm {
  let p: Perm
  if (role === 'admin' || a.userId === uid) p = 'edit'
  else {
    const explicit = a.shared?.[uid]
    const mon = monitorLevel(monitors, a.userId, uid)
    if (explicit) p = explicit === 'private' ? 'none' : explicit === 'items' ? 'view' : explicit === 'txedit' ? 'edit' : explicit
    else if (mon !== 'none') p = mon
    else { const level = a.access ?? 'view'; p = level === 'private' ? 'none' : level === 'items' ? 'view' : level === 'txedit' ? 'edit' : level }
  }
  return role === 'viewer' && p === 'edit' ? 'view' : p
}

/** May `uid` change or reverse existing entries? Owners, admins, edit-level monitors and people granted "Edit + transactions". */
export function canEditEntries(a: Account, uid: string, role: Member['role'], monitors?: Monitors): boolean {
  if (role === 'viewer') return false
  if (role === 'admin' || a.userId === uid) return true
  const explicit = a.shared?.[uid]
  if (explicit) return explicit === 'txedit'
  if (monitorLevel(monitors, a.userId, uid) === 'edit') return true
  return a.access === 'txedit'
}

/** True when `uid` only gets the account's linked items: no balance, no passbook. Owners, admins and monitors are never limited. */
export function itemsOnly(a: Account, uid: string, role: Member['role'], monitors?: Monitors): boolean {
  if (role === 'admin' || a.userId === uid || monitorLevel(monitors, a.userId, uid) !== 'none') return false
  return (a.shared?.[uid] ?? a.access) === 'items'
}
