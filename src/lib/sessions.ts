import { deleteField, doc, getDoc, updateDoc } from 'firebase/firestore/lite'
import { db } from './firebase'

export interface Sess { at: number; last: number; device: string; tz?: string; lang?: string }

const SK = 'passbook:sid'
export const sessionId = () => {
  let s = localStorage.getItem(SK)
  if (!s) { s = crypto.randomUUID().slice(0, 12); localStorage.setItem(SK, s) }
  return s
}

export const deviceLabel = () => {
  const u = navigator.userAgent
  const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : 'Device'
  const br = /Edg\//.test(u) ? 'Edge' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Browser'
  return `${br} on ${os}`
}

const STALE = 30 * 24 * 3600_000

const MK = (uid: string) => `passbook:sess:${uid}`
export const clearSessionMark = (uid: string) => localStorage.removeItem(MK(uid))

/** Record this device as an active session. Returns false if this device had one that was since terminated. */
export async function registerSession(uid: string): Promise<boolean> {
  const sid = sessionId(); const now = Date.now()
  const snap = await getDoc(doc(db, 'users', uid))
  const old = (snap.data()?.sessions ?? {}) as Record<string, Sess>
  if (localStorage.getItem(MK(uid)) && !old[sid]) { clearSessionMark(uid); return false }
  const patch: Record<string, unknown> = {
    [`sessions.${sid}`]: { at: old[sid]?.at ?? now, last: now, device: deviceLabel(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lang: navigator.language },
  }
  for (const [k, v] of Object.entries(old)) if (k !== sid && now - v.last > STALE) patch[`sessions.${k}`] = deleteField()
  await updateDoc(doc(db, 'users', uid), patch)
  localStorage.setItem(MK(uid), '1')
  return true
}

/** Returns false when this device's session was terminated elsewhere; otherwise refreshes its heartbeat. */
export async function heartbeat(uid: string): Promise<boolean> {
  const sid = sessionId()
  const snap = await getDoc(doc(db, 'users', uid))
  const s = (snap.data()?.sessions ?? {}) as Record<string, Sess>
  if (!s[sid]) return !localStorage.getItem(MK(uid)) ? true : (clearSessionMark(uid), false)
  await updateDoc(doc(db, 'users', uid), { [`sessions.${sid}.last`]: Date.now() }).catch(() => undefined)
  return true
}

export async function fetchSessions(uid: string): Promise<Record<string, Sess>> {
  const snap = await getDoc(doc(db, 'users', uid))
  return (snap.data()?.sessions ?? {}) as Record<string, Sess>
}

export const terminateSession = (uid: string, sid: string) =>
  updateDoc(doc(db, 'users', uid), { [`sessions.${sid}`]: deleteField() })
