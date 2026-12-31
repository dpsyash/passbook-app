import { useCallback, useEffect, useState } from 'react'
import { Card } from './ui'
import { renameSession, fetchSessions, sessionId, terminateSession, Sess } from '../lib/sessions'
import { useAuth } from '../lib/auth'

const icon = (s: Sess) => {
  const t = `${s.device} ${s.info?.['Device type'] ?? ''} ${s.info?.['Browser agent'] ?? ''}`
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(t) && !/iPhone/.test(t)) return '📟'
  if (/iPhone|Mobile|Android/i.test(t)) return '📱'
  if (/Windows|Linux/.test(t)) return '🖥️'
  return '💻'
}
const ago = (t: number) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago` }

/** Active sign-ins of one person. The person or an admin can end any of them; that device signs out within seconds. */
export function SessionsCard({ uid, name, mine }: { uid: string; name: string; mine: boolean }) {
  const { logout } = useAuth()
  const [list, setList] = useState<Record<string, Sess> | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [more, setMore] = useState('')
  const [editing, setEditing] = useState('')
  const [draft, setDraft] = useState('')
  async function save(sid: string) { try { await renameSession(uid, sid, draft); setEditing(''); await load() } catch (e) { setErr((e as Error).message) } }
  const load = useCallback(() => fetchSessions(uid).then(setList).catch(e => setErr((e as Error).message)), [uid])
  useEffect(() => { load(); const t = setInterval(load, 10_000); return () => clearInterval(t) }, [load])
  const me = sessionId()
  const rows = Object.entries(list ?? {}).sort((a, b) => b[1].last - a[1].last)

  async function end(sid: string) {
    setBusy(sid); setErr('')
    try { await terminateSession(uid, sid); if (mine && sid === me) { await logout(); return } await load() } catch (e) { setErr((e as Error).message) } finally { setBusy('') }
  }
  async function endOthers() {
    setBusy('*'); setErr('')
    try { for (const [sid] of rows) if (sid !== me || !mine) await terminateSession(uid, sid); await load() } catch (e) { setErr((e as Error).message) } finally { setBusy('') }
  }

  return (
    <Card title={`📱 ${mine ? 'My' : name + "'s"} sessions`} actions={rows.length > (mine ? 1 : 0) ? <button className="ghost" disabled={!!busy} onClick={endOthers}>{mine ? 'Sign out other devices' : 'Sign out all devices'}</button> : undefined}>
      <p className="muted" style={{ marginTop: 0 }}>Devices signed in as {mine ? 'you' : name}. Ending a session signs that device out within a few seconds.</p>
      {list === null && !err && <p className="muted">Loading…</p>}
      {list && !rows.length && <p className="muted">No tracked sessions yet — they appear after the next sign-in.</p>}
      <div className="sess-list">
        {rows.map(([sid, s]) => {
          const here = mine && sid === me; const live = Date.now() - s.last < 2 * 60_000
          return <div key={sid} className="sess">
            <div className="sess-i">{icon(s)}</div>
            <div className="sess-b">
              <b>{s.n ? `#${s.n} ` : ''}{s.name || s.device}</b>{s.name && <span className="muted"> · {s.device}</span>}{here && <span className="chip"> this device</span>}{live && <span> 🟢 active now</span>}
              {editing === sid
                ? <div className="row"><input autoFocus maxLength={30} placeholder="e.g. Amma's phone" value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => e.key === 'Enter' && save(sid)} /><button onClick={() => save(sid)}>Save</button><button className="ghost" onClick={() => setEditing('')}>Cancel</button></div>
                : <button className="ghost" style={{ padding: '.15rem .5rem', fontSize: '.78rem' }} onClick={() => { setEditing(sid); setDraft(s.name ?? '') }}>✎ {s.name ? 'Rename' : 'Name this session'}</button>}
              <div className="muted">Signed in {new Date(s.at).toLocaleString()} · last active {ago(s.last)}</div>
              <div className="muted">{[s.tz, s.lang].filter(Boolean).join(' · ')}</div>
            </div>
            <button className="ghost" onClick={() => setMore(more === sid ? '' : sid)}>{more === sid ? 'Less' : 'Details'}</button>
            <button className="ghost out" disabled={!!busy} onClick={() => end(sid)}>{busy === sid ? '…' : here ? 'Sign out' : 'End session'}</button>
            {more === sid && <dl className="sess-more">
              <dt>Session ID</dt><dd>{sid}</dd>
              <dt>First signed in</dt><dd>{new Date(s.at).toLocaleString()}</dd>
              <dt>Last active</dt><dd>{new Date(s.last).toLocaleString()}</dd>
              <dt>Session length</dt><dd>{Math.round((s.last - s.at) / 60000)} min</dd>
              {Object.entries(s.info ?? {}).map(([k, v]) => <div key={k} className="sess-row"><dt>{k}</dt><dd>{v}</dd></div>)}
              {!s.info && <dd className="muted">More details appear once this device next opens the app.</dd>}
            </dl>}
          </div>
        })}
      </div>
      {err && <p className="err">{err}</p>}
    </Card>
  )
}
