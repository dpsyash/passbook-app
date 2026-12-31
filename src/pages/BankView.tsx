import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import CardsTab from '../components/CardsTab'
import { Card, Stat } from '../components/ui'
import { remove, upsert, useStore, isAdmin } from '../lib/store'
import { loansUnder, loanHasParent, balances, inr, monthsDiff, nameOf, today } from '../lib/utils'

const debt = (t: string) => t === 'loan' || t === 'credit_card'

export default function BankView() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const { data, members } = useStore()
  const [view, setView] = useState<'cards' | 'list' | 'person'>('person')
  const [pf, setPf] = useState('')
  const [closed, setClosed] = useState(false)
  const [type, setType] = useState('')
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'acc' | 'cards'>('acc')
  const [name, setName] = useState<string | null>(null)
  const b = data.banks.find(x => x.id === id)
  if (!b) return <Card title="Bank"><p className="muted">Bank not found.</p><Link to="/accounts">← Back</Link></Card>

  const bal = balances(data.accounts, data.txns)
  const all = data.accounts.filter(x => x.bankId === b.id)
  const ids = new Set(all.map(x => x.id))
  const depAcc = new Set(data.deposits.map(d => d.fdAccountId).filter(Boolean))
  const accs = all.filter(x => !depAcc.has(x.id) && x.type !== 'credit_card' && !loanHasParent(data, x) && (!pf || x.userId === pf) && (closed || !x.closedOn) && (!type || x.type === type) && (!q || (x.name + x.last4).toLowerCase().includes(q.toLowerCase())))
  const val = (x: (typeof all)[number]) => debt(x.type) ? -Math.abs(bal.get(x.id) ?? 0) : bal.get(x.id) ?? 0
  const net = (l: typeof all) => l.reduce((s, x) => s + val(x), 0)
  const deps = data.deposits.filter(d => (d.bankId === b.id || (d.accountId && ids.has(d.accountId))) && (d.status ?? 'active') === 'active' && !d.fdAccountId)
  const invs = data.investments.filter(i => i.accountId && ids.has(i.accountId) && (i.status ?? 'active') === 'active')
  const emis = data.emis.filter(e => (ids.has(e.accountId) || (e.loanAccountId && ids.has(e.loanAccountId))) && (e.status ?? 'active') === 'active' && e.paid < e.tenure)
  const depVal = deps.reduce((t, d) => t + (d.kind === 'RD' ? d.monthly * Math.min(d.tenure ?? 9999, Math.max(1, monthsDiff(d.startDate, today()) + 1)) : d.principal), 0)
  const invVal = invs.reduce((t, i) => t + i.current, 0)
  const open = (x: string) => nav('/accounts/' + x)
  const groups: [string, typeof all][] = view === 'person'
    ? [...new Set(accs.map(x => x.userId))].map(u => [nameOf.user(members, u), accs.filter(x => x.userId === u)] as [string, typeof all])
    : [...new Set(accs.map(x => x.type))].map(t => [t.replace('_', ' '), accs.filter(x => x.type === t)] as [string, typeof all])
  const Row = ({ x }: { x: (typeof all)[number] }) => {
    const tx = data.txns.filter(t => t.accountId === x.id)
    const last = tx.reduce<(typeof tx)[number] | undefined>((m, t) => (!m || t.date > m.date ? t : m), undefined)
    const ds = data.deposits.filter(d => d.accountId === x.id && (d.status ?? 'active') === 'active')
    const lns = loansUnder(data, x.id)
    return <div className={`pb-card ty-${x.type}${x.closedOn ? ' closed' : ''}`} onClick={() => open(x.id)}>
      <div className="row between"><span className="pb-type">{x.type.replace('_', ' ')}</span>{x.closedOn && <span className="chip bad">closed</span>}</div>
      <div className="pb-name">{x.name}</div>
      <div className="muted pb-sub">{x.last4 ? '•••• ' + x.last4 + ' · ' : ''}{nameOf.user(members, x.userId)}</div>
      <div className={`pb-bal ${debt(x.type) || val(x) < 0 ? 'bad' : ''}`}>{x.balHidden ? '🔒 hidden' : <>{debt(x.type) ? 'owes ' : ''}{inr(debt(x.type) ? Math.abs(val(x)) : val(x))}</>}</div>
      {lns.length > 0 && <div className="pb-loans" onClick={e => e.stopPropagation()}>{lns.map(l => <button key={l.id} className="chip bad" onClick={() => open(l.id)}>🏛 {l.name} · owes {l.balHidden ? '🔒' : inr(Math.abs(bal.get(l.id) ?? 0))}</button>)}</div>}
      {ds.length > 0 && <div className="pb-loans" onClick={e => e.stopPropagation()}>{ds.map(d => <button key={d.id} className="chip" onClick={() => nav(d.fdAccountId ? '/accounts/' + d.fdAccountId : '/deposits')}>🏦 {d.kind} · {inr(d.kind === 'RD' ? d.monthly : d.principal)}{d.kind === 'RD' ? '/mo' : ''} · {d.maturityDate}</button>)}</div>}
      <div className="muted pb-sub">{last ? `${tx.length} entries · last ${last.date}` : 'No entries'}</div>
    </div>
  }
  const rename = () => {
    const n = (name ?? '').trim()
    if (!n) return
    if (data.banks.some(z => z.id !== b.id && z.name.toLowerCase() === n.toLowerCase())) { alert('That bank already exists.'); return }
    upsert('banks', { ...b, name: n }); setName(null)
  }
  const activeAny = all.some(x => !x.closedOn) || deps.length > 0 || invs.length > 0

  return (
    <>
      <div className="acc-hero hero-bank">
        <div className="row between"><button className="link" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/accounts'))}>← Banks</button>
          <select value={id} onChange={e => nav('/banks/' + e.target.value)}>{data.banks.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div className="hero-kind">🏦 BANK</div>
        <h2>{b.name} {b.closed && <span className="chip bad">closed</span>}</h2>
        <div className="big">{inr(net(all.filter(x => !x.closedOn)) + depVal + invVal)}</div>
        <div className="muted">Total with deposits &amp; investments · {all.filter(x => !x.closedOn).length} active accounts · {members.filter(m => all.some(x => x.userId === m.uid)).map(m => m.name).join(', ') || 'no owners'}</div>
        {<div className="row" style={{ marginTop: '.6rem' }}>
          <button className="ghost" onClick={() => nav('/accounts?newbank=' + b.id)}>＋ Account</button>
          <button className="ghost" onClick={() => setName(b.name)}>Rename</button>
          {b.closed ? <button className="ghost" onClick={() => upsert('banks', { ...b, closed: false })}>Reopen</button>
            : <button className="ghost" disabled={activeAny} title={activeAny ? 'Close its active accounts, deposits and investments first' : ''} onClick={() => confirm(`Close ${b.name}?`) && upsert('banks', { ...b, closed: true })}>Close bank</button>}
          {!all.length && !deps.length && isAdmin() && <button className="ghost" onClick={() => confirm(`Delete ${b.name}?`) && (remove('banks', b.id), nav('/accounts'))}>Delete</button>}
        </div>}
      </div>
      {name !== null && <Card title="Rename bank"><div className="row"><input value={name} onChange={e => setName(e.target.value)} autoFocus /><button onClick={rename}>Save</button><button className="ghost" onClick={() => setName(null)}>Cancel</button></div></Card>}
      <div className="stats">
        <Stat label="Accounts net" value={inr(net(all.filter(x => !x.closedOn)))} tone={net(all) >= 0 ? 'good' : 'bad'} onClick={() => { setType(''); setView('list') }} />
        <Stat label={`Deposits (${deps.length})`} value={inr(depVal)} onClick={() => nav('/deposits')} />
        <Stat label={`Investments (${invs.length})`} value={inr(invVal)} onClick={() => nav('/investments')} />
        <Stat label={`EMIs (${emis.length})`} tone="bad" value={inr(emis.reduce((s, e) => s + e.monthly, 0)) + '/mo'} onClick={() => nav('/bills')} />
      </div>
      <div className="tabs">{([['acc', '💳 Accounts'], ['cards', '🪪 Cards']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : 'ghost'} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'cards' && <CardsTab bankId={b.id} />}
      {tab === 'acc' && <Card title={`Accounts (${accs.length})`} actions={<div className="seg">
        {([['person', '👤 By person'], ['cards', '▦ By type'], ['list', '☰ All']] as const).map(([k, l]) => <button key={k} className={view === k ? 'on' : 'ghost'} onClick={() => setView(k)}>{l}</button>)}</div>}>
        <div className="filters">
          <input placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
          <select value={pf} onChange={e => setPf(e.target.value)}><option value="">All people</option>{members.filter(m => all.some(x => x.userId === m.uid)).map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
          <select value={type} onChange={e => setType(e.target.value)}><option value="">All types</option>{['savings', 'current', 'loan', 'investment'].map(t => <option key={t}>{t}</option>)}</select>
          <label className="inline"><input type="checkbox" checked={closed} onChange={e => setClosed(e.target.checked)} />Show closed</label>
        </div>
        {view === 'list'
          ? <div className="pb-grid">{accs.map(x => <Row key={x.id} x={x} />)}</div>
          : groups.map(([g, l]) => <div key={g} className="pb-group"><div className="pb-head"><b style={{ textTransform: 'capitalize' }}>{g}</b> <span className="muted">{l.length}</span> <span className={`t-sum ${net(l) < 0 ? 'bad' : ''}`}>{inr(net(l))}</span></div>
            <div className="pb-grid">{l.map(x => <Row key={x.id} x={x} />)}</div></div>)}
        {!accs.length && <p className="muted">No accounts match.</p>}
      </Card>}
      {(deps.length > 0 || invs.length > 0 || emis.length > 0) && <Card title="Also at this bank"><ul>
        {deps.map(d => <li key={d.id}>{d.kind} <b>{d.name}</b> · {inr(d.kind === 'RD' ? d.monthly : d.principal)}{d.kind === 'RD' ? '/mo' : ''} @ {d.rate}% · matures {d.maturityDate}</li>)}
        {invs.map(i => <li key={i.id}>Investment <b>{i.name}</b> · {inr(i.current)}</li>)}
        {emis.map(e => <li key={e.id}>EMI <b>{e.title}</b> · {inr(e.monthly)}/mo · {e.tenure - e.paid} left</li>)}
      </ul></Card>}
    </>
  )
}
