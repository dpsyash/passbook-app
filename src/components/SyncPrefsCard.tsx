import { PRESETS, presetOf, saveSyncPrefs, SyncPrefs, useSyncPrefs } from '../lib/syncPrefs'

const SAVE: [number, string][] = [[0, 'Manual (press Update)'], [10, 'Every 10 seconds'], [30, 'Every 30 seconds'], [60, 'Every minute'], [300, 'Every 5 minutes']]
const EVERY: [number, string][] = [[0, 'Never'], [60, 'Every minute'], [300, 'Every 5 minutes'], [900, 'Every 15 minutes']]

/** Per-member default save / fetch behaviour, with use-case presets. */
export function SyncPrefsCard({ uid, name, mine, canEdit }: { uid: string; name: string; mine: boolean; canEdit: boolean }) {
  const p = useSyncPrefs(uid)
  const cur = presetOf(p)
  const put = (x: Partial<SyncPrefs>) => saveSyncPrefs(uid, { ...p, ...x })
  const opt = (list: [number, string][], v: number) => list.some(o => o[0] === v) ? list : [...list, [v, `Every ${v}s`] as [number, string]]
  return (
    <div className="set-group">
      <div className="set-gtitle">☁ Save &amp; fetch — {mine ? 'my default' : name}</div>
      <div className="set-line col">
        <span className="set-lt"><b>Use case</b><small>{cur ? cur.use : 'Custom mix of the options below.'}</small></span>
        <div className="presets">
          {PRESETS.map(x => <button key={x.id} disabled={!canEdit} className={`preset ${cur?.id === x.id ? 'on' : ''}`} onClick={() => saveSyncPrefs(uid, x.p)}><span>{x.icon}</span><b>{x.name}</b></button>)}
        </div>
      </div>
      <label className="set-line"><span className="set-lt"><b>Save to cloud</b><small>Auto-save pushes your local changes</small></span>
        <select disabled={!canEdit} value={p.save} onChange={e => put({ save: Number(e.target.value) })}>{opt(SAVE, p.save).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="set-line"><span className="set-lt"><b>Fetch when app opens</b><small>Get the latest as soon as you start</small></span>
        <input type="checkbox" className="switch" disabled={!canEdit} checked={p.fetchOpen} onChange={e => put({ fetchOpen: e.target.checked })} /></label>
      <label className="set-line"><span className="set-lt"><b>Fetch when you come back</b><small>After switching apps or tabs (max once a minute)</small></span>
        <input type="checkbox" className="switch" disabled={!canEdit} checked={p.fetchFocus} onChange={e => put({ fetchFocus: e.target.checked })} /></label>
      <label className="set-line"><span className="set-lt"><b>Fetch in the background</b><small>Keeps data fresh while the app stays open</small></span>
        <select disabled={!canEdit} value={p.fetchEvery} onChange={e => put({ fetchEvery: Number(e.target.value) })}>{opt(EVERY, p.fetchEvery).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <p className="muted small" style={{ margin: '.5rem .9rem .8rem' }}>Saved with the next Update. Offline, nothing syncs until you're back online. A choice in the top-bar auto-save menu overrides this on that device.</p>
    </div>
  )
}
