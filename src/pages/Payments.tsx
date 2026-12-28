import { useMemo, useState } from 'react'
import { Card } from '../components/ui'
import { amountOn } from '../components/Recurring'
import { useStore } from '../lib/store'
import { Txn } from '../lib/types'
import { accLabel, daysUntil, dueAt, FREQS, inr, nameOf, nextDueOf, today } from '../lib/utils'

type St = 'paid' | 'overdue' | 'due' | 'upcoming'
interface Row { n: number; due: string; st: St; paidOn?: string; amount: number; note?: string }
interface Plan { ref: string; dir: 'in' | 'out'; accountId: string; fq: string; key: string; kind: 'EMI' | 'Recurring'; title: string; userId: string; freq: string; total?: number; rows: Row[]; active: boolean }

const label = (f?: string) => FREQS.find(x => x[0] === (f ?? 'monthly'))?.[1] ?? 'Monthly'
const tone: Record<St, string> = { paid: 'ok', overdue: 'bad', due: 'warn', upcoming: 'muted' }

export default function Payments() {
  const { data, members } = useStore()
  const [who, setWho] = useState(''), [view, setView] = useState<'all' | 'EMI' | 'Recurring'>('all'), [open, setOpen] = useState<string>('')
  const [dir, setDir] = useState<'' | 'in' | 'out'>(''), [stF, setStF] = useState<'' | St>(''), [bank, setBank] = useState(''), [acc, setAcc] = useState(''), [fq, setFq] = useState('')
  const [q, setQ] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [min, setMin] = useState(''), [max, setMax] = useState(''), [act, setAct] = useState<'' | 'active' | 'ended'>('')
  const [sort, setSort] = useState<'due' | 'amount' | 'name'>('due')
  const reset = () => { setWho(''); setView('all'); setDir(''); setStF(''); setBank(''); setAcc(''); setFq(''); setQ(''); setFrom(''); setTo(''); setMin(''); setMax(''); setAct(''); setSort('due') }

  const plans = useMemo(() => {
    const out: Plan[] = []
    const claimed = new Set<string>()
    const seen = new Set<string>()
    const emiTx = data.txns.filter(t => t.type === 'emi' && !seen.has(t.id) && !!seen.add(t.id))
    data.emis.forEach(e => emiTx.forEach(t => { if (t.id.startsWith(`emi-${e.id}-`)) claimed.add(t.id) }))
    data.emis.forEach(e => {
      const pays = emiTx.filter(t => t.id.startsWith(`emi-${e.id}-`) || (!claimed.has(t.id) && t.userId === e.userId && t.accountId === e.accountId && t.category === e.title && !!claimed.add(t.id)))
        .sort((a, b) => a.date.localeCompare(b.date))
      const rows: Row[] = []
      const shown = Math.min(e.tenure, Math.max(e.paid + 3, 0))
      for (let k = 1; k <= shown; k++) {
        const due = k === e.paid + 1 && e.nextDue ? e.nextDue : dueAt(e, k - 1)
        const t = k <= e.paid ? pays[k - 1] : undefined
        const st: St = k <= e.paid ? 'paid' : daysUntil(due) < 0 ? 'overdue' : daysUntil(due) <= 7 ? 'due' : 'upcoming'
        rows.push({ n: k, due, st, paidOn: k <= e.paid ? t?.date ?? due : undefined, amount: t?.amount ?? e.monthly, note: t?.note })
      }
      out.push({ ref: 'EMI-' + e.id.slice(0, 6), dir: 'out', accountId: e.accountId, fq: e.freq ?? 'monthly', key: 'e' + e.id, kind: 'EMI', title: e.title, userId: e.userId, freq: label(e.freq), total: e.tenure, rows, active: (e.status ?? 'active') === 'active' && e.paid < e.tenure })
    })
    data.recurring.forEach(r => {
      const byId = new Map<string, Txn>(data.txns.filter(t => t.id.startsWith(`rec-${r.id}-`)).map(t => [t.id, t]))
      const rows: Row[] = []
      for (let k = 0; k < r.posted; k++) {
        const due = dueAt({ ...r, billDate: r.startDate, dueDay: 1, tenure: 0, paid: 0 } as never, k)
        const t = byId.get(`rec-${r.id}-${k}`)
        rows.push({ n: k + 1, due, st: 'paid', paidOn: t?.date ?? due, amount: t?.amount ?? amountOn(r, due), note: t ? undefined : 'removed from passbook' })
      }
      const nd = dueAt({ ...r, billDate: r.startDate, dueDay: 1, tenure: 0, paid: 0 } as never, r.posted)
      if (r.active && (!r.endDate || nd <= r.endDate)) rows.push({ n: r.posted + 1, due: nd, st: daysUntil(nd) < 0 ? 'overdue' : daysUntil(nd) <= 7 ? 'due' : 'upcoming', amount: amountOn(r, nd) })
      out.push({ ref: 'REC-' + r.id.slice(0, 6), dir: r.direction, accountId: r.accountId, fq: r.freq, key: 'r' + r.id, kind: 'Recurring', title: `${r.title} (${r.direction === 'in' ? 'in' : 'out'})`, userId: r.userId, freq: label(r.freq), rows, active: r.active })
    })
    return out
  }, [data])

  const accOf = (id: string) => data.accounts.find(x => x.id === id)
  const rowOk = (r: Row) => (!stF || r.st === stF) && (!from || r.due >= from) && (!to || r.due <= to) && (!min || r.amount >= Number(min)) && (!max || r.amount <= Number(max))
  const list = plans.filter(p => (!who || p.userId === who) && (view === 'all' || p.kind === view) && (!dir || p.dir === dir)
    && (!bank || accOf(p.accountId)?.bankId === bank) && (!acc || p.accountId === acc) && (!fq || p.fq === fq)
    && (!act || (act === 'active') === p.active) && (!q || (p.title + ' ' + p.ref).toLowerCase().includes(q.toLowerCase())))
  const rowsOf = (p: Plan) => p.rows.filter(rowOk)
  const paidRows = list.flatMap(p => rowsOf(p).filter(r => r.st === 'paid').map(r => ({ p, r }))).sort((a, b) => (b.r.paidOn ?? '').localeCompare(a.r.paidOn ?? ''))
  const overdue = list.flatMap(p => rowsOf(p).filter(r => r.st === 'overdue').map(r => ({ p, r })))
  const upcoming = list.filter(p => p.active).map(p => ({ p, r: rowsOf(p).find(r => r.st !== 'paid') })).filter(x => x.r)
    .sort((a, b) => sort === 'amount' ? b.r!.amount - a.r!.amount : sort === 'name' ? a.p.title.localeCompare(b.p.title) : a.r!.due.localeCompare(b.r!.due))
  const sum = (x: { p: Plan; r?: Row }[]) => inr(x.reduce((t, y) => t + (y.r?.amount ?? 0), 0))
  const tint = (p: Plan, r: Row) => r.st === 'paid' ? '' : p.dir === 'in' ? 'u-in' : r.st === 'overdue' ? 'u-over' : daysUntil(r.due) <= 3 ? 'u-3' : daysUntil(r.due) <= 7 ? 'u-7' : daysUntil(r.due) <= 30 ? 'u-30' : 'u-far'
  const banks = data.banks.filter(b => data.accounts.some(x => x.bankId === b.id))

  return (
    <>
      <Card title="Payment tracker">
        <div className="filters">
          <select value={who} onChange={e => setWho(e.target.value)}><option value="">Everyone</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
          <select value={dir} onChange={e => setDir(e.target.value as never)}><option value="">Incoming + outgoing</option><option value="in">Incoming only</option><option value="out">Outgoing only</option></select>
          <select value={view} onChange={e => setView(e.target.value as never)}><option value="all">EMIs + recurring</option><option value="EMI">EMIs only</option><option value="Recurring">Recurring only</option></select>
          <select value={stF} onChange={e => setStF(e.target.value as never)}><option value="">Any status</option><option value="overdue">Overdue</option><option value="due">Due within 7 days</option><option value="upcoming">Upcoming</option><option value="paid">Paid</option></select>
          <select value={bank} onChange={e => { setBank(e.target.value); setAcc('') }}><option value="">All banks</option>{banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          <select value={acc} onChange={e => setAcc(e.target.value)}><option value="">All accounts</option>{data.accounts.filter(x => !bank || x.bankId === bank).map(x => <option key={x.id} value={x.id}>{accLabel(x, data.banks)}</option>)}</select>
          <select value={fq} onChange={e => setFq(e.target.value)}><option value="">Any frequency</option>{FREQS.map(f => <option key={f[0]} value={f[0]}>{f[1]}</option>)}</select>
          <select value={act} onChange={e => setAct(e.target.value as never)}><option value="">Active + ended</option><option value="active">Active only</option><option value="ended">Ended / paused</option></select>
          <input placeholder="Search plan…" value={q} onChange={e => setQ(e.target.value)} />
          <label>From<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
          <input type="number" placeholder="Min ₹" value={min} onChange={e => setMin(e.target.value)} />
          <input type="number" placeholder="Max ₹" value={max} onChange={e => setMax(e.target.value)} />
          <select value={sort} onChange={e => setSort(e.target.value as never)}><option value="due">Sort: due date</option><option value="amount">Sort: amount</option><option value="name">Sort: name</option></select>
          <button className="ghost" onClick={reset}>Reset filters</button>
        </div>
        <div className="legend"><span className="u-over">Overdue</span><span className="u-3">≤ 3 days</span><span className="u-7">≤ 7 days</span><span className="u-30">≤ 30 days</span><span className="u-far">Later</span><span className="u-in">Incoming</span></div>
        <div className="stats">
          <div className="stat"><span className="muted">Plans</span><b>{list.length}</b></div>
          <div className="stat"><span className="muted">Payments made</span><b>{paidRows.length}</b></div>
          <div className="stat"><span className="muted">Total paid</span><b>{inr(paidRows.reduce((s, x) => s + x.r.amount, 0))}</b></div>
          <div className="stat"><span className="muted">Overdue</span><b className={overdue.length ? 'bad' : ''}>{overdue.length} · {sum(overdue)}</b></div>
          <div className="stat"><span className="muted">Outgoing next</span><b>{sum(upcoming.filter(x => x.p.dir === 'out'))}</b></div>
          <div className="stat"><span className="muted">Incoming next</span><b className="ok">{sum(upcoming.filter(x => x.p.dir === 'in'))}</b></div>
        </div>
      </Card>

      <Card title={`Next payments (${upcoming.length})`}>
        {upcoming.length === 0 ? <p className="muted">Nothing scheduled.</p> : (
          <div className="scroll"><table><thead><tr><th>Due</th><th>In</th><th>Plan</th><th>Dir</th><th>Person</th><th className="num">Amount</th></tr></thead>
            <tbody>{upcoming.map(({ p, r }) => (
              <tr key={p.key} className={tint(p, r!)}><td>{r!.due}</td><td>{daysUntil(r!.due)}d</td><td>{p.title}</td><td>{p.dir === 'in' ? '⬇ in' : '⬆ out'}</td><td>{nameOf.user(members, p.userId)}</td><td className="num">{inr(r!.amount)}</td></tr>))}</tbody></table></div>)}
      </Card>

      <Card title="Plan history">
        {list.length === 0 && <p className="muted">No EMIs or recurring plans yet.</p>}
        {list.map(p => {
          const rs = rowsOf(p), paid = rs.filter(r => r.st === 'paid'), isOpen = open === p.key
          return (
            <div key={p.key} className="plan">
              <button className="ghost plan-head" onClick={() => setOpen(isOpen ? '' : p.key)}>
                <span>{isOpen ? '▾' : '▸'} <b>{p.title}</b> <code className="muted">{p.ref}</code> <span className="chip">{p.kind}</span> <span className={p.dir === 'in' ? 'ok' : ''}>{p.dir === 'in' ? '⬇ in' : '⬆ out'}</span> <span className="muted">{p.freq} · {nameOf.user(members, p.userId)}</span></span>
                <span className="muted">{paid.length}{p.total ? `/${p.total}` : ''} paid · {inr(paid.reduce((s, r) => s + r.amount, 0))}{p.active ? '' : ' · ended'}</span>
              </button>
              {p.total ? <div className="bar"><i style={{ width: `${Math.round(paid.length / Math.max(1, p.total) * 100)}%` }} /></div> : null}
              {isOpen && (
                <div className="scroll"><table><thead><tr><th>#</th><th>Due</th><th>Status</th><th>Paid on</th><th className="num">Amount</th><th>Note</th></tr></thead>
                  <tbody>{[...rs].reverse().map(r => (
                    <tr key={r.n} className={tint(p, r)}><td>{r.n}</td><td>{r.due}</td><td className={tone[r.st]}>{r.st}</td><td>{r.paidOn ?? '–'}</td><td className="num">{inr(r.amount)}</td><td className="muted">{r.note ?? ''}</td></tr>))}</tbody></table></div>)}
            </div>)
        })}
      </Card>

      <Card title={`All payments made (${paidRows.length})`}>
        {paidRows.length === 0 ? <p className="muted">No payments yet.</p> : (
          <div className="scroll"><table><thead><tr><th>Paid on</th><th>Ref</th><th>Plan</th><th>#</th><th>Person</th><th className="num">Amount</th></tr></thead>
            <tbody>{paidRows.slice(0, 200).map(({ p, r }) => (
              <tr key={p.key + r.n}><td>{r.paidOn}</td><td><code>{p.ref}</code></td><td>{p.title}</td><td>{r.n}</td><td>{nameOf.user(members, p.userId)}</td><td className="num">{inr(r.amount)}</td></tr>))}</tbody></table></div>)}
      </Card>
    </>
  )
}
