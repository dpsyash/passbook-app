import { Fragment, useState } from 'react'
import { Card, Stat, DateInput } from '../components/ui'
import { downloadCsv } from '../lib/utils'
import { activityTtl, clearActivity, getState, removeActivity, setActivityTtl, useStore } from '../lib/store'

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const tone = { added: 'good', changed: 'warn', removed: 'bad' } as const

/** Family audit trail: who signed in and who saved which changes, newest first. */
export default function History() {
  const { data, members, role } = useStore()
  const [upTo, setUpTo] = useState(new Date().toISOString().slice(0, 10))
  const ttl = activityTtl(data)
  const [panel, setPanel] = useState<'' | 'delete' | 'ttl'>('')
  const [kind, setKind] = useState<'' | 'login' | 'update'>('')
  const [who, setWho] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState('')
  const [limit, setLimit] = useState(50)
  const [sel, setSel] = useState<string[]>([])

  const all = [...data.activity].sort((a, b) => b.at.localeCompare(a.at))
  const shown = all.filter(a => (!kind || a.kind === kind) && (!who || a.uid === who) && (!from || a.at.slice(0, 10) >= from) && (!to || a.at.slice(0, 10) <= to) &&
    (!q || (a.summary + a.name + (a.device ?? '') + (a.details ?? []).map(d => d.label).join(' ')).toLowerCase().includes(q.toLowerCase())))
  const isAdmin = role === 'admin'
  const visibleIds = shown.slice(0, limit).map(a => a.id)
  const allPicked = visibleIds.length > 0 && visibleIds.every(id => sel.includes(id))
  const togglePage = () => setSel(allPicked ? sel.filter(id => !visibleIds.includes(id)) : [...new Set([...sel, ...visibleIds])])
  const delSel = () => { if (confirm(`Delete ${sel.length} selected entr${sel.length > 1 ? 'ies' : 'y'}? Saved with the next Update.`)) { removeActivity(sel); setSel([]) } }
  const delShown = () => { const f = !!(kind || who || from || to || q); if (confirm(f ? `Delete all ${shown.length} entries matching the current filters?` : `Clear ALL ${shown.length} history entries?`)) { removeActivity(shown.map(a => a.id)); setSel([]) } }
  const nameOf = (uid: string, fallback: string) => members.find(m => m.uid === uid)?.name ?? (fallback || 'Unknown')
  const last = (uid: string, k: 'login' | 'update') => all.find(a => a.uid === uid && a.kind === k)?.at

  return (
    <>
      <div className="stats">
        <Stat label="Sign-ins" value={String(all.filter(a => a.kind === 'login').length)} active={kind === 'login'} onClick={() => setKind(kind === 'login' ? '' : 'login')} />
        <Stat label="Data updates" value={String(all.filter(a => a.kind === 'update').length)} active={kind === 'update'} onClick={() => setKind(kind === 'update' ? '' : 'update')} />
      </div>
      <Card title="Last activity by person">
        <div className="scroll"><table>
          <thead><tr><th>Person</th><th>Last sign-in</th><th>Last update</th></tr></thead>
          <tbody>{members.filter(m => !m.managed).map(m => (
            <tr key={m.uid} className="clickable" onClick={() => setWho(who === m.uid ? '' : m.uid)}>
              <td><b>{m.name}</b></td><td>{last(m.uid, 'login') ? when(last(m.uid, 'login')!) : '—'}</td><td>{last(m.uid, 'update') ? when(last(m.uid, 'update')!) : '—'}</td>
            </tr>))}</tbody>
        </table></div>
      </Card>
      <Card title="Backup">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="ghost" onClick={() => {
            const d = getState().data
            const a = document.createElement('a')
            a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }))
            a.download = `passbook-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(a.href)
          }}>⬇ Download full backup (JSON)</button>
          <button className="ghost" onClick={() => { const t = getState().data.txns; downloadCsv('transactions.csv', [['date', 'account', 'direction', 'amount', 'type', 'category', 'note'], ...t.map(x => [x.date, x.accountId, x.direction, x.amount, x.type, x.category ?? '', x.note ?? ''])]) }}>⬇ Transactions (CSV)</button>
        </div>
        <p className="muted">Everything on this device, including changes not yet saved with Update. Keep it somewhere safe: it contains your financial data.</p>
      </Card>
      {role === 'admin' && <div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className={panel === 'delete' ? '' : 'ghost'} onClick={() => setPanel(panel === 'delete' ? '' : 'delete')}>🗑 Delete history</button>
          <button className={panel === 'ttl' ? '' : 'ghost'} onClick={() => setPanel(panel === 'ttl' ? '' : 'ttl')}>⏱ Auto-delete (TTL){ttl ? ` · ${ttl}d` : ''}</button>
        </div>
        {panel === 'delete' && <Card title="Delete history till a date">
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
            <label>Delete everything up to<DateInput  value={upTo} onChange={e => setUpTo(e.target.value)} /></label>
            <button className="ghost bad" onClick={() => {
              const n = all.filter(a => a.at.slice(0, 10) <= upTo).length
              if (!n) { alert('Nothing to delete up to that date.'); return }
              if (confirm(`Delete ${n} history entr${n > 1 ? 'ies' : 'y'} up to ${upTo}? This cannot be undone after Update.`)) clearActivity(upTo)
            }}>Delete</button>
          </div>
        </Card>}
        {panel === 'ttl' && <Card title="Auto-delete (TTL)">
          <label>Keep history for (days, 0 = forever)<input type="number" min={0} style={{ width: 110 }} value={ttl} onChange={e => setActivityTtl(Math.max(0, Math.floor(Number(e.target.value) || 0)))} /></label>
          <p className="muted">{ttl ? `Entries older than ${ttl} days are removed automatically.` : 'History is kept forever.'} Saved with the next Update.</p>
        </Card>}
      </div>}
      <Card title={`History (${shown.length})`}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <select value={kind} onChange={e => setKind(e.target.value as '' | 'login' | 'update')}><option value="">All events</option><option value="login">Sign-ins</option><option value="update">Data updates</option></select>
          <select value={who} onChange={e => setWho(e.target.value)}><option value="">Everyone</option>{members.filter(m => !m.managed).map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
          <DateInput  value={from} onChange={e => setFrom(e.target.value)} title="From" />
          <DateInput  value={to} onChange={e => setTo(e.target.value)} title="To" />
          <input placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
          {(kind || who || from || to || q) && <button className="ghost" onClick={() => { setKind(''); setWho(''); setFrom(''); setTo(''); setQ('') }}>Reset</button>}
        </div>
        {isAdmin && <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          <button className="ghost bad" disabled={!sel.length} onClick={delSel}>🗑 Delete selected ({sel.length})</button>
          <button className="ghost bad" disabled={!shown.length} onClick={delShown}>{kind || who || from || to || q ? `🗑 Delete all ${shown.length} shown` : '🗑 Clear all history'}</button>
          {sel.length > 0 && <button className="ghost" onClick={() => setSel([])}>Unselect</button>}
        </div>}
        <div className="scroll"><table className="hist">
          <thead><tr>{isAdmin && <th style={{ width: 32 }}><input type="checkbox" checked={allPicked} onChange={togglePage} title="Select all on this page" /></th>}<th>When</th><th>Who</th><th>Event</th><th>Details</th><th>Device</th></tr></thead>
          <tbody>
            {shown.slice(0, limit).map(a => (
              <Fragment key={a.id}>
                <tr className={a.details?.length ? 'clickable' : ''} onClick={() => a.details?.length && setOpen(open === a.id ? '' : a.id)}>
                  {isAdmin && <td onClick={e => e.stopPropagation()}><input type="checkbox" checked={sel.includes(a.id)} onChange={() => setSel(sel.includes(a.id) ? sel.filter(x => x !== a.id) : [...sel, a.id])} /></td>}
                  <td className="h-when">{when(a.at)}</td><td className="h-who"><b>{nameOf(a.uid, a.name)}</b></td>
                  <td><span className={`chip ${a.kind === 'login' ? '' : 'good'}`}>{a.kind === 'login' ? '🔑 Sign-in' : '💾 Update'}</span></td>
                  <td className="h-sum">{a.summary}{a.details?.length ? <span className="muted"> · {open === a.id ? 'hide' : 'view'} ▾</span> : null}</td>
                  <td className="muted h-dev">{a.device ?? '—'}</td>
                </tr>
                {open === a.id && a.details && (
                  <tr><td colSpan={6}><div className="scroll"><table>
                    <thead><tr><th>Change</th><th>Area</th><th>Item</th></tr></thead>
                    <tbody>{a.details.map((d, i) => <tr key={i}><td className={tone[d.kind]}>{d.kind}</td><td>{d.coll}</td><td>{d.label}</td></tr>)}</tbody>
                  </table></div></td></tr>)}
              </Fragment>))}
            {!shown.length && <tr><td colSpan={6} className="muted">No history yet. Sign-ins and updates are recorded and saved with your next Update.</td></tr>}
          </tbody>
        </table></div>
        {shown.length > limit && <button className="ghost" onClick={() => setLimit(limit + 50)}>Show more</button>}
      </Card>
    </>
  )
}
