import { deleteField, doc, getDoc, updateDoc } from 'firebase/firestore/lite'
import { db } from './firebase'

export interface Sess { n?: number; name?: string; at: number; last: number; device: string; tz?: string; lang?: string; info?: Record<string, string> }

/** Everything the browser exposes about this device (no network lookups). */
export function deviceClass(): 'Mobile' | 'Tablet' | 'Desktop' {
  const short = Math.min(screen.width, screen.height); const touch = navigator.maxTouchPoints > 0
  const ua = navigator.userAgent
  if (/iPad|Tablet/.test(ua) || (/Macintosh/.test(ua) && touch)) return 'Tablet'
  if (/Android/.test(ua) && !/Mobile/.test(ua)) return 'Tablet'
  if (/iPhone|Mobile|Android/.test(ua) || (touch && short < 600)) return 'Mobile'
  return 'Desktop'
}

async function permissions(): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const name of ['geolocation', 'notifications', 'camera', 'microphone', 'clipboard-read', 'persistent-storage']) {
    try { out[`Permission: ${name}`] = (await navigator.permissions.query({ name: name as PermissionName })).state } catch { /* unsupported */ }
  }
  return out
}

export async function deviceInfo(): Promise<Record<string, string>> {
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string; downlink?: number; saveData?: boolean }; userAgentData?: { platform?: string; mobile?: boolean } }
  const i: Record<string, string | undefined> = {
    'Browser agent': n.userAgent,
    'Device type': `${deviceClass()} (${innerWidth < 600 ? 'phone-width' : innerWidth < 900 ? 'tablet-width' : 'desktop-width'} window)`,
    Platform: n.userAgentData?.platform || n.platform,
    'Mobile device': n.userAgentData?.mobile === undefined ? undefined : n.userAgentData.mobile ? 'yes' : 'no',
    Screen: `${screen.width}×${screen.height} @${window.devicePixelRatio}x`,
    Window: `${innerWidth}×${innerHeight}`,
    'Color depth': `${screen.colorDepth}-bit`,
    'CPU cores': n.hardwareConcurrency ? String(n.hardwareConcurrency) : undefined,
    Memory: n.deviceMemory ? `${n.deviceMemory} GB` : undefined,
    Touch: n.maxTouchPoints ? `${n.maxTouchPoints} points` : 'no',
    Languages: n.languages?.join(', '),
    Timezone: `${Intl.DateTimeFormat().resolvedOptions().timeZone} (UTC${-new Date().getTimezoneOffset() >= 0 ? '+' : '-'}${Math.floor(Math.abs(new Date().getTimezoneOffset()) / 60)}:${String(Math.abs(new Date().getTimezoneOffset()) % 60).padStart(2, '0')})`,
    Theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    'Installed app': matchMedia('(display-mode: standalone)').matches ? 'yes (home-screen)' : 'no (browser tab)',
    Connection: n.connection ? `${n.connection.effectiveType ?? '?'}${n.connection.downlink ? ` · ${n.connection.downlink} Mbps` : ''}${n.connection.saveData ? ' · data saver' : ''}` : undefined,
    'Cookies enabled': n.cookieEnabled ? 'yes' : 'no',
    'Opened from': location.origin + location.pathname,
    Referrer: document.referrer || undefined,
    Online: n.onLine ? 'yes' : 'no',
    'Pointer': matchMedia('(pointer: coarse)').matches ? 'touch (coarse)' : 'mouse / trackpad (fine)',
    Hover: matchMedia('(hover: hover)').matches ? 'yes' : 'no',
    'Reduced motion': matchMedia('(prefers-reduced-motion: reduce)').matches ? 'yes' : 'no',
    'Local storage': (() => { try { return localStorage.length + ' keys' } catch { return 'blocked' } })(),
    ...(await permissions()),
  }
  return Object.fromEntries(Object.entries(i).filter((e): e is [string, string] => !!e[1]))
}

const SK = 'passbook:sid'
export const sessionId = () => {
  let s = localStorage.getItem(SK)
  if (!s) { s = crypto.randomUUID().slice(0, 12); localStorage.setItem(SK, s) }
  return s
}

export const deviceLabel = () => {
  const cls = deviceClass()
  const u = navigator.userAgent
  const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : 'Device'
  const br = /Edg\//.test(u) ? 'Edge' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Browser'
  return `${br} on ${os} · ${cls}`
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
  const n = old[sid]?.n ?? Math.max(0, ...Object.values(old).map(v => v.n ?? 0)) + 1
  const patch: Record<string, unknown> = {
    [`sessions.${sid}`]: { n, ...(old[sid]?.name ? { name: old[sid].name } : {}), at: old[sid]?.at ?? now, last: now, device: deviceLabel(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lang: navigator.language, info: await deviceInfo() },
  }
  for (const [k, v] of Object.entries(old)) if (k !== sid && now - v.last > STALE) patch[`sessions.${k}`] = deleteField()
  await updateDoc(doc(db, 'users', uid), patch)
  localStorage.setItem(MK(uid), '1'); localStorage.setItem('passbook:sn', String(n))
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

export const sessionNumber = () => localStorage.getItem('passbook:sn') ?? ''
export const renameSession = (uid: string, sid: string, name: string) =>
  updateDoc(doc(db, 'users', uid), { [`sessions.${sid}.name`]: name.trim() ? name.trim().slice(0, 30) : deleteField() })
