import { useEffect, useState } from 'react'
import { Card } from './ui'
import { useAuth } from '../lib/auth'
import { clearGrants } from '../lib/grants'
import { approve, deleteRequests, deny, purgeOld, redeem, requestsOf, revoke, sendRequest, ttlDays } from '../lib/requests'
import { getState, grantedIds, refresh, useStore } from '../lib/store'

const when = (t: number) => new Date(t).toLocaleString()

/** Request → notify owner → owner approves with a one-time code → requester enters it. Everything syncs through Update / Refresh. */
export function AccessRequests() {
  const { me } = useAuth()
  const { data, members } = useStore()
  const [acc, setAcc] = useState('')
  const [why, setWhy] = useState('')
  const [codes, setCodes] = useState<Record<string, string>>({})
  const [entry, setEntry] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [now, setNow] = useState(Date.now())
  const [open, setOpen] = useState(false)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const uid = me?.uid ?? ''
  const admin = me?.role === 'admin'
  useEffect(() => { if (uid) purgeOld(getState().data, uid, admin) }, [uid, admin])
  const name = (id: string) => members.find(m => m.uid === id)?.name ?? '—'
  const reqs = requestsOf(data)
  const raw = getState().data.accounts.filter(a => !a.closedOn && !a.archivedOn)
  const unlocked = grantedIds()
  const visibleIds = new Set(data.accounts.filter(a => !a.balHidden).map(a => a.id))
  const asking = raw.filter(a => a.userId !== uid && !visibleIds.has(a.id) && !unlocked.includes(a.id))
  const incoming = reqs.filter(r => r.owner === uid && r.status === 'pending')
  const mine = reqs.filter(r => r.requester === uid).sort((a, b) => b.at - a.at)
  const ready = mine.filter(r => r.status === 'approved' && (r.exp ?? 0) >= now)
  const accName = (id: string) => raw.find(a => a.id === id)?.name ?? 'account'
  const run = async (fn: () => Promise<unknown>) => { setMsg(''); try { await fn() } catch (e) { setMsg((e as Error).message) } }
  const left = (exp?: number) => { const s = Math.max(0, Math.round(((exp ?? 0) - now) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
  return (
    <Card title={`🔐 Access requests${incoming.length ? ` · ${incoming.length} waiting for you` : ''}${ready.length ? ` · ✅ ${ready.length} code ready to enter` : ''}`} actions={<button className="ghost" onClick={() => setOpen(o => !o)}>{open || incoming.length || ready.length ? 'Hide' : 'Open'}</button>}>
      {!(open || incoming.length || ready.length) ? <p className="muted">Ask an owner to unlock a restricted account, or answer requests for yours.{unlocked.length > 0 && ` · ${unlocked.length} unlocked this session`}</p> : <>
        <p className="muted">Requests and codes are stored in the shared database: press <b>Update</b> after you send or answer one, and <b>Refresh</b> to see replies.</p>

        {incoming.length > 0 && <><h4>Waiting for your answer</h4>{incoming.map(r => (
          <div key={r.id} className="row between" style={{ flexWrap: 'wrap', gap: '.5rem', padding: '.4rem 0', borderTop: '1px solid var(--line)' }}>
            <div><b>{name(r.requester)}</b> wants <b>{accName(r.accountId)}</b><div className="muted">“{r.reason || 'no reason given'}” · {when(r.at)}</div></div>
            <div className="row">
              <button onClick={() => run(async () => { const c = await approve(r); setCodes(x => ({ ...x, [r.id]: c })) })}>Approve & get code</button>
              <button className="ghost bad" onClick={() => deny(r)}>Deny</button>
            </div>
          </div>))}</>}

        {reqs.filter(r => r.owner === uid && r.status === 'approved').map(r => (
          <p key={r.id}>Code for <b>{name(r.requester)}</b> → {accName(r.accountId)}: {codes[r.id] ? <b className="otp-code">{codes[r.id]}</b> : <span className="muted">(shown only when generated)</span>} · valid {left(r.exp)}. Press <b>Update</b>, then tell them the code.</p>))}

        <h4>Ask for access</h4>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <select value={acc} onChange={e => setAcc(e.target.value)}><option value="">Choose account…</option>{asking.map(a => <option key={a.id} value={a.id}>{a.name} — {name(a.userId)}</option>)}</select>
          <input placeholder="What for?" value={why} onChange={e => setWhy(e.target.value)} />
          <button disabled={!acc || !why.trim()} onClick={() => { const a = raw.find(x => x.id === acc)!; sendRequest(a.id, a.userId, uid, why.trim()); setAcc(''); setWhy(''); setMsg('Request saved — press Update to send it to the owner.') }}>Request</button>
        </div>

        {mine.length > 0 && <><h4>My requests</h4>{mine.map(r => (
          <div key={r.id} className="row between" style={{ flexWrap: 'wrap', gap: '.5rem', padding: '.4rem 0', borderTop: '1px solid var(--line)' }}>
            <div><b>{accName(r.accountId)}</b> · {name(r.owner)} <span className="muted">· {when(r.at)} · {r.status === 'approved' && (r.exp ?? 0) < now ? 'code expired' : r.status}</span></div>
            {r.status === 'approved' && (r.exp ?? 0) >= now && <div className="row">
              <input inputMode="numeric" placeholder="6-digit code" value={entry[r.id] ?? ''} onChange={e => setEntry(x => ({ ...x, [r.id]: e.target.value.replace(/\D/g, '').slice(0, 6) }))} />
              <button disabled={(entry[r.id] ?? '').length !== 6} onClick={() => run(async () => { await redeem(r, entry[r.id]); setMsg('Unlocked for this session — press Update to record it.') })}>Unlock</button>
              <span className="muted">{left(r.exp)}</span>
            </div>}
            {r.status === 'used' && unlocked.includes(r.accountId) && <span className="muted">🔓 unlocked this session</span>}
          </div>))}</>}
        {(() => { const hist = reqs.filter(r => r.status !== 'pending' && (admin || r.owner === uid || r.requester === uid)).sort((a, b) => b.at - a.at)
          return <><h4>History <span className="muted">(auto-deleted after {ttlDays(data)} days)</span></h4>
            {hist.length === 0 ? <p className="muted">No past requests.</p> : <>
              {hist.map(r => (
                <div key={r.id} className="row between" style={{ flexWrap: 'wrap', gap: '.5rem', padding: '.3rem 0', borderTop: '1px solid var(--line)' }}>
                  <span><b>{name(r.requester)}</b> → {accName(r.accountId)} ({name(r.owner)}) <span className="muted">· “{r.reason}” · {when(r.at)} · {r.status === 'approved' && (r.exp ?? 0) < now ? 'code expired' : r.status}</span></span>
                  <span className="row">
                    {(admin || r.owner === uid) && (r.status === 'used' || r.status === 'approved') && <button className="ghost bad" onClick={() => { if (confirm('Revoke this access? It locks again for them after their next Refresh.')) revoke(r) }}>Revoke</button>}
                    <button className="ghost" onClick={() => deleteRequests([r])}>Delete</button>
                  </span>
                </div>))}
              <button className="ghost bad" onClick={() => { if (confirm(`Delete ${hist.length} request(s) from history? Active unlocks you hold will lock again.`)) deleteRequests(hist) }}>🧹 Clear history</button></>}</> })()}
        {unlocked.length > 0 && <button className="ghost" onClick={() => { clearGrants(); refresh(true) }}>🔒 Lock everything again</button>}
        {msg && <p className="muted">{msg}</p>}
      </>}
    </Card>
  )
}
