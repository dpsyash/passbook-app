import { useMemo, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, ComposedChart } from 'recharts'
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
        rows[i][a.name] = Math.round(a.opening + tx.filter(t => t.date <= end).reduce((s, t) => s + signed(t), 0))
      })
      final.set(a.name, Math.abs(rows[rows.length - 1][a.name] as number))
    })
    const keep = [...final].sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0])
    return { rows, keys: keep }
  }, [data.accounts, data.txns, span, now, from, to])

  const fds = useMemo(() => {
    const deps = data.deposits.filter(d => (d.status ?? 'active') === 'active' && (!kind.length || kind.includes(d.kind)))
    if (!deps.length) return { rows: [] as Pt[], keys: [] as string[] }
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
        rows[i][d.name] = Math.round(d.kind === 'RD' ? base * f + (d.maturityAmount - base) * f * f : base * Math.pow(d.maturityAmount / Math.max(1, base), f))
      })
    })
    return { rows, keys: deps.map(d => d.name) }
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
    if (!list.length) return { rows: [] as Pt[], keys: [] as string[] }
    const first = list.map(e => e.startDate).sort()[0].slice(0, 7)
    const n = Math.min(360, Math.max(...list.map(e => (Number(e.startDate.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(e.startDate.slice(5, 7)) - Number(first.slice(5)) + e.tenure)) + 1)
    const ms = monthsFrom(first + '-01', n)
    const rows: Pt[] = ms.map(m => ({ label: mlabel(m) }))
    list.forEach(e => {
      let bal = e.principal
      const si = ms.indexOf(e.startDate.slice(0, 7))
      for (let i = Math.max(0, si); i < ms.length && bal > 0; i++) {
        rows[i][e.title] = Math.round(bal)
        bal = Math.max(0, bal * (1 + e.rate / 1200) - e.monthly)
        if (bal === 0 && i + 1 < ms.length) rows[i + 1][e.title] = 0
      }
    })
    return { rows, keys: list.map(e => e.title) }
  }, [data.emis])

  const tip = <Tooltip formatter={(v: number) => inr(Math.round(v))} contentStyle={{ borderRadius: 10, background: 'var(--tipbg, #fff)', color: 'var(--ink)' }} />
  const lines = (c: { rows: Pt[]; keys: string[] }) => c.rows.length ? (
    <div className="chart"><ResponsiveContainer width="100%" height={340}><LineChart data={c.rows}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="label" fontSize={11} interval="preserveStartEnd" minTickGap={24} /><YAxis tickFormatter={sh} fontSize={11} width={46} />{tip}<Legend />
      {c.keys.map((k, i) => <Line key={k} type="monotone" dataKey={k} stroke={COL[i % COL.length]} strokeWidth={2.5} dot={false} connectNulls={false} animationDuration={900} />)}</LineChart></ResponsiveContainer></div>
  ) : <p className="muted">Nothing to plot yet.</p>

  return (
    <Card title="Trends" actions={
      <div className="row">
        <label className="inline">View<select value={mode} onChange={e => setMode(e.target.value as typeof mode)}>{MODES.map(m => <option key={m}>{m}</option>)}</select></label>
        {mode === MODES[0] && !from && <label className="inline">Months<select value={span} onChange={e => setSpan(+e.target.value)}>{[6, 12, 24, 36].map(n => <option key={n} value={n}>{n}</option>)}</select></label>}
      </div>}>
      {(mode === MODES[1] || mode === MODES[2]) && <AssetChips only="deposit" value={kind} onChange={setKind} />}
      <div key={mode + kind} className="rfade">
        {mode === MODES[0] && <><p className="muted small">Month-end balance of each account (top 8). Loan accounts are under "By EMI".</p>{lines(accounts)}</>}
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
