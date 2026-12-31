import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line as RLine, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card } from '../components/ui'
import { useStore } from '../lib/store'
import { CAPS, cappedDeductions, estimateTax, fyLabel, fyOf, healthScore, insights, money, periods, summarize, taxReport } from '../lib/analytics'
import { DateInput } from '../components/ui'
import { downloadCsv, inr, today } from '../lib/utils'

const Growth = lazy(() => import('./ReportGrowth'))
const Trends = lazy(() => import('./ReportTrends'))
const Returns = lazy(() => import('./ReportReturns'))
const Explorer = lazy(() => import('./ReportExplorer'))
const COLORS = ['#4f46e5', '#7c3aed', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#8b5cf6', '#64748b']
const short = (n: number) => n >= 1e7 ? `${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(Math.round(n))

function useCount(target: number) {
  const [v, setV] = useState(0)
  const from = useRef(0)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(target); return }
    const start = performance.now(), a = from.current
    let raf = 0
    const tick = (t: number) => { const p = Math.min(1, (t - start) / 700); setV(a + (target - a) * (1 - Math.pow(1 - p, 3))); if (p < 1) raf = requestAnimationFrame(tick); else from.current = target }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target])
  return v
}

function Kpi({ label, value, icon, tone, sub, delta, goodUp = true, pct }: { label: string; value: number; icon: string; tone?: string; sub?: string; delta?: number | null; goodUp?: boolean; pct?: boolean }) {
  const v = useCount(value)
  const up = (delta ?? 0) > 0
  return (
    <div className={`kpi ${tone ?? ''}`}>
      <span className="kpi-i">{icon}</span>
      <span className="kpi-l">{label}</span>
      <b>{pct ? `${Math.round(v)}%` : '₹' + Math.round(v).toLocaleString('en-IN')}</b>
      {delta != null && isFinite(delta) && Math.abs(delta) >= 0.01 && <em className={up === goodUp ? 'kd good' : 'kd bad'}>{up ? '▲' : '▼'} {Math.abs(Math.round(delta * 100))}% vs previous</em>}
      {sub && <small>{sub}</small>}
    </div>
  )
}

function Gauge({ score }: { score: number }) {
  const v = useCount(score)
  const col = score >= 70 ? '#10b981' : score >= 40 ? '#f59e0b' : '#ef4444'
    return (
    <svg viewBox="0 0 140 90" className="gauge" role="img" aria-label={`Health score ${score} of 100`}>
      <path d="M16 76 A54 54 0 0 1 124 76" fill="none" stroke="var(--line)" strokeWidth="12" strokeLinecap="round" />
      <path d="M16 76 A54 54 0 0 1 124 76" fill="none" stroke={col} strokeWidth="12" strokeLinecap="round" pathLength={100} strokeDasharray={`${Math.max(0.01, v)} 100`} />
      <text x="70" y="66" textAnchor="middle" fontSize="28" fontWeight="800" fill="currentColor">{Math.round(v)}</text>
      <text x="70" y="83" textAnchor="middle" fontSize="9" fill="var(--muted)">out of 100</text>
    </svg>
  )
}

const tip = { contentStyle: { borderRadius: 10, border: '1px solid var(--line)', background: 'var(--tipbg, #fff)', color: 'var(--ink)' }, formatter: (v: number) => inr(Math.round(v)) }

function Overview({ uid, from, to, prevR }: { uid: string; from: string; to: string; prevR?: { from: string; to: string } }) {
  const { data } = useStore()
  const txns = useMemo(() => data.txns.filter(t => !uid || t.userId === uid), [data.txns, uid])
  const s = useMemo(() => summarize(txns, from, to), [txns, from, to])
  const p = useMemo(() => prevR ? summarize(txns, prevR.from, prevR.to) : undefined, [txns, prevR])
  const ins = insights(s, p)
  const h = healthScore(s)
  const d = (a: number, b?: number) => b ? (a - b) / b : null
  const top = s.expCats.slice(0, 7)
  const rest = s.expCats.slice(7).reduce((x, c) => x + c.value, 0)
  const pie = rest ? [...top, { name: 'Others', value: rest }] : top
  const maxW = Math.max(1, ...s.weekday.map(w => w.value))
  if (!s.count) return <Card><p className="muted">No transactions in this period for the selected person.</p></Card>
  return (
    <>
      <div className="kpis">
        <Kpi label="Income" icon="💰" tone="good" value={s.income} delta={d(s.income, p?.income)} />
        <Kpi label="Spent" icon="🛍️" tone="bad" value={s.spend} delta={d(s.spend, p?.spend)} goodUp={false} />
        <Kpi label="EMIs paid" icon="🏦" value={s.emi} sub={s.income ? `${Math.round(s.emi / s.income * 100)}% of income` : undefined} />
        <Kpi label="Invested" icon="🌱" value={s.invest} />
        <Kpi label="Left over" icon="🧮" tone={s.saved >= 0 ? 'good' : 'bad'} value={s.saved} sub="income − spend − EMI" />
        <Kpi label="Savings rate" icon="🎯" tone={s.rate >= 0.2 ? 'good' : s.rate >= 0 ? '' : 'bad'} value={s.rate * 100} pct />
      </div>

      <div className="rgrid">
        <Card title="Financial health"><Gauge score={h.score} />
          <div className="hparts">{h.parts.map(x => <div key={x.label}><span>{x.label}</span><i><u style={{ width: `${x.got / x.max * 100}%` }} /></i><b>{x.got}/{x.max}</b></div>)}</div>
        </Card>
        <Card title="What we noticed">
          <ul className="ins">{ins.map((i, k) => <li key={k} className={i.tone} style={{ animationDelay: `${k * 70}ms` }}><span>{i.icon}</span>{i.text}</li>)}</ul>
        </Card>
      </div>

      <Card title="Income vs spending, month by month">
        <div className="chart"><ResponsiveContainer width="100%" height={260}>
          <ComposedChart data={s.months}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
            <XAxis dataKey="label" fontSize={11} /><YAxis tickFormatter={short} fontSize={11} width={40} /><Tooltip {...tip} /><Legend />
            <Bar dataKey="income" name="Income" fill="#10b981" radius={[5, 5, 0, 0]} />
            <Bar dataKey="spend" name="Spent" fill="#ef4444" radius={[5, 5, 0, 0]} />
            <Bar dataKey="emi" name="EMI" fill="#f59e0b" radius={[5, 5, 0, 0]} />
            <RLine type="monotone" dataKey="cum" name="Cumulative left over" stroke="#4f46e5" strokeWidth={2.5} dot={false} />
          </ComposedChart></ResponsiveContainer></div>
      </Card>

      <div className="rgrid">
        <Card title="Where the money goes">
          {pie.length ? <>
            <div className="chart"><ResponsiveContainer width="100%" height={220}>
              <PieChart><Pie data={pie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>{pie.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip {...tip} /></PieChart>
            </ResponsiveContainer></div>
            <ul className="legend">{pie.map((c, i) => <li key={c.name}><i style={{ background: COLORS[i % COLORS.length] }} />{c.name}<b>{Math.round(c.value / s.spend * 100)}%</b></li>)}</ul>
          </> : <p className="muted">No spends.</p>}
        </Card>
        <Card title="Spending by weekday">
          <div className="wk">{s.weekday.map(w => <div key={w.day} title={inr(Math.round(w.value))}><i style={{ height: `${Math.max(4, w.value / maxW * 100)}%` }} /><span>{w.day}</span></div>)}</div>
          <p className="muted small">Average {inr(Math.round(s.avgDaily))} on days you spent.</p>
        </Card>
      </div>

      <div className="rgrid">
        <Card title="Biggest spends">
          {s.top.length ? <ol className="topl">{s.top.map(t => <li key={t.id}><span><b>{t.note || t.category || 'Spend'}</b><small>{t.date} · {t.category}</small></span><em>{inr(t.amount)}</em></li>)}</ol> : <p className="muted">Nothing yet.</p>}
        </Card>
        <Card title="Income sources">
          {s.incCats.length ? <ol className="topl">{s.incCats.map(c => <li key={c.name}><span><b>{c.name}</b><i className="bar"><u style={{ width: `${c.value / s.income * 100}%` }} /></i></span><em>{inr(c.value)}</em></li>)}</ol> : <p className="muted">Nothing yet.</p>}
        </Card>
      </div>
      <Card title="Left over each month">
        <div className="chart"><ResponsiveContainer width="100%" height={180}>
          <AreaChart data={s.months}><defs><linearGradient id="gn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4f46e5" stopOpacity={.5} /><stop offset="1" stopColor="#4f46e5" stopOpacity={0} /></linearGradient></defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="label" fontSize={11} /><YAxis tickFormatter={short} fontSize={11} width={40} /><Tooltip {...tip} />
            <Area type="monotone" dataKey="net" name="After spend, EMI & investing" stroke="#4f46e5" fill="url(#gn)" strokeWidth={2} /></AreaChart>
        </ResponsiveContainer></div>
      </Card>
    </>
  )
}

function People({ from, to }: { from: string; to: string }) {
  const { data, members } = useStore()
  const rows = useMemo(() => members.map(m => ({ m, ...summarize(data.txns.filter(t => t.userId === m.uid), from, to) })).filter(r => r.count), [data.txns, members, from, to])
  if (!rows.length) return <Card><p className="muted">No data.</p></Card>
  const chart = rows.map(r => ({ name: r.m.name, Income: r.income, Spent: r.spend, EMI: r.emi }))
  return (
    <>
      <Card title="Who earns and spends what">
        <div className="chart"><ResponsiveContainer width="100%" height={260}>
          <BarChart data={chart}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="name" fontSize={11} /><YAxis tickFormatter={short} fontSize={11} width={40} /><Tooltip {...tip} /><Legend />
            <Bar dataKey="Income" fill="#10b981" radius={[5, 5, 0, 0]} /><Bar dataKey="Spent" fill="#ef4444" radius={[5, 5, 0, 0]} /><Bar dataKey="EMI" fill="#f59e0b" radius={[5, 5, 0, 0]} /></BarChart>
        </ResponsiveContainer></div>
      </Card>
      <div className="rgrid">{rows.map(r => (
        <Card key={r.m.uid} title={r.m.name}>
          <div className="mini"><div><span>Income</span><b className="in">{inr(r.income)}</b></div><div><span>Spent</span><b className="out">{inr(r.spend)}</b></div><div><span>EMI</span><b>{inr(r.emi)}</b></div><div><span>Saved</span><b className={r.saved >= 0 ? 'in' : 'out'}>{Math.round(r.rate * 100)}%</b></div></div>
          <i className="bar big"><u style={{ width: `${Math.max(0, Math.min(100, r.rate * 100))}%` }} /></i>
          <p className="muted small">Top spend: {r.expCats[0] ? `${r.expCats[0].name} (${inr(r.expCats[0].value)})` : '—'}</p>
        </Card>))}</div>
    </>
  )
}

function Tax({ uid, fy }: { uid: string; fy: number }) {
  const { data, members } = useStore()
  const rep = useMemo(() => taxReport(data, uid, fy), [data, uid, fy])
  const [inc, setInc] = useState<Record<string, boolean>>({})
  const [ded, setDed] = useState<Record<string, boolean>>({})
  const [regime, setRegime] = useState<'new' | 'old'>('new')
  const gross = rep.income.filter(l => inc[l.id] ?? l.on).reduce((s, l) => s + l.amount, 0)
  const cap = cappedDeductions(rep.deductions, ded)
  const nw = estimateTax(gross, 0, 'new'), od = estimateTax(gross, cap.total, 'old')
  const sel = regime === 'new' ? nw : od
  const better = nw.total <= od.total ? 'new' : 'old'
  const name = uid ? members.find(m => m.uid === uid)?.name ?? '' : 'Whole family'
  const csv = () => downloadCsv(`tax-worksheet-${name}-${fyLabel(fy)}.csv`, [
    ['Income-tax worksheet', name, fyLabel(fy)], [], ['Income', 'Amount'], ...rep.income.filter(l => inc[l.id] ?? l.on).map(l => [l.label, l.amount]), ['Gross income', gross], [],
    ['Deduction', 'Section', 'Amount'], ...rep.deductions.filter(l => ded[l.id] ?? l.on).map(l => [l.label, l.section ?? '', l.amount]),
    ['Allowed (old regime)', '', cap.total], [], ['New regime tax', nw.total], ['Old regime tax', od.total],
  ])
  return (
    <div className="taxwrap">
      <Card title={`Tax worksheet · ${name} · ${fyLabel(fy)}`} actions={<span className="row" style={{ gap: '.4rem' }}><button className="ghost" onClick={() => window.print()}>🖨️ Print</button><button className="ghost" onClick={csv}>⬇️ CSV</button></span>}>
        <p className="muted small">Built from your entries. Untick anything that doesn't apply. An estimate to help you prepare your ITR — not tax advice.</p>
        <h4>1 · Income</h4>
        {rep.income.length ? <ul className="tl">{rep.income.map(l => (
          <li key={l.id}><label><input type="checkbox" checked={inc[l.id] ?? l.on} onChange={e => setInc({ ...inc, [l.id]: e.target.checked })} /><span>{l.label}{l.note && <small>{l.note}</small>}</span></label><b>{inr(l.amount)}</b></li>))}</ul>
          : <p className="muted">No income recorded in this financial year.</p>}
        <div className="tot"><span>Gross total income</span><b>{inr(gross)}</b></div>

        <h4>2 · Deductions <small>(old regime only)</small></h4>
        {rep.deductions.length ? <ul className="tl">{rep.deductions.map(l => (
          <li key={l.id}><label><input type="checkbox" checked={ded[l.id] ?? l.on} onChange={e => setDed({ ...ded, [l.id]: e.target.checked })} /><span>{l.label} <em className="chip">{l.section}</em>{l.note && <small>{l.note}</small>}</span></label><b>{inr(l.amount)}</b></li>))}</ul>
          : <p className="muted">No deductible items found.</p>}
        <div className="caps">{(Object.keys(CAPS) as (keyof typeof CAPS)[]).filter(k => cap.raw[k] > 0).map(k => (
          <div key={k}><span>{k} <small>{money(cap.used[k])} of {money(CAPS[k])}</small></span><i className="bar"><u style={{ width: `${Math.min(100, cap.raw[k] / CAPS[k] * 100)}%` }} /></i>{cap.raw[k] < CAPS[k] && <small>Room left: {money(CAPS[k] - cap.raw[k])}</small>}</div>))}</div>

        <h4>3 · Estimated tax</h4>
        <div className="seg2">{(['new', 'old'] as const).map(r => <button key={r} className={regime === r ? 'on' : ''} onClick={() => setRegime(r)}>{r === 'new' ? 'New regime' : 'Old regime'}{better === r && <em> ★ lower</em>}</button>)}</div>
        <div className="cmp">
          {([['New regime', nw], ['Old regime', od]] as const).map(([l, x]) => <div key={l} className={x.total === Math.min(nw.total, od.total) ? 'best' : ''}><span>{l}</span><b>{inr(x.total)}</b><small>Taxable {inr(x.taxable)}</small></div>)}
        </div>
        <table className="slab"><thead><tr><th>Slab</th><th>Rate</th><th>Tax</th></tr></thead><tbody>
          {sel.rows.map((r, i) => <tr key={i}><td>{short(r.from)} – {short(r.to)}</td><td>{Math.round(r.rate * 100)}%</td><td>{inr(Math.round(r.tax))}</td></tr>)}
          <tr><td colSpan={2}>Standard deduction {inr(sel.stdDed)} · Rebate 87A</td><td>−{inr(Math.round(sel.rebate))}</td></tr>
          <tr><td colSpan={2}>Health &amp; education cess 4%</td><td>{inr(Math.round(sel.cess))}</td></tr>
          <tr className="tot2"><td colSpan={2}>Total tax</td><td>{inr(sel.total)}</td></tr></tbody></table>
        <p className="muted small">Does not include capital gains, surcharge, TDS credit or advance tax already paid. Check with a tax professional before filing.</p>
      </Card>
    </div>
  )
}

const TABS = ['📊 Overview', '👥 People', '🧾 Tax / ITR', '📈 Growth', '📉 Trends', '📐 Returns', '🔎 Explorer'] as const

export default function Reports() {
  const { data, members, uid } = useStore()
  const [tab, setTab] = useState<(typeof TABS)[number]>(TABS[0])
  const [who, setWho] = useState('')
  const [pid, setPid] = useState('fy' + fyOf(today()))
  const ps = useMemo(() => periods(data.txns, today()), [data.txns])
  const [cf, setCf] = useState(`${today().slice(0, 4)}-01-01`)
  const [ct, setCt] = useState(today())
  const custom = pid === 'custom'
  const per = custom ? { id: 'custom', label: 'Custom', from: cf, to: ct, prev: undefined } : ps.find(p => p.id === pid) ?? ps[0]
  const fy = pid.startsWith('fy') ? Number(pid.slice(2)) : fyOf(today())
  const taxFys = ps.filter(p => p.id.startsWith('fy'))
  return (
    <div className="reports">
      <div className="rhead">
        <h2>Reports</h2>
        <div className="rsel">
          <label>Person<select value={who} onChange={e => setWho(e.target.value)}><option value="">Everyone</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}{m.uid === uid ? ' (me)' : ''}</option>)}</select></label>
          <label>Period<select value={pid} onChange={e => setPid(e.target.value)}>{(tab === TABS[2] ? taxFys : ps).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}{tab !== TABS[2] && <option value="custom">📆 Custom range…</option>}</select></label>
          {custom && tab !== TABS[2] && <><label>From<DateInput value={cf} onChange={e => setCf(e.target.value)} /></label><label>To<DateInput value={ct} onChange={e => setCt(e.target.value)} /></label></>}
        </div>
      </div>
      <div className="tabs">{TABS.map(t => <button key={t} className={tab === t ? 'on' : ''} onClick={() => { setTab(t); if (t === TABS[2] && !pid.startsWith('fy')) setPid('fy' + fyOf(today())) }}>{t}</button>)}</div>
      <div key={tab + who + pid} className="rfade">
        {tab === TABS[0] && <Overview uid={who} from={per.from} to={per.to} prevR={per.prev} />}
        {tab === TABS[1] && <People from={per.from} to={per.to} />}
        {tab === TABS[2] && <Tax uid={who} fy={fy} />}
        {tab === TABS[3] && <Suspense fallback={null}><Growth /></Suspense>}
        {tab === TABS[4] && <Suspense fallback={null}><Trends from={custom ? cf : undefined} to={custom ? ct : undefined} /></Suspense>}
        {tab === TABS[5] && <Suspense fallback={null}><Returns /></Suspense>}
        {tab === TABS[6] && <Suspense fallback={null}><Explorer /></Suspense>}
      </div>
    </div>
  )
}
