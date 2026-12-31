import { useMemo, useState } from 'react'
import { AssetChips } from '../components/AssetChips'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card } from '../components/ui'
import { useAssumptions } from '../lib/assumptions'
import { useStore } from '../lib/store'
import { inr, today } from '../lib/utils'

const years = (from: string) => Math.max(1 / 12, (Date.parse(today()) - Date.parse(from)) / (365.25 * 864e5))
const eff = (r: number) => (Math.pow(1 + r / 400, 4) - 1) * 100
const tip = <Tooltip formatter={(v: number) => `${v.toFixed(2)}%`} contentStyle={{ borderRadius: 10, background: 'var(--tipbg, #fff)', color: 'var(--ink)' }} />

export default function ReportReturns() {
  const INFLATION = useAssumptions().inflation
  const { data } = useStore()
  const [kind, setKind] = useState<string[]>([])
  const a = useMemo(() => {
    const inv = data.investments.filter(i => (i.status ?? 'active') === 'active' && i.invested > 0 && (!kind.length || kind.includes(i.instrument))).map(i => ({ name: i.name, kind: i.instrument, rate: (Math.pow(Math.max(0.0001, i.current) / i.invested, 1 / years(i.date)) - 1) * 100, amt: i.current, src: 'Investment' }))
    const dep = data.deposits.filter(d => (d.status ?? 'active') === 'active' && (!kind.length || kind.includes(d.kind))).map(d => ({ name: d.name, kind: d.kind, rate: eff(d.rate), amt: d.principal || d.monthly * (d.tenure ?? 0), src: 'Deposit' }))
    const loans = data.emis.filter(e => (e.status ?? 'active') !== 'closed').map(e => {
      const total = e.monthly * e.tenure
      return { name: e.title, rate: e.rate, principal: e.principal, interest: Math.max(0, total - e.principal), total, ratio: e.principal ? (total - e.principal) / e.principal * 100 : 0 }
    })
    const earn = [...inv, ...dep]
    const earnAmt = earn.reduce((s, x) => s + x.amt, 0)
    const earnRate = earnAmt ? earn.reduce((s, x) => s + x.rate * x.amt, 0) / earnAmt : 0
    const debt = loans.reduce((s, l) => s + l.principal, 0)
    const borrowRate = debt ? loans.reduce((s, l) => s + l.rate * l.principal, 0) / debt : 0
    const cash = data.accounts.filter(x => !x.balHidden && (x.type === 'savings' || x.type === 'current')).reduce((s, x) => s + x.opening, 0) + data.txns.filter(t => !t.reversedBy && data.accounts.find(x => x.id === t.accountId && !x.balHidden && (x.type === 'savings' || x.type === 'current'))).reduce((s, t) => s + (t.direction === 'in' ? t.amount : -t.amount), 0)
    const last3 = data.txns.filter(t => t.direction === 'out' && (t.type === 'expense' || t.type === 'bill' || t.type === 'emi') && !t.reversedBy && !t.reversalOf && t.date >= new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10)).reduce((s, t) => s + t.amount, 0) / 3
    return { earn: earn.sort((x, y) => y.rate - x.rate), loans, earnAmt, earnRate, debt, borrowRate, cash, monthlyOut: last3 }
  }, [data, kind])

  const all = !kind.length
  const real = a.earnRate - INFLATION
  const runway = a.monthlyOut > 0 ? a.cash / a.monthlyOut : 0
  const doubling = a.earnRate > 0 ? 72 / a.earnRate : 0
  const interestTotal = a.loans.reduce((s, l) => s + l.interest, 0)
  const tips: { icon: string; text: string; tone: string }[] = []
  if (a.earn.length) tips.push({ icon: real >= 0 ? '✅' : '⚠️', tone: real >= 0 ? 'good' : 'warn', text: real >= 0 ? `Your money earns ${a.earnRate.toFixed(1)}% a year — ${real.toFixed(1)}% above inflation (${INFLATION}%).` : `Your money earns ${a.earnRate.toFixed(1)}% a year — below inflation (${INFLATION}%), so it loses buying power.` })
  if (all && a.debt && a.earnAmt) tips.push({ icon: a.earnRate > a.borrowRate ? '👍' : '🔥', tone: a.earnRate > a.borrowRate ? 'good' : 'bad', text: a.earnRate > a.borrowRate ? `You earn ${a.earnRate.toFixed(1)}% and borrow at ${a.borrowRate.toFixed(1)}% — positive carry.` : `You borrow at ${a.borrowRate.toFixed(1)}% but earn only ${a.earnRate.toFixed(1)}%. Prepaying the costliest loan beats saving.` })
  const dearest = !all ? undefined : [...a.loans].sort((x, y) => y.rate - x.rate)[0]
  if (dearest) tips.push({ icon: '🎯', tone: 'info', text: `Costliest loan: ${dearest.name} at ${dearest.rate}%. Prepay this first.` })
  if (all && a.monthlyOut > 0) tips.push({ icon: runway >= 6 ? '🛟' : '🚨', tone: runway >= 6 ? 'good' : runway >= 3 ? 'warn' : 'bad', text: `Cash in savings covers ${runway.toFixed(1)} months of spending. Target 6 months.` })
  if (doubling) tips.push({ icon: '⏳', tone: 'info', text: `At ${a.earnRate.toFixed(1)}% your money doubles in about ${doubling.toFixed(1)} years (rule of 72).` })

  const bar = (rows: { name: string; rate: number }[], ref?: number, refLabel?: string) => (
    <div className="chart"><ResponsiveContainer width="100%" height={Math.max(160, rows.length * 38 + 40)}>
      <BarChart data={rows} layout="vertical" margin={{ left: 10, right: 20 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis type="number" tickFormatter={v => `${v}%`} fontSize={11} /><YAxis type="category" dataKey="name" width={96} fontSize={11} />{tip}
        <Bar dataKey="rate" radius={[0, 6, 6, 0]} animationDuration={900}>{rows.map((r, i) => <Cell key={i} fill={ref != null && r.rate < ref ? '#f59e0b' : '#10b981'} />)}</Bar>
        {ref != null && <ReferenceLine x={ref} stroke="#ef4444" strokeDasharray="4 3" label={{ value: refLabel, fontSize: 10, fill: '#ef4444', position: 'top' }} />}</BarChart></ResponsiveContainer></div>
  )

  return (
    <>
      <AssetChips value={kind} onChange={setKind} />
      <div className="kpis">
        <div className="kpi good"><span className="kpi-i">📈</span><span className="kpi-l">Avg earning rate</span><b>{a.earnRate.toFixed(1)}%</b><small>weighted, yearly</small></div>
        <div className={`kpi ${real >= 0 ? 'good' : 'bad'}`}><span className="kpi-i">🛒</span><span className="kpi-l">Real return</span><b>{real.toFixed(1)}%</b><small>after {INFLATION}% inflation</small></div>
        {all && <div className="kpi bad"><span className="kpi-i">🏦</span><span className="kpi-l">Avg borrowing rate</span><b>{a.borrowRate.toFixed(1)}%</b><small>{inr(Math.round(interestTotal))} total interest</small></div>}
        {all && <div className="kpi"><span className="kpi-i">🛟</span><span className="kpi-l">Cash runway</span><b>{runway.toFixed(1)} mo</b><small>savings ÷ monthly outflow</small></div>}
        <div className="kpi"><span className="kpi-i">⏳</span><span className="kpi-l">Doubles in</span><b>{doubling ? `${doubling.toFixed(1)} yrs` : '—'}</b><small>rule of 72</small></div>
      </div>
      {!!tips.length && <Card title="What this means"><ul className="ins">{tips.map((t, i) => <li key={i} className={t.tone} style={{ animationDelay: `${i * 70}ms` }}><span>{t.icon}</span>{t.text}</li>)}</ul></Card>}
      <Card title="📐 Interest & return scale">
        <p className="muted small">Yearly rate of everything you hold (effective yield for deposits, CAGR for investments). Amber bars are below inflation.</p>
        {a.earn.length ? bar(a.earn, INFLATION, `Inflation ${INFLATION}%`) : <p className="muted">No investments or deposits yet.</p>}
      </Card>
      {all && <Card title="🏦 What your loans cost">
        {a.loans.length ? <>
          {bar(a.loans.map(l => ({ name: l.name, rate: l.rate })))}
          <ol className="topl">{a.loans.map(l => <li key={l.name}><span><b>{l.name}</b><small>Borrowed {inr(Math.round(l.principal))} · you repay {inr(Math.round(l.total))}</small><i className="bar"><u style={{ width: `${Math.min(100, l.ratio)}%`, background: '#ef4444' }} /></i></span><em className="out">+{inr(Math.round(l.interest))}<small style={{ display: 'block' }}>{l.ratio.toFixed(0)}% extra</small></em></li>)}</ol>
        </> : <p className="muted">No EMIs.</p>}
      </Card>}
    </>
  )
}
