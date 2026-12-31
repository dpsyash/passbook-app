import { deny, getState, set, useStore } from './store'

/** save: auto-save every N seconds (0 = manual). fetch*: when to pull the latest from the cloud. */
export type SyncPrefs = { save: number; fetchOpen: boolean; fetchFocus: boolean; fetchEvery: number }

export const PRESETS: { id: string; icon: string; name: string; use: string; p: SyncPrefs }[] = [
  { id: 'everyday', icon: '🙂', name: 'Everyday', use: 'Normal use: you press Update yourself; latest data is fetched when the app opens.', p: { save: 0, fetchOpen: true, fetchFocus: false, fetchEvery: 0 } },
  { id: 'editor', icon: '✍️', name: 'Active editor', use: 'Adds lots of entries: saves every 30s and keeps fetching others\' changes.', p: { save: 30, fetchOpen: true, fetchFocus: true, fetchEvery: 300 } },
  { id: 'viewer', icon: '👀', name: 'Viewer / monitor', use: 'Only reads: always fresh data, never saves.', p: { save: 0, fetchOpen: true, fetchFocus: true, fetchEvery: 60 } },
  { id: 'lowdata', icon: '📶', name: 'Low data / travel', use: 'Slow or costly network: everything manual, nothing fetched on its own.', p: { save: 0, fetchOpen: false, fetchFocus: false, fetchEvery: 0 } },
  { id: 'shared', icon: '📱', name: 'Shared device', use: 'Several people use this device: saves every 10s so nothing is left behind.', p: { save: 10, fetchOpen: true, fetchFocus: true, fetchEvery: 0 } },
]
export const DEFAULT_PREFS = PRESETS[0].p
export const presetOf = (p: SyncPrefs) => PRESETS.find(x => x.p.save === p.save && x.p.fetchOpen === p.fetchOpen && x.p.fetchFocus === p.fetchFocus && x.p.fetchEvery === p.fetchEvery)

type Fam = { id: string; syncPrefs?: Record<string, SyncPrefs> }
const fam = (settings: { id: string }[]) => settings.find(x => x.id === 'family') as Fam | undefined

export function useSyncPrefs(uid: string | undefined): SyncPrefs {
  const s = useStore()
  return { ...DEFAULT_PREFS, ...((uid && fam(s.data.settings)?.syncPrefs?.[uid]) || {}) }
}

/** Admins can set anyone's; members set their own. Stored in the shared family settings item. */
export function saveSyncPrefs(uid: string, p: SyncPrefs) {
  const s = getState()
  if (s.role !== 'admin' && s.uid !== uid) { deny('You can only change your own sync behaviour.'); return }
  const cur = (fam(s.data.settings) ?? { id: 'family' }) as Fam
  const next = { ...cur, syncPrefs: { ...(cur.syncPrefs ?? {}), [uid]: p }, updatedAt: new Date().toISOString() }
  set({ data: { ...s.data, settings: [...s.data.settings.filter(x => x.id !== 'family'), next as never] }, dirty: { ...s.dirty, settings: true } })
}
