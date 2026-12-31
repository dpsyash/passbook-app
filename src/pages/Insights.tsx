import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, Stat } from '../components/ui'
import { forecast, lowBalances, monthStats } from '../lib/forecast'
import { loanOutstanding, upsert, useStore } from '../lib/store'
import { addDays, addMonths, daysUntil, emiFor, inr, isFlow, monthsToClear, today } from '../lib/utils'

type Tone = 'good' | 'warn' | 'bad'
const toneCls = (t: Tone) => (t === 'good' ? 'good' : t === 'bad' ? 'bad' : '')
const Meter = ({ label, value, tone, hint }: { label: string; value: string; tone: Tone; hint: string }) => (
  <div className="panel"><div className="muted">{label}</div><div className={toneCls(tone)} style={{ fontSize: '1.4rem', fontWeight: 700 }}>{tone === 'good' ? '🟢' : tone === 'warn' ? '🟡' : '🔴'} {value}</div><div className="muted">{hint}</div></div>
)

/** One screen to see where money is going, what is coming, and whether it is enough. */
export default function Insights() {
  const store = useStore()
  const { data } = store
  const RANGES = [[30, '30 days'], [60, '60 days'], [90, '90 days'], [180, '6 months'], [365, '1 year'], [730, '2 years'], [1095, '3 years']] as const
  const [days, setDays] = useState(90)
  const [custom, setCustom] = useState('')
  const [view, setView] = useState<'balance' | 'flows'>('balance')
  const [kind, setKind] = useState('')
  const [showList, setShowList] = useState(false)
  const f = useMemo(() => forecast(data, days), [data, days])
  const low = useMemo(() => lowBalances(data, 30), [data])
  const t = today(), ym = t.slice(0, 7)
  const rangeLabel = RANGES.find(r => r[0] === days)?.[1] ?? `${days} days`
  const fam = data.settings.find(x => x.id === 'family') ?? { id: 'family' }
  const ei = (fam as { expectedIncome?: { amount: number; day: number } }).expectedIncome
  const [panel, setPanel] = useState<'' | 'income' | 'prepay'>('')
  const [inc, setInc] = useState({ amount: String(ei?.amount ?? ''), day: String(ei?.day ?? 1) })
  const [pp, setPp] = useState({ id: '', amount: '' })

  const next30 = f.events.filter(e => e.date <= addDays(t, 30))
  const out30 = -next30.filter(e => e.amount < 0).reduce((s, e) => s + e.amount, 0)
  const in30 = next30.filter(e => e.amount > 0).reduce((s, e) => s + e.amount, 0)
  const min = f.pts.reduce((m, p) => (p.balance < m.balance ? p : m), f.pts[0])

  // last full month is the most reliable base for ratios
  const lastYm = addMonths(ym + '-01', -1).slice(0, 7)
  const cur = monthStats(data, ym), last = monthStats(data, lastYm)
  const base = cur.income > 0 ? cur : last
  const monthlyEmi = data.emis.filter(e => (e.status ?? 'active') === 'active').reduce((s, e) => s + e.monthly, 0)
  const rate = base.income ? (base.income - base.spend) / base.income : 0
  const emiRatio = base.income ? monthlyEmi / base.income : 0
  const avgSpend = [1, 2, 3].map(i => monthStats(data, addMonths(ym + '-01', -i).slice(0, 7)).spend).filter(Boolean)
  const burn = avgSpend.length ? avgSpend.reduce((a, b) => a + b, 0) / avgSpend.length : cur.spend
  const runway = burn ? f.start / burn : 0

  const cats = useMemo(() => {
    const m = new Map<string, { now: number; prev: number }>()
    const prevMonths = [1, 2, 3].map(i => addMonths(ym + '-01', -i).slice(0, 7))
    data.txns.filter(x => isFlow(x) && x.direction === 'out').forEach(x => {
      const c = x.category || '(none)', r = m.get(c) ?? { now: 0, prev: 0 }
      if (x.date.startsWith(ym)) r.now += x.amount
      else if (prevMonths.some(p => x.date.startsWith(p))) r.prev += x.amount / 3
      m.set(c, r)
    })
    return [...m].map(([c, r]) => ({ c, ...r, d: r.now - r.prev })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 8)
  }, [data, ym])

  const loans = data.emis.filter(e => (e.status ?? 'active') === 'active' && e.paid < e.tenure).map(e => {
    const left = e.tenure - e.paid, out = e.loanAccountId ? loanOutstanding(e.loanAccountId) : 0
    const interestLeft = out ? Math.max(0, e.monthly * left - out) : 0
    return { e, left, out, interestLeft, end: addMonths(t, left) }
  })
  const interest12 = data.txns.filter(x => isFlow(x) && x.category === 'Interest' && x.direction === 'in' && x.date > addMonths(t, -12)).reduce((s, x) => s + x.amount, 0)
  const interestMonths = new Map<string, number>()
  data.txns.filter(x => isFlow(x) && x.category === 'Interest' && x.direction === 'in' && x.date > addMonths(t, -6)).forEach(x => interestMonths.set(x.date.slice(0, 7), (interestMonths.get(x.date.slice(0, 7)) ?? 0) + x.amount))
  const upcomingInterest = f.events.filter(e => e.amount > 0 && /payout|maturity/.test(e.kind)).reduce((s, e) => s + e.amount, 0)
  const months = useMemo(() => {
    const m = new Map<string, { m: string; in: number; out: number }>()
    f.events.filter(e => !kind || e.kind === kind).forEach(e => { const r = m.get(e.date.slice(0, 7)) ?? { m: e.date.slice(0, 7), in: 0, out: 0 }; if (e.amount > 0) r.in += e.amount; else r.out -= e.amount; m.set(r.m, r) })
    return [...m.values()]
  }, [f, kind])
  const nextEvents = f.events.slice(0, 10)

  return (
    <>
      <div className="stats">
        <Stat label="Cash now (savings + current)" value={inr(f.start)} />
        <Stat label="Going out · 30 days" value={inr(out30)} />
        <Stat label="Coming in · 30 days" value={inr(in30)} />
        <Stat label={`Lowest in ${rangeLabel}`} value={`${inr(min.balance)} · ${min.date.slice(5)}`} />
      </div>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className={panel === 'income' ? '' : 'ghost'} onClick={() => setPanel(panel === 'income' ? '' : 'income')}>💵 Expected income{ei?.amount ? ` · ${inr(ei.amount)}` : ''}</button>
        <button className={panel === 'prepay' ? '' : 'ghost'} onClick={() => setPanel(panel === 'prepay' ? '' : 'prepay')}>🧮 Prepayment simulator</button>
      </div>
      {panel === 'income' && <Card title="Expected monthly income">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label>Amount / month<input type="number" value={inc.amount} onChange={e => setInc({ ...inc, amount: e.target.value })} /></label>
          <label>Day of month<input type="number" min={1} max={28} value={inc.day} onChange={e => setInc({ ...inc, day: e.target.value })} /></label>
          <button onClick={() => { upsert('settings', { ...fam, expectedIncome: { amount: Number(inc.amount) || 0, day: Number(inc.day) || 1 }, updatedAt: new Date().toISOString() }); setPanel('') }}>Save</button>
        </div>
        <p className="muted">Added to the forecast each month (family-wide). Leave 0 to switch off. Prefer a recurring incoming item if salary lands in a specific account.</p>
      </Card>}
      {panel === 'prepay' && (() => {
        const sel = loans.find(l => l.e.id === pp.id) ?? loans.find(l => l.out)
        const amt = Number(pp.amount) || 0
        const rem = sel ? Math.max(0, sel.out - amt) : 0
        const mEmi = sel ? monthsToClear(rem, sel.e.rate, sel.e.monthly) : 0
        const newEmi = sel ? emiFor(rem, sel.e.rate, sel.left) : 0
        const saved = sel && Number.isFinite(mEmi) ? (sel.interestLeft - Math.max(0, sel.e.monthly * mEmi - rem)) : 0
        return <Card title="Prepayment simulator">
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <label>Loan<select value={sel?.e.id ?? ''} onChange={e => setPp({ ...pp, id: e.target.value })}>{loans.filter(l => l.out).map(l => <option key={l.e.id} value={l.e.id}>{l.e.title}</option>)}</select></label>
            <label>Part-payment<input type="number" value={pp.amount} onChange={e => setPp({ ...pp, amount: e.target.value })} /></label>
          </div>
          {sel && amt > 0 && <p>Keep the same EMI: finish in <b>{Number.isFinite(mEmi) ? `${mEmi} mo` : '—'}</b> instead of {sel.left} (<b className="good">{Number.isFinite(mEmi) ? sel.left - mEmi : 0} months sooner</b>, ≈ <b className="good">{inr(Math.max(0, saved))}</b> interest saved).<br />Or keep the tenure: EMI drops to <b>{inr(Math.round(newEmi))}</b> from {inr(sel.e.monthly)}.</p>}
          {!sel && <p className="muted">No active loan with a linked loan account.</p>}
          <p className="muted">Estimate only. Do the real part-payment from the EMI page.</p>
        </Card>
      })()}

      {low.length > 0 && (
        <Card title={`⚠️ Not enough balance (${low.length})`}>
          {low.map(l => <p key={l.accountId} className="bad"><Link to={'/accounts/' + l.accountId}>{l.name}</Link> will be short by <b>{inr(l.short)}</b> on {l.date} ({l.trigger}) — move money in before {daysUntil(l.date) <= 0 ? 'today' : `${daysUntil(l.date)} day(s)`}.</p>)}
        </Card>)}

      <Card title={`Cash forecast · next ${rangeLabel}`}>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'end', marginBottom: 8 }}>
          {RANGES.map(([d, l]) => <button key={d} className={days === d ? '' : 'ghost'} onClick={() => setDays(d)}>{l}</button>)}
          <label>Custom days<input type="number" min={7} max={3650} style={{ width: 90 }} value={custom} placeholder="e.g. 45"
            onChange={e => { setCustom(e.target.value); const n = Math.round(Number(e.target.value)); if (n >= 7 && n <= 3650) setDays(n) }} /></label>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          <button className={view === 'balance' ? '' : 'ghost'} onClick={() => setView('balance')}>📈 Balance</button>
          <button className={view === 'flows' ? '' : 'ghost'} onClick={() => setView('flows')}>📊 In vs out by month</button>
          <button className={showList ? '' : 'ghost'} onClick={() => setShowList(!showList)}>🧾 {showList ? 'Hide' : 'Show'} all items ({f.events.length})</button>
          <select value={kind} onChange={e => setKind(e.target.value)} title="Filter items by type">
            <option value="">All types</option>{[...new Set(f.events.map(e => e.kind))].sort().map(k => <option key={k}>{k}</option>)}
          </select>
        </div>
        <div style={{ height: 240 }}>
          <ResponsiveContainer>
            {view === 'balance' ? (
              <AreaChart data={f.pts} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis dataKey="date" tickFormatter={d => (days > 180 ? d.slice(2, 7) : d.slice(5))} minTickGap={30} />
                <YAxis tickFormatter={v => (Math.abs(v) >= 1e5 ? (v / 1e5).toFixed(1) + 'L' : String(v))} width={48} />
                <Tooltip content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null
                  const evs = f.events.filter(e => e.date === label)
                  return <div className="card" style={{ padding: '.5rem .7rem', fontSize: '.85rem', maxWidth: 280 }}>
                    <b>{label}</b><div>Balance: <b>{inr(Number(payload[0].value))}</b></div>
                    {evs.length === 0 ? <small className="muted">No events</small> : evs.map((e, i) => <div key={i} style={{ color: e.amount >= 0 ? '#16a34a' : '#dc2626' }}>{e.amount >= 0 ? '＋' : '−'} {e.title} <small>({e.kind})</small> {inr(Math.abs(e.amount))}</div>)}
                  </div>
                }} />
                <ReferenceLine y={0} stroke="#c0392b" />
                <Area type="stepAfter" dataKey="balance" stroke="var(--brand)" fill="var(--brand)" fillOpacity={.15}
                  dot={(pr: any) => { const has = f.events.filter(e => e.date === pr.payload.date); if (!has.length || days > 180) return <g key={pr.index} />; const net = has.reduce((t, e) => t + e.amount, 0); return <circle key={pr.index} cx={pr.cx} cy={pr.cy} r={3.5} fill={net >= 0 ? '#16a34a' : '#dc2626'} /> }}
                  activeDot={{ r: 5 }} />
              </AreaChart>
            ) : (
              <BarChart data={months} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis dataKey="m" /><YAxis tickFormatter={v => (Math.abs(v) >= 1e5 ? (v / 1e5).toFixed(1) + 'L' : String(v))} width={48} />
                <Tooltip formatter={v => inr(Number(v))} /><Bar dataKey="in" name="Coming in" fill="#16a34a" /><Bar dataKey="out" name="Going out" fill="#dc2626" />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
        <p className="muted">Starts from today's balances and applies every known EMI, bill, recurring item, RD instalment, premium, payout and maturity{ei?.amount ? ' plus your expected income' : ''}. Income that isn't set up as recurring or as expected income isn't included, so this is the cautious view.</p>
        {showList && <div className="scroll"><table><thead><tr><th>Date</th><th>What</th><th>Type</th><th className="num">Amount</th></tr></thead>
          <tbody>{f.events.filter(e => !kind || e.kind === kind).map((e, i) => <tr key={i}><td>{e.date}</td><td><Link to={e.to}>{e.title}</Link></td><td>{e.kind}</td>
            <td className={`num ${e.amount > 0 ? 'good' : 'bad'}`}>{e.amount > 0 ? '+' : '−'}{inr(Math.abs(e.amount))}</td></tr>)}</tbody></table></div>}
      </Card>

      <Card title="Health scorecard">
        <div className="cards">
          <Meter label="Savings rate" value={base.income ? `${Math.round(rate * 100)}%` : '—'} tone={rate >= .2 ? 'good' : rate >= .1 ? 'warn' : 'bad'} hint="(income − spend) ÷ income · aim for 20%+" />
          <Meter label="EMI load" value={base.income ? `${Math.round(emiRatio * 100)}%` : '—'} tone={emiRatio <= .3 ? 'good' : emiRatio <= .4 ? 'warn' : 'bad'} hint={`${inr(monthlyEmi)}/mo of income · keep under 40%`} />
          <Meter label="Cash runway" value={burn ? `${runway.toFixed(1)} mo` : '—'} tone={runway >= 6 ? 'good' : runway >= 3 ? 'warn' : 'bad'} hint={`cash ÷ avg monthly spend (${inr(burn)}) · aim for 6+`} />
          <Meter label="Interest earned · 12 mo" value={inr(interest12)} tone="good" hint={`${inr(upcomingInterest)} more scheduled in ${rangeLabel}`} />
        </div>
        <p className="muted">Based on {cur.income > 0 ? 'this month' : 'last month'}: income {inr(base.income)}, spend {inr(base.spend)}.</p>
      </Card>

      <Card title="Coming up next">
        {!nextEvents.length ? <p className="muted">Nothing scheduled.</p> : (
          <div className="scroll"><table><thead><tr><th>Date</th><th>In</th><th>What</th><th>Type</th><th className="num">Amount</th></tr></thead>
            <tbody>{nextEvents.map((e, i) => <tr key={i}><td>{e.date}</td><td>{daysUntil(e.date)}d</td><td><Link to={e.to}>{e.title}</Link></td><td>{e.kind}</td>
              <td className={`num ${e.amount > 0 ? 'good' : 'bad'}`}>{e.amount > 0 ? '+' : '−'}{inr(Math.abs(e.amount))}</td></tr>)}</tbody></table></div>)}
      </Card>

      <Card title="Spending vs your 3-month average">
        <div className="scroll"><table><thead><tr><th>Category</th><th className="num">This month</th><th className="num">3-mo avg</th><th className="num">Change</th></tr></thead>
          <tbody>{cats.map(c => <tr key={c.c}><td>{c.c}</td><td className="num">{inr(c.now)}</td><td className="num">{inr(c.prev)}</td>
            <td className={`num ${c.d > 0 ? 'bad' : 'good'}`}>{c.d > 0 ? '▲' : '▼'} {inr(Math.abs(c.d))}</td></tr>)}</tbody></table></div>
      </Card>

      <Card title="Loans & EMIs">
        {!loans.length ? <p className="muted">No active EMIs.</p> : (
          <div className="scroll"><table><thead><tr><th>EMI</th><th className="num">Left</th><th>Ends</th><th className="num">Outstanding</th><th className="num">Interest still to pay</th></tr></thead>
            <tbody>{loans.map(l => <tr key={l.e.id}><td>{l.e.title}</td><td className="num">{l.left} mo</td><td>{l.end.slice(0, 7)}</td>
              <td className="num">{l.out ? inr(l.out) : '—'}</td><td className="num">{l.out ? inr(l.interestLeft) : '—'}</td></tr>)}</tbody></table></div>)}
        <p className="muted">Interest left = remaining EMIs − outstanding principal. A part-payment shortens both; see the EMI page to prepay.</p>
      </Card>

      {interestMonths.size > 0 && (
        <Card title="Interest received · last 6 months">
          {[...interestMonths].sort().map(([m, v]) => <p key={m}>{m}: <b>{inr(v)}</b></p>)}
        </Card>)}
    </>
  )
}
