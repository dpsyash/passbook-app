import type { Account, Member } from './types'

export type Perm = 'none' | 'view' | 'edit'

/** Effective permission of a user on an account. Admins and owners edit; viewers never edit. */
export function perm(a: Account, uid: string, role: Member['role']): Perm {
  let p: Perm
  if (role === 'admin' || a.userId === uid) p = 'edit'
  else {
    const level = a.shared?.[uid] ?? a.access ?? 'view'
    p = level === 'private' ? 'none' : level
  }
  return role === 'viewer' && p === 'edit' ? 'view' : p
}
