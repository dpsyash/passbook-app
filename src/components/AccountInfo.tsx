import { useState } from 'react'
import { SplitBar, DateInput } from './ui'
import { backfillEmi, withRevision, loanOutstanding, newId, prepayLoan, editTxn, reverseTxn, upsert, useAccess, useStore } from '../lib/store'
import { Card } from './ui'
import type { Account, Emi, EmiRevision } from '../lib/types'
import { accLabel, addMonths, byTxnDate, daysUntil, dueAt, emiFor, inr, loanLedger, type LoanRow, monthInterest, monthsToClear, nextDueOf, today } from '../lib/utils'

/** Loan view: outstanding, this month's interest, interest paid, payoff date and a part-payment simulator. */
export function LoanPanel({ loan }: { loan: Account }) {
  const { data } = useStore()
  const can = useAccess()
  const emi = data.emis.find(e => e.loanAccountId === loan.id && (e.status ?? 'active') !== 'closed') ?? data.emis.find(e => e.loanAccountId === loan.id)
  const pays = data.accounts.filter(a => (a.type === 'savings' || a.type === 'current') && !a.closedOn && a.userId === loan.userId).sort((x, y) => Number(y.bankId === loan.bankId) - Number(x.bankId === loan.bankId) || (x.bankId < y.bankId ? -1 : 1))
  const [amt, setAmt] = useState(''), [from, setFrom] = useState(pays.find(p => p.bankId === loan.bankId)?.id ?? emi?.accountId ?? ''), [mode, setMode] = useState<'tenure' | 'emi'>('tenure')

  const out = loanOutstanding(loan.id)
  const rate = loan.rate ?? emi?.rate ?? 0
  const led = loanLedger(data, loan, rate)
  const principalPaid = led.reduce((x, r) => x + r.p, 0)
  const interestPaid = led.reduce((x, r) => x + r.i, 0)
  const sanctioned = emi?.principal || out + principalPaid
  const monthsLeft = emi ? monthsToClear(out, rate, emi.monthly) : 0
  const futureInterest = emi && isFinite(monthsLeft) ? Math.max(0, Math.round(emi.monthly * monthsLeft - out)) : 0
  const nextEmi = emi && emi.paid < emi.tenure ? nextDueOf(emi) : ''

  const [su, setSu] = useState({ emi: '', tenure: '60', first: loan.openedOn ? addMonths(loan.openedOn, 1) : '', payFrom: '' })
  const a = Number(amt) || 0
  const left = Math.max(0, out - a)
  const sim = (m: 'tenure' | 'emi') => {
    if (!emi || a <= 0 || a > out) return null
    const remaining = Math.max(1, emi.tenure - emi.paid)
    if (m === 'tenure') {
      const n = monthsToClear(left, rate, emi.monthly)
      return { n, emi: emi.monthly, interest: isFinite(n) ? Math.max(0, emi.monthly * n - left) : 0 }
    }
    const e = Math.round(emiFor(left, rate, remaining))
    return { n: remaining, emi: e, interest: Math.max(0, e * remaining - left) }
  }
  const base = emi ? { n: monthsLeft, interest: futureInterest } : null
  const sa = sim('tenure'), sb = sim('emi')
  const Opt = ({ m, s, label }: { m: 'tenure' | 'emi'; s: ReturnType<typeof sim>; label: string }) => s && base ? (
    <label className={`chip ${mode === m ? 'on' : ''}`} style={{ display: 'block', margin: '.3rem 0', padding: '.4rem .6rem' }}>
      <input type="radio" checked={mode === m} onChange={() => setMode(m)} /> <b>{label}</b>: EMI {inr(s.emi)} · {isFinite(s.n) ? `${s.n} months left (was ${isFinite(base.n) ? base.n : '—'})` : 'EMI too small'} · interest left <b className="c-int">{inr(Math.round(s.interest))}</b>
      <span className="good"> · saves {inr(Math.max(0, Math.round(base.interest - s.interest)))}</span>
    </label>) : null

  return (
    <>
      <h4>Loan summary</h4>
      <div className="stats">
        <div className="stat bad"><span>Owes now (outstanding principal)</span><b>{inr(out)}</b></div>
        <div className="stat int"><span>Interest this month ({rate}% p.a.)</span><b>{inr(monthInterest(out, rate))}</b></div>
        <div className="stat prin"><span>Principal repaid</span><b>{inr(principalPaid)}</b></div>
        <div className="stat int"><span>Interest paid so far</span><b>{inr(interestPaid)}</b></div>
      </div>
      {!emi && <p className="bad" style={{ margin: '.3rem 0' }}>⚠ Principal repaid and interest paid show ₹0 because no EMI schedule is attached yet. Fill the form below (check the first EMI date and tenure) and press <b>Create EMI schedule</b> — paid instalments will then reduce the amount owed.</p>}
      {principalPaid + interestPaid > 0 && <div style={{ margin: '.4rem 0' }}><b>Paid so far</b> <span className="muted">{inr(principalPaid + interestPaid)}</span><SplitBar principal={principalPaid} interest={interestPaid} /></div>}
      <p className="muted">
        Sanctioned {inr(sanctioned)} · {sanctioned ? Math.round((principalPaid / sanctioned) * 100) : 0}% repaid
        {emi && <> · EMI {inr(emi.monthly)} · {emi.paid}/{emi.tenure} paid{nextEmi && <> · next <b>{nextEmi}</b> ({daysUntil(nextEmi)}d)</>}
          · pays off ~{isFinite(monthsLeft) ? addMonths(nextEmi || today(), Math.max(0, monthsLeft - 1)) : '—'} · interest still to pay ≈ {inr(futureInterest)}
          · on schedule ends {dueAt(emi as Emi, emi.tenure - 1)}</>}
      </p>
      {!emi && can(loan.id) === 'edit' && (() => {
        const manualE = Number(su.emi) || 0, n0 = Math.max(1, Number(su.tenure) || 1)
        const n = manualE > 0 ? Math.max(1, Math.ceil(monthsToClear(out, rate, manualE))) : n0, e = manualE > 0 ? manualE : Math.round(emiFor(out, rate, n0))
        const probe = { id: 'x', startDate: su.first, billDate: su.first, freq: 'monthly', dueDay: Number(su.first.slice(8, 10)) || 5 } as Emi
        let past = 0
        if (su.first) while (past < n && dueAt(probe, past) <= today()) past++
        return (
        <div className="grid-form" style={{ margin: '.5rem 0' }}>
          <p className="muted" style={{ gridColumn: '1/-1', margin: 0 }}>No EMI schedule yet. Enter the loan as it started: amount {inr(out)} at {rate}%. Instalments whose date has passed are recorded as paid.</p>
          <label>Total tenure (months)<input type="number" min="1" value={su.tenure} onChange={e => setSu({ ...su, tenure: e.target.value })} /></label>
          <label>…or EMI amount ₹ (tenure is then calculated)<input type="number" min="1" placeholder="auto" value={su.emi} onChange={e => setSu({ ...su, emi: e.target.value })} /></label>
          <label>First EMI date<DateInput  value={su.first} onChange={e => setSu({ ...su, first: e.target.value })} /></label>
          <label>Paid from (savings)<select value={su.payFrom} onChange={e => setSu({ ...su, payFrom: e.target.value })}><option value="">— choose —</option>{pays.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <p className="muted" style={{ gridColumn: '1/-1', margin: 0 }}>EMI {inr(e)}/month · {n} months · {past} instalment(s) already past → marked paid, {n - past} remaining</p>
          <div className="row"><button disabled={!out || !su.first} onClick={() => {
            const x: Emi = { id: newId(), userId: loan.userId, accountId: su.payFrom, loanAccountId: loan.id, title: loan.name, principal: out, rate, tenure: n, monthly: e, dueDay: probe.dueDay, billDate: su.first, freq: 'monthly', startDate: su.first, paid: past, auto: !!su.payFrom }
            backfillEmi(x, loan, out, past)
            upsert('emis', withRevision(null, x, 'opening', su.first))
            if (su.payFrom && !(loan.linked ?? []).includes(su.payFrom)) upsert('accounts', { ...loan, linked: [...(loan.linked ?? []), su.payFrom] })
          }}>Create EMI schedule</button></div>
        </div>) })()}
      {emi && can(loan.id) === 'edit' && <ReviseEmi emi={emi} out={out} rate={rate} />}
      {can(loan.id) === 'edit' && out > 0 && <PastPayments loan={loan} out={out} pays={pays} />}
      {emi && <History emi={emi} />}
      {emi && <Schedule loan={loan} emi={emi} out={out} rate={rate} />}
      {can(loan.id) === 'edit' && out > 0 && (
        <details open={!!amt}>
          <summary><b>💸 Part-payment / prepayment — what happens?</b></summary>
          <div className="row" style={{ margin: '.5rem 0' }}>
            <input type="number" min="1" max={out} placeholder="Part-payment ₹" value={amt} onChange={e => setAmt(e.target.value)} style={{ width: 150 }} />
            <select value={from} onChange={e => setFrom(e.target.value)}><option value="">Pay from…</option>{pays.map(p => <option key={p.id} value={p.id}>{accLabel(p, data.banks)} ({inr(data.txns.reduce((s, t) => (t.accountId === p.id ? s + (t.direction === 'in' ? t.amount : -t.amount) : s), p.opening))})</option>)}</select>
          </div>
          {a > out && <p className="bad">More than the outstanding principal.</p>}
          {sa && sb && <>
            <p className="muted" style={{ margin: 0 }}>Outstanding after: {inr(left)}. Interest is saved because next month's interest is charged on the lower principal.</p>
            <Opt m="tenure" s={sa} label="Keep EMI, finish sooner" />
            <Opt m="emi" s={sb} label="Keep tenure, lower EMI" />
            <button disabled={!from} onClick={() => { if (prepayLoan(loan.id, from, a, today(), mode)) setAmt('') }}>Pay {inr(a)} now</button>
            {!from && <span className="muted"> choose the paying account</span>}
          </>}
        </details>)}
    </>
  )
}

/** Where money comes from / goes to, plus the last transactions with their counter-account. */
export function FlowPanel({ account, onOpen }: { account: Account; onOpen: (id: string) => void }) {
  const { data } = useStore()
  const acc = (id?: string) => data.accounts.find(a => a.id === id)
  const link = (a?: Account) => a ? <button className="link" onClick={() => onOpen(a.id)}>{a.name}</button> : <span>—</span>

  const pays = data.emis.filter(e => e.accountId === account.id && (e.status ?? 'active') === 'active')
  const loanOf = data.emis.filter(e => e.loanAccountId === account.id)
  const month = data.emis.filter(e => e.accountId === account.id && (e.status ?? 'active') === 'active' && e.paid < e.tenure).reduce((s, e) => s + e.monthly, 0)
  const bal = data.txns.reduce((s, t) => (t.accountId === account.id ? s + (t.direction === 'in' ? t.amount : -t.amount) : s), account.opening)

  const last = data.txns.filter(t => t.accountId === account.id).sort(byTxnDate).slice(0, 10)
  const other = (t: (typeof last)[number]) => t.transferId ? acc(data.txns.find(x => x.transferId === t.transferId && x.id !== t.id)?.accountId) : undefined

  return (
    <>
      <h4>Money flow</h4>
      <ul style={{ marginTop: 0 }}>
        {pays.map(e => { const l = acc(e.loanAccountId); const n = nextDueOf(e); return <li key={e.id}>⬆ Pays <b>{e.title}</b> EMI {inr(e.monthly)} → {l ? link(l) : 'external lender'} · next {n}</li> })}
        {loanOf.map(e => <li key={e.id}>⬇ Repaid by EMI {inr(e.monthly)} from {e.accountId ? link(acc(e.accountId)) : '—'} · next {nextDueOf(e)}</li>)}
        {(account.linked ?? []).map(i => acc(i)).filter(Boolean).map(a => <li key={a!.id}>↔ Linked: {link(a)} ({a!.type})</li>)}
        {!pays.length && !loanOf.length && !(account.linked ?? []).length && <li className="muted">No EMI or linked account flows through this account.</li>}
      </ul>
      {pays.length > 0 && <p className={bal - month < 0 ? 'bad' : 'muted'}>Monthly EMIs from here: {inr(month)} · balance {inr(bal)} → {bal - month < 0 ? `short by ${inr(month - bal)} for next month's EMIs` : `${inr(bal - month)} left after one month of EMIs`}</p>}
      <h4>Last transactions</h4>
      {last.length === 0 ? <p className="muted">No transactions yet.</p> : (
        <div className="scroll"><table data-nosort><thead><tr><th>Date</th><th>What</th><th>Other account</th><th className="num">Amount</th></tr></thead>
          <tbody>{last.map(t => (
            <tr key={t.id} style={t.reversedBy ? { opacity: .55, textDecoration: 'line-through' } : undefined}>
              <td>{t.date}</td><td>{t.category || t.type} <span className="muted">{t.note}</span></td><td>{link(other(t))}</td>
              <td className={`num ${t.direction === 'in' ? 'good' : 'bad'}`}>{t.direction === 'in' ? '+' : '−'}{inr(t.amount)}</td></tr>))}</tbody></table></div>)}
    </>
  )
}

/** Past instalments (actual) followed by the projected ones until the loan clears. */
function loanFuture(emi: Emi, out: number, rate: number): (LoanRow & { done: boolean })[] {
  const fut: (LoanRow & { done: boolean })[] = []
  let bal = out
  for (let k = emi.paid; bal > 0.5 && fut.length < 600; k++) {
    const i = Math.round(bal * rate / 1200 * 100) / 100, pr = Math.min(bal, Math.max(0, emi.monthly - i))
    if (pr <= 0) break
    bal -= pr
    fut.push({ id: `f${k}`, date: dueAt(emi, k), emi: pr + i, i, p: pr, bal: Math.max(0, bal), done: false, pre: false })
  }
  return fut
}

/** Year-by-year principal / interest bars (solid = paid, faded = projected) with the balance line. */
export function LoanOverview({ loan }: { loan: Account }) {
  const { data } = useStore()
  const [hov, setHov] = useState<number | null>(null)
  const emi = data.emis.find(e => e.loanAccountId === loan.id && (e.status ?? 'active') !== 'closed') ?? data.emis.find(e => e.loanAccountId === loan.id)
  const rate = loan.rate ?? emi?.rate ?? 0
  const out = loanOutstanding(loan.id)
  const past = loanLedger(data, loan, rate)
  const fut = emi && (emi.status ?? 'active') !== 'closed' ? loanFuture(emi, out, rate) : []
  const yrs = new Map<string, { p: number; i: number; pp: number; ip: number; bal: number }>()
  const put = (r: LoanRow, proj: boolean) => { const y = r.date.slice(0, 4); const c = yrs.get(y) ?? { p: 0, i: 0, pp: 0, ip: 0, bal: 0 }; if (proj) { c.pp += r.p; c.ip += r.i } else { c.p += r.p; c.i += r.i }; c.bal = r.bal; yrs.set(y, c) }
  past.forEach(r => put(r, false)); fut.forEach(r => put(r, true))
  const list = [...yrs.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))
  if (!list.length) return null
  const W = Math.max(520, list.length * 46 + 70), H = 250, L = 52, B = 28, T = 14
  const maxBar = Math.max(...list.map(([, c]) => c.p + c.i + c.pp + c.ip), 1), maxBal = Math.max(Math.abs(loan.opening), 1)
  const bw = (W - L - 10) / list.length, y = (v: number) => H - B - (v / maxBar) * (H - B - T), yb = (v: number) => H - B - (v / maxBal) * (H - B - T)
  const k = (v: number) => v >= 1e7 ? (v / 1e7).toFixed(1) + 'Cr' : v >= 1e5 ? (v / 1e5).toFixed(1) + 'L' : Math.round(v / 1000) + 'k'
  const line = list.map(([, c], n) => `${L + bw * n + bw / 2},${yb(c.bal)}`).join(' ')
  const totI = past.reduce((x, r) => x + r.i, 0), futI = fut.reduce((x, r) => x + r.i, 0)
  const end = fut.length ? fut[fut.length - 1].date : past.length ? past[past.length - 1].date : '—'
  const repaid = Math.abs(loan.opening) ? Math.round((1 - out / Math.abs(loan.opening)) * 100) : 0
  const thisYear = String(new Date().getFullYear())
  return <Card title="📈 Loan journey — year by year">
    <div className="stats">
      <div className="stat"><span>Repaid</span><b>{repaid}%</b></div>
      <div className="stat prin"><span>Outstanding</span><b>{inr(out)}</b></div>
      <div className="stat int"><span>Interest paid · to come</span><b>{inr(Math.round(totI))} · {inr(Math.round(futI))}</b></div>
      <div className="stat"><span>Projected debt-free</span><b>{end}</b></div>
    </div>
    <div className="loanbar"><i style={{ width: repaid + '%' }} /></div>
    <div className="scroll"><svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', minWidth: W > 700 ? 700 : undefined, height: 'auto' }} role="img" aria-label="Loan principal and interest per year">
      {[0, .25, .5, .75, 1].map(f => <g key={f}><line x1={L} x2={W - 6} y1={y(maxBar * f)} y2={y(maxBar * f)} stroke="currentColor" opacity=".12" /><text x={L - 6} y={y(maxBar * f) + 4} textAnchor="end" fontSize="10" fill="currentColor" opacity=".6">{k(maxBar * f)}</text></g>)}
      {list.map(([yr, c], n) => { const x = L + bw * n + bw * .15, w = bw * .7
        const segs = [{ v: c.p, f: '#2f9e6e', o: 1 }, { v: c.i, f: '#e0a030', o: 1 }, { v: c.pp, f: '#2f9e6e', o: .4 }, { v: c.ip, f: '#e0a030', o: .4 }]
        let acc = 0
        return <g key={yr}>
          {segs.map((sg, j) => { const h = y(acc) - y(acc + sg.v); const el = h > 0 ? <rect key={j} x={x} y={y(acc + sg.v)} width={w} height={h} fill={sg.f} opacity={sg.o} /> : null; acc += sg.v; return el })}
          {hov === n && <rect x={L + bw * n} y={T} width={bw} height={H - B - T} fill="currentColor" opacity=".08" />}
          <rect x={L + bw * n} y={T} width={bw} height={H - B} fill="transparent" style={{ cursor: 'pointer' }} onMouseEnter={() => setHov(n)} onMouseLeave={() => setHov(null)} onClick={() => setHov(hov === n ? null : n)} />
          <text x={L + bw * n + bw / 2} y={H - 10} textAnchor="middle" fontSize="10" fill="currentColor" opacity={yr === thisYear ? 1 : .65} fontWeight={yr === thisYear ? 700 : 400}>{yr.slice(2) === '' ? yr : "'" + yr.slice(2)}</text></g> })}
      <polyline points={line} fill="none" stroke="#3b82f6" strokeWidth="2" />
      {list.map(([yr, c], n) => <circle key={yr} cx={L + bw * n + bw / 2} cy={yb(c.bal)} r="3" fill="#3b82f6" />)}
    </svg></div>
    {(() => { const h = hov != null ? list[hov] : null
      if (!h) return <p className="muted" style={{ margin: '.2rem 0' }}>👆 Hover (or tap) a year to see its principal and interest.</p>
      const [yr, c] = h, P = c.p + c.pp, I = c.i + c.ip, T2 = P + I, pc = T2 ? Math.round(P / T2 * 100) : 0
      return <div className="lo-tip"><b>{yr}</b> <span className="muted">{c.pp + c.ip > 0 && c.p + c.i > 0 ? 'part paid · part projected' : c.pp + c.ip > 0 ? 'projected' : 'paid'}</span>
        <div className="lo-tip-g">
          <span><i style={{ background: '#2f9e6e' }} />Principal <b>{inr(Math.round(P))}</b> <em>{pc}%</em></span>
          <span><i style={{ background: '#e0a030' }} />Interest <b>{inr(Math.round(I))}</b> <em>{100 - pc}%</em></span>
          <span>Total paid <b>{inr(Math.round(T2))}</b></span>
          <span><i style={{ background: '#3b82f6' }} />Balance at year end <b>{inr(Math.round(c.bal))}</b></span></div></div> })()}
    <p className="muted" style={{ fontSize: '.8rem' }}><span style={{ color: '#2f9e6e' }}>■</span> Principal · <span style={{ color: '#e0a030' }}>■</span> Interest · faded = projected · <span style={{ color: '#3b82f6' }}>●</span> balance at year end</p>
  </Card>
}

function Schedule({ loan, emi, out, rate }: { loan: Account; emi: Emi; out: number; rate: number }) {
  const { data } = useStore()
  const past = loanLedger(data, loan, rate).map(r => ({ ...r, done: true }))
  const fut = loanFuture(emi, out, rate)
  const tot = (r: typeof past) => r.reduce((s, x) => s + x.i, 0)
  return (
    <details>
      <summary><b>📅 Schedule</b> — {past.filter(x => !x.pre).length} paid · {fut.length} to go · interest paid <b className="c-int">{inr(Math.round(tot(past)))}</b> · interest remaining <b className="c-int">{inr(Math.round(tot(fut)))}</b></summary>
      <div className="table-wrap"><table data-nosort><thead><tr><th>#</th><th>Date</th><th>Status</th><th>EMI</th><th className="c-int">Interest</th><th className="c-prin">Principal</th><th>Balance after</th></tr></thead>
        <tbody>{[...past, ...fut].map((r, n) => (
          <tr key={r.id} className={r.done ? '' : daysUntil(r.date) < 0 ? 'bad' : ''}>
            <td>{n + 1}</td><td>{r.date}</td><td>{r.pre ? '✔ part-payment' : r.done ? '✔ paid' : daysUntil(r.date) < 0 ? '⚠ overdue' : 'projected'}</td>
            <td>{inr(Math.round(r.emi))}</td><td className="c-int">{inr(Math.round(r.i))}</td><td className="c-prin">{inr(Math.round(r.p))}</td><td>{inr(Math.round(r.bal))}</td></tr>))}</tbody></table></div>
    </details>)
}

/** Change the EMI going forward: either set the amount (tenure follows) or the remaining months (EMI follows). Past instalments keep their own split. */
function ReviseEmi({ emi, out, rate }: { emi: Emi; out: number; rate: number }) {
  const [v, setV] = useState(''), [by, setBy] = useState<'emi' | 'months'>('emi'), [why, setWhy] = useState('Bank re-reviewed EMI')
  const x = Number(v) || 0
  const left = Math.max(1, emi.tenure - emi.paid)
  const newEmi = by === 'emi' ? x : Math.round(emiFor(out, rate, x || 1))
  const months = by === 'emi' ? (x > 0 ? Math.ceil(monthsToClear(out, rate, x)) : 0) : x
  const ok = x > 0 && newEmi > 0 && isFinite(months) && months > 0
  return (
    <details>
      <summary><b>✏️ Change EMI</b> — now {inr(emi.monthly)} · {left} months left</summary>
      <div className="row" style={{ margin: '.5rem 0' }}>
        <select value={by} onChange={e => { setBy(e.target.value as 'emi' | 'months'); setV('') }}><option value="emi">New EMI amount ₹</option><option value="months">New months remaining</option></select>
        <input type="number" min="1" value={v} onChange={e => setV(e.target.value)} style={{ width: 130 }} />
        <select value={why} onChange={e => setWhy(e.target.value)}>{['Bank re-reviewed EMI', 'Interest rate changed', 'Corrected a wrong value', 'Other'].map(o => <option key={o}>{o}</option>)}</select>
      </div>
      {ok && <p className="muted" style={{ margin: 0 }}>From the next instalment: EMI {inr(newEmi)} · {months} months left · total interest ≈ {inr(Math.max(0, Math.round(newEmi * months - out)))} (now ≈ {inr(Math.max(0, Math.round(emi.monthly * monthsToClear(out, rate, emi.monthly) - out)))}). Interest/principal split uses the outstanding {inr(out)} at {rate}%.</p>}
      <button disabled={!ok} onClick={() => { upsert('emis', withRevision(emi, { ...emi, monthly: newEmi, tenure: emi.paid + months }, 'review', today(), { outstanding: out, note: why })); setV('') }}>Apply from next instalment</button>
    </details>)
}

/** Month-by-month projection for a loan that is being set up (not yet in the ledger). */
export function Projection({ principal, rate, monthly, first }: { principal: number; rate: number; monthly: number; first: string }) {
  const rows: { d: string; i: number; p: number; bal: number }[] = []
  let bal = principal
  for (let k = 0; bal > 0.5 && k < 600; k++) {
    const i = Math.round(bal * rate / 1200 * 100) / 100, p = Math.min(bal, monthly - i)
    if (p <= 0) break
    bal -= p
    rows.push({ d: addMonths(first, k), i, p, bal: Math.max(0, bal) })
  }
  const ti = rows.reduce((q, r) => q + r.i, 0)
  return (
    <details open style={{ gridColumn: '1/-1' }}>
      <summary><b>📅 Projected schedule</b> — {rows.length} instalments · total interest <b className="c-int">{inr(Math.round(ti))}</b> · total payable {inr(Math.round(principal + ti))}</summary>
      <div className="table-wrap" style={{ maxHeight: 260, overflow: 'auto' }}><table data-nosort><thead><tr><th>#</th><th>Date</th><th>EMI</th><th className="c-int">Interest</th><th className="c-prin">Principal</th><th>Balance</th></tr></thead>
        <tbody>{rows.map((r, n) => <tr key={n} className={r.d <= today() ? 'muted' : ''}><td>{n + 1}</td><td>{r.d}{r.d <= today() ? ' (past → paid)' : ''}</td><td>{inr(Math.round(r.i + r.p))}</td><td className="c-int">{inr(Math.round(r.i))}</td><td className="c-prin">{inr(Math.round(r.p))}</td><td>{inr(Math.round(r.bal))}</td></tr>)}</tbody></table></div>
    </details>)
}

/** Opening EMI, then each part-payment and each review, so changes are never silent. */
function History({ emi }: { emi: Emi }) {
  const { data } = useStore()
  const stored = emi.revisions ?? []
  const loan = data.accounts.find(a => a.id === emi.loanAccountId)
  // Part-payment rows come from the live ledger entries so an edit or reversal anywhere shows here too.
  const pp = loan ? data.txns.filter(t => t.accountId === loan.id && t.tags?.includes('prepayment') && !t.reversedBy && !t.reversalOf).sort((x, y) => (x.date < y.date ? -1 : 1)) : []
  const revs = stored.filter(x => x.kind === 'part-payment')
  const used = new Set<number>()
  const outAt = (d: string) => loan ? Math.abs(loan.opening + data.txns.filter(t => t.accountId === loan.id && t.date <= d).reduce((s2, t) => s2 + (t.direction === 'in' ? t.amount : -t.amount), 0)) : undefined
  const ppRows = pp.map(t => {
    let i = revs.findIndex((x, k) => !used.has(k) && x.txnId === t.id)
    if (i < 0) i = revs.findIndex((x, k) => !used.has(k) && !x.txnId && x.prepaid === t.amount)
    if (i >= 0) used.add(i)
    const x = i >= 0 ? revs[i] : undefined
    return { date: t.date, kind: 'part-payment' as const, emi: x?.emi ?? emi.monthly, tenure: x?.tenure ?? emi.tenure, outstanding: outAt(t.date), prepaid: t.amount, note: x?.note ?? 'Part-payment (from ledger)' } as EmiRevision
  })
  const r = [...stored.filter(x => x.kind === 'opening'), ...[...stored.filter(x => x.kind === 'review'), ...ppRows].sort((x, y) => (x.date < y.date ? -1 : 1))]
  if (!r.length) return null
  const label = { opening: 'Opening EMI', 'part-payment': 'Part-payment', review: 'EMI review' }
  return (
    <details>
      <summary><b>🕘 EMI history</b> — {r.length} entr{r.length > 1 ? 'ies' : 'y'} · now {inr(emi.monthly)}</summary>
      <div className="table-wrap"><table data-nosort><thead><tr><th>Date</th><th>Event</th><th>EMI</th><th>Tenure</th><th>Outstanding</th><th>Note</th></tr></thead>
        <tbody>{r.map((x, n) => { const prev = r[n - 1]; return (
          <tr key={n}><td>{x.date}</td><td>{label[x.kind]}{x.prepaid ? ` ${inr(x.prepaid)}` : ''}</td>
            <td>{inr(x.emi)}{prev && prev.emi !== x.emi && <span className={x.emi < prev.emi ? 'good' : 'bad'}> ({x.emi < prev.emi ? '↓' : '↑'}{inr(Math.abs(x.emi - prev.emi))})</span>}</td>
            <td>{x.tenure}{prev && prev.tenure !== x.tenure && <span className={x.tenure < prev.tenure ? 'good' : 'bad'}> ({x.tenure - prev.tenure > 0 ? '+' : ''}{x.tenure - prev.tenure})</span>}</td>
            <td>{x.outstanding != null ? inr(Math.round(x.outstanding)) : '—'}</td><td>{x.note ?? ''}</td></tr>) })}</tbody></table></div>
    </details>)
}

/** Back-fill part-payments made earlier: each one is dated, reduces the loan, and optionally debits the account it came from. */
function PastPayments({ loan, out, pays }: { loan: Account; out: number; pays: Account[] }) {
  const { data } = useStore()
  const loanId = loan.id
  const [date, setDate] = useState(today()), [amt, setAmt] = useState(''), [from, setFrom] = useState(pays.find(p => p.bankId === loan.bankId)?.id ?? ''), [mode, setMode] = useState<'none' | 'tenure' | 'emi'>('none')
  const done = data.txns.filter(t => t.accountId === loanId && t.tags?.includes('prepayment')).sort((x, y) => (x.date < y.date ? -1 : 1))
  const a = Number(amt)
  return <details open={done.length > 0}>
    <summary><b>📅 Record part-payments by date ({done.length})</b></summary>
    <p className="muted" style={{ margin: '.3rem 0' }}>Add earlier part-payments with their real dates. They reduce the loan and show in the passbook. Pick the account only if the money left an account here; otherwise they're just recorded on the loan.</p>
    <div className="row" style={{ flexWrap: 'wrap', gap: '.4rem' }}>
      <DateInput  max={today()} value={date} onChange={e => setDate(e.target.value)} />
      <input type="number" min="1" max={out} placeholder="Amount ₹" value={amt} onChange={e => setAmt(e.target.value)} style={{ width: 130 }} />
      <select value={from} onChange={e => setFrom(e.target.value)}><option value="">Paid outside this app</option>{pays.map(p => <option key={p.id} value={p.id}>From {accLabel(p, data.banks)}</option>)}</select>
      <select value={mode} onChange={e => setMode(e.target.value as 'none' | 'tenure' | 'emi')}>
        <option value="none">Just record (don't touch EMI/tenure)</option><option value="tenure">Keep EMI, shorten tenure</option><option value="emi">Keep tenure, lower EMI</option></select>
      <button disabled={!(a > 0) || a > out || !date} onClick={() => { if (prepayLoan(loanId, from, a, date, from || mode !== 'none' ? mode : 'none')) setAmt('') }}>＋ Add</button>
    </div>
    {done.length > 0 && <ul style={{ margin: '.5rem 0 0' }}>{done.map(t => <li key={t.id} className={t.reversedBy || t.reversalOf ? 'muted' : ''} style={t.reversedBy || t.reversalOf ? { textDecoration: 'line-through' } : undefined}>{t.date} · <b>{inr(t.amount)}</b> <span className="muted">{t.note}</span>
      {!t.reversedBy && !t.reversalOf && <>
        {<button className="link" onClick={() => { const d = prompt('Date (YYYY-MM-DD)', t.date); if (!d) return; const m = prompt('Amount ₹', String(t.amount)); if (!m) return; if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number(m) > 0) editTxn({ ...t, date: d, amount: Number(m) }) }}> ✎ Edit</button>}
        <button className="link" onClick={() => { if (confirm('Reverse this part-payment? The loan balance goes back up.')) reverseTxn(t.id, 'Part-payment correction') }}> ↩ Reverse</button></>}</li>)}</ul>}
  </details>
}
