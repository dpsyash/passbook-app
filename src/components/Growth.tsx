import { useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card } from './ui'
import { useAssumptions } from '../lib/assumptions'
import { useStore } from '../lib/store'
import { inr, monthsDiff, today } from '../lib/utils'

interface Item { group: string; userId: string; bankId: string; at: (k: number) => number; put: (k: number) => number }
const HORIZONS: [number, string][] = [[3, '3m'], [6, '6m'], [12, '1y'], [36, '3y'], [60, '5y'], [120, '10y']]

export default function Growth() {
  const { data, members } = useStore()
  const [horizon, setHorizon] = useState(6)
  const asm = useAssumptions()
  const [growth, setGrowth] = useState(() => Number(localStorage.getItem('passbook:growth') ?? 10))
  const [group, setGroup] = useState('')
  const [user, setUser] = useState('')
  const [bank, setBank] = useState('')
  const [view, setView] = useState<'value' | 'compound'>('value')

  const items = useMemo<Item[]>(() => {
    const t0 = today()
    const out: Item[] = []
    data.deposits.filter(d => (d.status ?? 'active') === 'active').forEach(d => {
      const el = monthsDiff(d.startDate, t0)
      const tn = d.tenure ?? Math.max(1, monthsDiff(d.startDate, d.maturityDate))
      const q = 1 + d.rate / 400
      const T = (k: number) => Math.min(el + k, tn)
      const rdCount = (k: number) => Math.min(Math.ceil(T(k)) + (T(k) < tn ? 1 : 0), tn)
      const rd = (k: number) => { let v = 0; for (let i = 0; i < rdCount(k); i++) v += d.monthly * Math.pow(q, (4 * Math.max(0, T(k) - i)) / 12); return v }
      out.push({
        group: d.kind, userId: d.userId, bankId: d.bankId,
        at: k => d.kind === 'FD' ? d.principal * Math.pow(q, (4 * T(k)) / 12) : d.kind === 'RD' ? rd(k) : d.principal * Math.pow(1 + d.rate / 100, T(k) / 12),
        put: k => d.kind === 'RD' ? d.monthly * rdCount(k) : d.principal,
      })
    })
    data.investments.filter(i => (i.status ?? 'active') === 'active').forEach(i =>
      out.push({ group: i.instrument, userId: i.userId, bankId: '', at: k => i.current * Math.pow(1 + (({ EPF: asm.EPF, PPF: asm.PPF, NPS: asm.NPS } as Record<string, number>)[i.instrument] ?? growth) / 100, k / 12), put: () => i.current }))
    return out
  }, [data, growth, asm])

  const groups = [...new Set(items.map(i => i.group))]
  const sel = items.filter(i => (!group || i.group === group) && (!user || i.userId === user) && (!bank || i.bankId === bank))
  const rows = useMemo(() => {
    const step = Math.max(1, Math.ceil(horizon / 24))
    const ks = Array.from({ length: Math.floor(horizon / step) + 1 }, (_, n) => n * step)
    if (ks[ks.length - 1] !== horizon) ks.push(horizon)
    return ks.map(k => {
      const v = Math.round(sel.reduce((s, i) => s + i.at(k), 0))
      const p = Math.round(sel.reduce((s, i) => s + i.put(k), 0))
      return { month: k === 0 ? 'Now' : k % 12 === 0 ? `+${k / 12}y` : `+${k}m`, Value: v, Principal: Math.min(p, v), Interest: Math.max(0, v - p) }
    })
  }, [sel, horizon])
  const a = rows[0].Value, b = rows[rows.length - 1].Value
  const pct = a ? ((b - a) / a) * 100 : 0
  const byGroup = groups.map(g => {
    const s = sel.filter(i => i.group === g)
    const v0 = s.reduce((x, i) => x + i.at(0), 0), v1 = s.reduce((x, i) => x + i.at(horizon), 0)
    return { g, v0, v1 }
  }).filter(r => r.v0 || r.v1)

  return (
    <Card title="Growth & compounding forecast" actions={
      <div className="seg">{HORIZONS.map(([h, l]) => <button key={h} className={horizon === h ? 'on' : ''} onClick={() => setHorizon(h)}>{l}</button>)}</div>}>
      <div className="filters">
        <label>Type<select value={group} onChange={e => setGroup(e.target.value)}><option value="">All (FD, RD, investments…)</option>{groups.map(g => <option key={g}>{g}</option>)}</select></label>
        <label>Person<select value={user} onChange={e => setUser(e.target.value)}><option value="">All</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></label>
        <label>Bank (deposits)<select value={bank} onChange={e => setBank(e.target.value)}><option value="">All</option>{data.banks.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Return on investments %/yr<input type="number" step="0.5" value={growth} onChange={e => { setGrowth(Number(e.target.value)); localStorage.setItem('passbook:growth', e.target.value) }} /></label>
        <label>Graph<select value={view} onChange={e => setView(e.target.value as 'value' | 'compound')}><option value="value">Value over time</option><option value="compound">Compounding (principal vs interest)</option></select></label>
      </div>
      {a === 0 && b === 0 ? <p className="muted">Nothing matches — add investments or FD / RD, or relax the filters.</p> : <>
        <p>Now <b>{inr(a)}</b> → after {HORIZONS.find(h => h[0] === horizon)?.[1]}: <b>{inr(b)}</b> · growth <b className="good">{inr(b - a)} ({pct.toFixed(2)}%)</b></p>
        <ResponsiveContainer width="100%" height={300}>
          {view === 'value' ? (
            <LineChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="month" /><YAxis domain={['auto', 'auto']} /><Tooltip formatter={(v: number) => inr(v)} /><Legend />
              <Line type="monotone" dataKey="Value" stroke="#4f46e5" strokeWidth={3} dot={false} /></LineChart>
          ) : (
            <AreaChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="month" /><YAxis /><Tooltip formatter={(v: number) => inr(v)} /><Legend />
              <Area type="monotone" dataKey="Principal" stackId="1" stroke="#4f46e5" fill="#c7d2fe" />
              <Area type="monotone" dataKey="Interest" stackId="1" stroke="#d97706" fill="#fcd34d" /></AreaChart>
          )}
        </ResponsiveContainer>
        <div className="scroll"><table>
          <thead><tr><th>Type</th><th className="num">Now</th><th className="num">Projected</th><th className="num">Growth</th></tr></thead>
          <tbody>{byGroup.map(r => <tr key={r.g}><td>{r.g}</td><td className="num">{inr(r.v0)}</td><td className="num">{inr(r.v1)}</td>
            <td className="num good">{inr(r.v1 - r.v0)} ({r.v0 ? (((r.v1 - r.v0) / r.v0) * 100).toFixed(2) : '—'}%)</td></tr>)}</tbody>
        </table></div>
        <p className="muted">FD/RD use their own rates, compounded quarterly (RDs keep adding instalments until maturity, then stop growing). Other investments use the assumed return. A projection, not a guarantee.</p></>}
    </Card>
  )
}
