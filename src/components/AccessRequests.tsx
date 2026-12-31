import { useEffect, useState } from 'react'
import { Card } from './ui'
import { useAuth } from '../lib/auth'
import { clearGrants } from '../lib/grants'
import { AccessReq, approve, deleteRequests, deny, purgeOld, redeem, requestsOf, revoke, savedCode, sendRequest, ttlDays } from '../lib/requests'
import { getState, grantedIds, refresh, useStore } from '../lib/store'

type Tab = 'inbox' | 'mine' | 'new' | 'history'
const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const STATUS: Record<string, string> = { pending: '⏳ Waiting', approved: '✅ Approved', denied: '⛔ Denied', used: '🔓 Unlocked', revoked: '🚫 Revoked' }

const Row = ({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) =>
    <div className="row between" style={{ flexWrap: 'wrap', gap: '.5rem', padding: '.55rem .7rem', margin: '.35rem 0', border: '1px solid var(--line)', borderRadius: 10, background: 'var(--surface2)' }}><div>{children}</div><div className="row">{actions}</div></div>
const Empty = ({ t }: { t: string }) => <p className="muted" style={{ textAlign: 'center', padding: '.8rem 0' }}>{t}</p>

/** Only this small piece re-renders every second. */
const Countdown = ({ exp }: { exp?: number }) => {
  const [n, setN] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setN(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.max(0, Math.round(((exp ?? 0) - n) / 1000))
  return <>{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</>
}
const CopyBtn = ({ text }: { text: string }) => { const [ok, setOk] = useState(false); return <button className="ghost" onClick={() => { navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500) }}>{ok ? '✓ Copied' : '⧉ Copy'}</button> }

/** Request → owner notified → owner approves with a one-time code → requester enters it. Syncs through Update / Refresh. */
export function AccessRequests() {
  const { me } = useAuth()
  const { data, members } = useStore()
  const uid = me?.uid ?? ''
  const admin = me?.role === 'admin'
  const [tab, setTab] = useState<Tab | null>(null)
  const [acc, setAcc] = useState('')
  const [why, setWhy] = useState('')
  const [codes, setCodes] = useState<Record<string, string>>({})
  const [entry, setEntry] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  useEffect(() => { if (uid) purgeOld(getState().data, uid, admin) }, [uid, admin])

  const name = (id: string) => members.find(m => m.uid === id)?.name ?? '—'
  const raw = getState().data.accounts.filter(a => !a.closedOn && !a.archivedOn)
  const accName = (id: string) => raw.find(a => a.id === id)?.name ?? 'account'
  const reqs = requestsOf(data)
  const unlocked = grantedIds()
  const visibleIds = new Set(data.accounts.filter(a => !a.balHidden).map(a => a.id))
  const asking = raw.filter(a => a.userId !== uid && !visibleIds.has(a.id) && !unlocked.includes(a.id))
  const inbox = reqs.filter(r => r.owner === uid && (r.status === 'pending' || r.status === 'approved')).sort((a, b) => b.at - a.at)
  const mine = reqs.filter(r => r.requester === uid && r.status !== 'denied' && r.status !== 'revoked' && !(r.status === 'used' && !unlocked.includes(r.accountId))).sort((a, b) => b.at - a.at)
  const ready = mine.filter(r => r.status === 'approved' && (r.exp ?? 0) >= now)
  const hist = reqs.filter(r => r.status !== 'pending' && (admin || r.owner === uid || r.requester === uid)).sort((a, b) => b.at - a.at)
  const waiting = inbox.filter(r => r.status === 'pending').length
  const run = async (fn: () => Promise<unknown>) => { setMsg(''); try { await fn() } catch (e) { setMsg((e as Error).message) } }
  const cur: Tab | null = tab ?? (waiting ? 'inbox' : ready.length ? 'mine' : null)
  const urgent = waiting + ready.length

  const Tabs = <div className="row" style={{ gap: '.4rem', flexWrap: 'wrap', marginBottom: '.6rem' }}>
    {([['inbox', `📥 For me${waiting ? ` (${waiting})` : ''}`], ['mine', `📤 My requests${ready.length ? ` (${ready.length} ready)` : ''}`], ['new', '＋ New request'], ['history', '🕘 History']] as [Tab, string][]).map(([k, l]) =>
      <button key={k} className={cur === k ? 'on' : 'ghost'} onClick={() => setTab(k)}>{l}</button>)}
  </div>
  const code = (r: AccessReq) => codes[r.id] ?? savedCode(r)

  return (
    <Card title={`🔐 Access requests${urgent ? ` · ${urgent} need attention` : ''}`} actions={<button className="ghost" onClick={() => setTab(cur ? ('' as Tab) : 'inbox')}>{cur ? 'Hide' : 'Open'}</button>}>
      {!cur ? <p className="muted">Ask the owner to unlock a restricted account, or answer requests for yours.{unlocked.length > 0 && ` · ${unlocked.length} unlocked this session`}</p> : <>
        {Tabs}

        {cur === 'inbox' && (inbox.length === 0 ? <Empty t="No requests for your accounts." /> : inbox.map(r => (
          <Row key={r.id} actions={r.status === 'pending' ? <>
            <button onClick={() => run(async () => { const c = await approve(r); setCodes(x => ({ ...x, [r.id]: c })) })}>Approve</button>
            <button className="ghost bad" onClick={() => deny(r)}>Deny</button></> : <><button className="ghost" onClick={() => run(async () => { const c = await approve(r); setCodes(x => ({ ...x, [r.id]: c })) })}>↻ New code</button><button className="ghost bad" onClick={() => revoke(r)}>Cancel</button></>}>
            <b>{name(r.requester)}</b> → {accName(r.accountId)}
            <div className="muted">“{r.reason || 'no reason'}” · {when(r.at)}</div>
            {r.status === 'approved' && <div>{code(r)
              ? <>Code <b className="otp-code">{code(r)}</b> <CopyBtn text={code(r)!} /> <span className="muted">· {(r.exp ?? 0) >= now ? <>valid <Countdown exp={r.exp} /></> : 'expired — use ↻ New code'} · press Update, then tell {name(r.requester)}</span></>
              : <span className="muted">Code not on this device — use ↻ New code</span>}</div>}
          </Row>)))}

        {cur === 'mine' && (mine.length === 0 ? <Empty t="You have no open requests." /> : mine.map(r => (
          <Row key={r.id} actions={r.status === 'approved' && (r.exp ?? 0) >= now ? <>
            <input style={{ width: 120 }} inputMode="numeric" placeholder="6-digit code" value={entry[r.id] ?? ''} onChange={e => setEntry(x => ({ ...x, [r.id]: e.target.value.replace(/\D/g, '').slice(0, 6) }))} />
            <button disabled={(entry[r.id] ?? '').length !== 6} onClick={() => run(async () => { await redeem(r, entry[r.id]); setMsg('Unlocked for this session — press Update to record it.') })}>Unlock</button></> : undefined}>
            <b>{accName(r.accountId)}</b> · {name(r.owner)}
            <div className="muted">{STATUS[r.status === 'approved' && (r.exp ?? 0) < now ? 'pending' : r.status]}{r.status === 'approved' && (r.exp ?? 0) >= now ? <> · code expires in <Countdown exp={r.exp} /></> : r.status === 'approved' ? ' · code expired, ask again' : ''} · {when(r.at)}</div>
          </Row>)))}

        {cur === 'new' && <div style={{ maxWidth: 520 }}>
          {asking.length === 0 ? <Empty t="Nothing restricted — you can already see every account." /> : <>
            <label>Account<select value={acc} onChange={e => setAcc(e.target.value)}><option value="">Choose…</option>{asking.map(a => <option key={a.id} value={a.id}>{a.name}{a.accountNo ? ` · ${a.accountNo}` : a.last4 ? ` · ••${a.last4}` : ''} — {data.banks.find(b => b.id === a.bankId)?.name ?? 'Bank'} · {a.type} — {name(a.userId)}</option>)}</select></label>
            <label>What for?<input placeholder="e.g. need balance for the loan form" value={why} onChange={e => setWhy(e.target.value)} /></label>
            <button disabled={!acc || !why.trim()} onClick={() => { const a = raw.find(x => x.id === acc)!; sendRequest(a.id, a.userId, uid, why.trim()); setAcc(''); setWhy(''); setTab('mine'); setMsg('Saved — press Update to send it to the owner.') }}>Send request</button></>}
        </div>}

        {cur === 'history' && (hist.length === 0 ? <Empty t="No past requests." /> : <>
          {hist.map(r => (
            <Row key={r.id} actions={<>
              {(admin || r.owner === uid) && (r.status === 'used' || r.status === 'approved') && <button className="ghost bad" onClick={() => { if (confirm('Revoke this access? It locks again for them after their next Refresh.')) revoke(r) }}>Revoke</button>}
              <button className="ghost" onClick={() => deleteRequests([r])}>Delete</button></>}>
              <b>{name(r.requester)}</b> → {accName(r.accountId)} <span className="muted">({name(r.owner)})</span>
              <div className="muted">{STATUS[r.status]} · “{r.reason}” · {when(r.at)}</div>
            </Row>))}
          <div className="row between"><span className="muted">Auto-deleted after {ttlDays(data)} days</span>
            <button className="ghost bad" onClick={() => { if (confirm(`Delete ${hist.length} request(s) from history?`)) deleteRequests(hist) }}>🧹 Clear history</button></div></>)}

        {unlocked.length > 0 && <p><button className="ghost" onClick={() => { clearGrants(); refresh(true) }}>🔒 Lock {unlocked.length} unlocked account(s) again</button></p>}
        {msg && <p className="muted">{msg}</p>}
        <p className="muted" style={{ fontSize: '.8rem' }}>Stored in the shared database: press <b>Update</b> after sending or answering, <b>Refresh</b> to see replies.</p>
      </>}
    </Card>
  )
}
