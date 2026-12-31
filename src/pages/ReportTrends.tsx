import { useMemo, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, ComposedChart, Area, AreaChart, BarChart } from 'recharts'
import { Card } from '../components/ui'
import { AssetChips } from '../components/AssetChips'
import { useStore } from '../lib/store'
import { addMonths, inr, signed, today } from '../lib/utils'

const COL = ['#4f46e5', '#10b981', '#f59e0b', '#0ea5e9', '#ec4899', '#8b5cf6', '#14b8a6', '#ef4444', '#64748b', '#84cc16']
const sh = (n: number) => Math.abs(n) >= 1e7 ? `${(n / 1e7).toFixed(1)}Cr` : Math.abs(n) >= 1e5 ? `${(n / 1e5).toFixed(1)}L` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(Math.round(n))
const MODES = ['🏦 By account', '🏛️ By FD / deposit', '💸 Interest coming', '🧾 By EMI'] as const
type Pt = Record<string, number | string>
const mlabel = (m: string) => new Date(m + '-01T00:00:00').toLocaleString('en-IN', { month: 'short', year: '2-digit' })
const monthsFrom = (from: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(from.slice(0, 7) + '-01', i).slice(0, 7))

const chartEl = (shape: string, rows: Pt[], keys: string[], sel: string[], hi: string | null, tip: JSX.Element, names: Record<string, string>) => {
  const grid = <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
  const xa = <XAxis dataKey="label" fontSize={11} interval="preserveStartEnd" minTickGap={24} />
  const ya = <YAxis tickFormatter={sh} fontSize={11} width={46} />
  const act = keys.map((k, i) => ({ k, c: COL[i % COL.length] })).filter(x => sel.includes(x.k))
  const op = (k: string) => hi && hi !== k ? 0.25 : 1
  if (shape.includes('bars')) return <BarChart data={rows}>{grid}{xa}{ya}{tip}{act.map(x => <Bar key={x.k} dataKey={x.k} name={names[x.k]} fill={x.c} stackId={shape === 'Stacked bars' ? 's' : undefined} fillOpacity={op(x.k)} animationDuration={600} />)}</BarChart>
  if (shape.includes('rea')) return <AreaChart data={rows}>{grid}{xa}{ya}{tip}{act.map(x => <Area key={x.k} type="monotone" dataKey={x.k} name={names[x.k]} stroke={x.c} fill={x.c} fillOpacity={hi && hi !== x.k ? 0.08 : 0.3} stackId={shape === 'Stacked area' ? 's' : undefined} strokeWidth={2} animationDuration={600} />)}</AreaChart>
  return <LineChart data={rows}>{grid}{xa}{ya}{tip}{act.map(x => <Line key={x.k} name={names[x.k]} type={shape === 'Step' ? 'stepAfter' : shape === 'Straight line' ? 'linear' : 'monotone'} dataKey={x.k} stroke={x.c} strokeWidth={hi === x.k ? 4 : 2.5} strokeOpacity={op(x.k)} dot={false} connectNulls={false} animationDuration={600} />)}</LineChart>
}

function SeriesChart({ rows, keys, on, names, tip }: { rows: Pt[]; keys: string[]; on?: number; names: Record<string, string>; tip: JSX.Element }) {
  const [sel, setSel] = useState<string[]>(() => keys.slice(0, on ?? keys.length))
  const [hi, setHi] = useState<string | null>(null)
  const [shape, setShape] = useState('Smooth line')
  if (!rows.length) return <p className="muted">Nothing to plot yet.</p>
  const stat = (k: string) => {
    const v = rows.map(r => r[k]).filter((x): x is number => typeof x === 'number')
    const cur = [...rows].reverse().find(r => r.label === mlabel(today().slice(0, 7)) && typeof r[k] === 'number')?.[k] as number | undefined
    return { last: cur ?? v[v.length - 1] ?? 0, max: v.length ? Math.max(...v) : 0, min: v.length ? Math.min(...v) : 0 }
  }
  const tog = (k: string) => setSel(s => s.includes(k) ? s.filter(x => x !== k) : [...s, k])
  return (<>
    <div className="row" style={{ justifyContent: 'flex-end' }}><label className="inline">Shape<select value={shape} onChange={e => setShape(e.target.value)}>{['Smooth line', 'Straight line', 'Step', 'Area', 'Stacked area', 'Bars', 'Stacked bars'].map(x => <option key={x}>{x}</option>)}</select></label></div>
    <div className="chart" key={shape}><ResponsiveContainer width="100%" height={340}>{chartEl(shape, rows, keys, sel, hi, tip, names)}</ResponsiveContainer></div>
    <div className="row" style={{ margin: '8px 0' }}>
      <button className="ghost" onClick={() => setSel(keys)}>Select all</button>
      <button className="ghost" onClick={() => setSel([])}>Clear</button>
      <span className="muted small">{sel.length} of {keys.length} shown</span>
    </div>
    <div className="tablewrap"><table className="stbl"><thead><tr><th></th><th>Name</th><th className="num">Now</th><th className="num">Max</th><th className="num">Min</th></tr></thead><tbody>
      {keys.map((k, i) => { const st = stat(k), on = sel.includes(k); return (
        <tr key={k} className={on ? 'on' : 'off'} onClick={() => tog(k)} onMouseEnter={() => setHi(k)} onMouseLeave={() => setHi(null)} style={{ cursor: 'pointer' }}>
          <td><label className="cb-row"><input type="checkbox" checked={on} onChange={() => tog(k)} onClick={e => e.stopPropagation()} /><i style={{ background: COL[i % COL.length] }} /></label></td>
          <td>{names[k] ?? k}</td><td className="num">{inr(st.last)}</td><td className="num">{inr(st.max)}</td><td className="num">{inr(st.min)}</td></tr>) })}
    </tbody></table></div>
  </>)
}

export default function ReportTrends({ from, to }: { from?: string; to?: string }) {
  const { data } = useStore()
  const [mode, setMode] = useState<(typeof MODES)[number]>(MODES[0])
  const [span, setSpan] = useState(12)
  const [kind, setKind] = useState<string[]>([])
  const now = today().slice(0, 7)

  const accounts = useMemo(() => {
    const n = from && to ? Math.min(60, Math.max(1, (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1)) : span
    const ms = monthsFrom(from && to ? from : addMonths(now + '-01', -(span - 1)), n)
    const accs = data.accounts.filter(a => !a.balHidden && !a.archivedOn && a.type !== 'loan')
    const rows: Pt[] = ms.map(m => ({ label: mlabel(m) }))
    const final = new Map<string, number>()
    accs.forEach(a => {
      const tx = data.txns.filter(t => t.accountId === a.id)
      ms.forEach((m, i) => {
        const end = m + '-31'
        rows[i][a.id] = Math.round(a.opening + tx.filter(t => t.date <= end).reduce((s, t) => s + signed(t), 0))
      })
      final.set(a.id, Math.abs(rows[rows.length - 1][a.id] as number))
    })
    const keep = [...final].sort((a, b) => b[1] - a[1]).map(x => x[0])
    return { rows, keys: keep, on: 8, names: Object.fromEntries(accs.map(a => [a.id, a.name])) }
  }, [data.accounts, data.txns, span, now, from, to])

  const fds = useMemo(() => {
    const deps = data.deposits.filter(d => (d.status ?? 'active') === 'active' && (!kind.length || kind.includes(d.kind)))
    if (!deps.length) return { rows: [] as Pt[], keys: [] as string[], names: {} as Record<string, string> }
    const first = deps.map(d => d.startDate).sort()[0].slice(0, 7)
    const last = deps.map(d => d.maturityDate).sort().reverse()[0].slice(0, 7)
    const n = Math.min(240, Math.max(2, (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(last.slice(5)) - Number(first.slice(5)) + 1))
    const ms = monthsFrom(first + '-01', n)
    const rows: Pt[] = ms.map(m => ({ label: mlabel(m), now: m === now ? 1 : 0 }))
    deps.forEach(d => {
      const s = Date.parse(d.startDate), e = Date.parse(d.maturityDate), base = d.kind === 'RD' ? d.monthly * (d.tenure ?? 0) : d.principal
      ms.forEach((m, i) => {
        const t = Date.parse(m + '-28')
        if (t < s) return
        const f = Math.min(1, (t - s) / Math.max(1, e - s))
        // compound curve between principal and maturity amount
        rows[i][d.id] = Math.round(d.kind === 'RD' ? base * f + (d.maturityAmount - base) * f * f : base * Math.pow(d.maturityAmount / Math.max(1, base), f))
      })
    })
    return { rows, keys: deps.map(d => d.id), names: Object.fromEntries(deps.map(d => [d.id, d.name])) }
  }, [data.deposits, now, kind])

  const interest = useMemo(() => {
    const ms = monthsFrom(now + '-01', 24)
    const rows: Pt[] = ms.map(m => ({ label: mlabel(m), Accrual: 0, Payouts: 0, cum: 0 }))
    data.deposits.filter(d => (d.status ?? 'active') === 'active' && (!kind.length || kind.includes(d.kind))).forEach(d => {
      const base = d.kind === 'RD' ? d.monthly * (d.tenure ?? 0) : d.principal
      const gain = Math.max(0, d.maturityAmount - base)
      const tenureM = Math.max(1, (Date.parse(d.maturityDate) - Date.parse(d.startDate)) / (30.44 * 864e5))
      const hasPay = (d.payouts ?? []).length > 0
      ms.forEach((m, i) => {
        if (m + '-01' > d.maturityDate || m + '-31' < today()) return
        if (!hasPay) rows[i].Accrual = (rows[i].Accrual as number) + gain / tenureM
      })
      ;(d.payouts ?? []).filter(p => !p.paid).forEach(p => { const i = ms.indexOf(p.date.slice(0, 7)); if (i >= 0) rows[i].Payouts = (rows[i].Payouts as number) + p.interest })
    })
    let c = 0
    rows.forEach(r => { r.Accrual = Math.round(r.Accrual as number); c += (r.Accrual as number) + (r.Payouts as number); r.cum = Math.round(c) })
    return rows
  }, [data.deposits, now, kind])

  const emis = useMemo(() => {
    const list = data.emis.filter(e => (e.status ?? 'active') !== 'closed' && e.tenure > 0)
    if (!list.length) return { rows: [] as Pt[], keys: [] as string[], names: {} as Record<string, string> }
    const first = list.map(e => e.startDate).sort()[0].slice(0, 7)
    const n = Math.min(360, Math.max(...list.map(e => (Number(e.startDate.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(e.startDate.slice(5, 7)) - Number(first.slice(5)) + e.tenure)) + 1)
    const ms = monthsFrom(first + '-01', n)
    const rows: Pt[] = ms.map(m => ({ label: mlabel(m) }))
    list.forEach(e => {
      let bal = e.principal
      const si = ms.indexOf(e.startDate.slice(0, 7))
      for (let i = Math.max(0, si); i < ms.length && bal > 0; i++) {
        rows[i][e.id] = Math.round(bal)
        bal = Math.max(0, bal * (1 + e.rate / 1200) - e.monthly)
        if (bal === 0 && i + 1 < ms.length) rows[i + 1][e.id] = 0
      }
    })
    return { rows, keys: list.map(e => e.id), names: Object.fromEntries(list.map(e => [e.id, e.title])) }
  }, [data.emis])

  const tip = <Tooltip formatter={(v: number) => inr(Math.round(v))} contentStyle={{ borderRadius: 10, background: 'var(--tipbg, #fff)', color: 'var(--ink)' }} />
  const lines = (c: { rows: Pt[]; keys: string[]; on?: number; names: Record<string, string> }) => <SeriesChart rows={c.rows} keys={c.keys} on={c.on} names={c.names} tip={tip} />

  return (
    <Card title="Trends" actions={
      <div className="row">
        <label className="inline">View<select value={mode} onChange={e => setMode(e.target.value as typeof mode)}>{MODES.map(m => <option key={m}>{m}</option>)}</select></label>
        {mode === MODES[0] && !from && <label className="inline">Months<select value={span} onChange={e => setSpan(+e.target.value)}>{[6, 12, 24, 36].map(n => <option key={n} value={n}>{n}</option>)}</select></label>}
      </div>}>
      {(mode === MODES[1] || mode === MODES[2]) && <AssetChips only="deposit" value={kind} onChange={setKind} />}
      <div key={mode + kind + (from ?? '') + (to ?? '') + span} className="rfade">
        {mode === MODES[0] && <><p className="muted small">Month-end balance of each account. Tick rows in the table to add or remove lines. Loan accounts are under "By EMI".</p>{lines(accounts)}</>}
        {mode === MODES[1] && <><p className="muted small">How each FD / RD / deposit grows from start to maturity.</p>{lines(fds)}</>}
        {mode === MODES[2] && <>
          <p className="muted small">Interest you will earn over the next 24 months: spread accrual on deposits plus scheduled payouts not yet received.</p>
          <div className="chart"><ResponsiveContainer width="100%" height={340}><ComposedChart data={interest}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="label" fontSize={11} minTickGap={20} /><YAxis yAxisId="a" tickFormatter={sh} fontSize={11} width={44} /><YAxis yAxisId="b" orientation="right" tickFormatter={sh} fontSize={11} width={44} />{tip}<Legend />
            <Bar yAxisId="a" stackId="i" dataKey="Accrual" fill="#10b981" radius={[4, 4, 0, 0]} /><Bar yAxisId="a" stackId="i" dataKey="Payouts" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
            <Line yAxisId="b" type="monotone" dataKey="cum" name="Total so far" stroke="#4f46e5" strokeWidth={2.5} dot={false} /></ComposedChart></ResponsiveContainer></div></>}
        {mode === MODES[3] && <><p className="muted small">Outstanding balance of each EMI falling to zero, from its principal, rate and instalment.</p>{lines(emis)}</>}
      </div>
    </Card>
  )
}
