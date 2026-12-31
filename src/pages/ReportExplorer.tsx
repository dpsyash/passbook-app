import { useMemo, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, FilterBar } from '../components/ui'
import { useStore } from '../lib/store'
import { applyFilters, isFlow, downloadCsv, inr, nameOf, noFilters } from '../lib/utils'

const CHARTS = ['Bars', 'Stacked', 'Horizontal', 'Line', 'Area', 'Pie (out)', 'Donut (in)', 'Radar', 'Net'] as const
const ICON: Record<(typeof CHARTS)[number], string> = { Bars: '📊', Stacked: '🧱', Horizontal: '↔️', Line: '📈', Area: '🏔️', 'Pie (out)': '🥧', 'Donut (in)': '🍩', Radar: '🕸️', Net: '⚖️' }
const COL = ['#4f46e5', '#7c3aed', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#8b5cf6', '#64748b']
type Row = { key: string; incoming: number; outgoing: number; count: number }
const sh = (n: number) => n >= 1e7 ? `${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(n)
function chart(kind: (typeof CHARTS)[number], rows: Row[]) {
  const tip = <Tooltip formatter={(v: number) => inr(v)} contentStyle={{ borderRadius: 10, background: 'var(--tipbg, #fff)', color: 'var(--ink)' }} />
  const grid = <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
  const x = <XAxis dataKey="key" fontSize={11} />, y = <YAxis tickFormatter={sh} fontSize={11} width={40} />
  const data = rows.map(r => ({ ...r, net: r.incoming - r.outgoing }))
  const pieOf = (k: 'incoming' | 'outgoing') => {
    const d = rows.filter(r => r[k] > 0).map(r => ({ name: r.key, value: r[k] }))
    return <PieChart><Pie data={d} dataKey="value" nameKey="name" innerRadius={k === 'incoming' ? 60 : 0} outerRadius={110} paddingAngle={2} label={e => e.name}>{d.map((_, i) => <Cell key={i} fill={COL[i % COL.length]} />)}</Pie>{tip}</PieChart>
  }
  switch (kind) {
    case 'Stacked': return <BarChart data={data}>{grid}{x}{y}{tip}<Legend /><Bar dataKey="incoming" stackId="a" fill="#10b981" /><Bar dataKey="outgoing" stackId="a" fill="#ef4444" /></BarChart>
    case 'Horizontal': return <BarChart data={data} layout="vertical">{grid}<XAxis type="number" tickFormatter={sh} fontSize={11} /><YAxis type="category" dataKey="key" width={80} fontSize={11} />{tip}<Legend /><Bar dataKey="incoming" fill="#10b981" radius={[0, 5, 5, 0]} /><Bar dataKey="outgoing" fill="#ef4444" radius={[0, 5, 5, 0]} /></BarChart>
    case 'Line': return <LineChart data={data}>{grid}{x}{y}{tip}<Legend /><Line type="monotone" dataKey="incoming" stroke="#10b981" strokeWidth={2.5} /><Line type="monotone" dataKey="outgoing" stroke="#ef4444" strokeWidth={2.5} /></LineChart>
    case 'Area': return <AreaChart data={data}>{grid}{x}{y}{tip}<Legend /><Area type="monotone" dataKey="incoming" stroke="#10b981" fill="#10b98155" /><Area type="monotone" dataKey="outgoing" stroke="#ef4444" fill="#ef444455" /></AreaChart>
    case 'Pie (out)': return pieOf('outgoing')
    case 'Donut (in)': return pieOf('incoming')
    case 'Radar': return <RadarChart data={data}><PolarGrid /><PolarAngleAxis dataKey="key" fontSize={11} /><PolarRadiusAxis tickFormatter={sh} fontSize={10} />{tip}<Legend /><Radar dataKey="incoming" stroke="#10b981" fill="#10b981" fillOpacity={.35} /><Radar dataKey="outgoing" stroke="#ef4444" fill="#ef4444" fillOpacity={.35} /></RadarChart>
    case 'Net': return <BarChart data={data}>{grid}{x}{y}{tip}<Bar dataKey="net" name="Net">{data.map((d, i) => <Cell key={i} fill={d.net >= 0 ? '#10b981' : '#ef4444'} />)}</Bar></BarChart>
    default: return <BarChart data={data}>{grid}{x}{y}{tip}<Legend /><Bar dataKey="incoming" fill="#10b981" radius={[5, 5, 0, 0]} /><Bar dataKey="outgoing" fill="#ef4444" radius={[5, 5, 0, 0]} /></BarChart>
  }
}
const DIMS = ['Person', 'Bank', 'Account', 'Type', 'Category', 'Month'] as const

export default function ReportExplorer() {
  const { data, members } = useStore()
  const [f, setF] = useState(noFilters)
  const [kind, setKind] = useState<(typeof CHARTS)[number]>('Bars')
  const [dim, setDim] = useState<(typeof DIMS)[number]>('Person')

  const rows = useMemo(() => {
    const acc = new Map(data.accounts.map(a => [a.id, a]))
    const key = (t: (typeof data.txns)[number]) => ({
      Person: nameOf.user(members, t.userId),
      Bank: nameOf.bank(data.banks, acc.get(t.accountId)?.bankId ?? ''),
      Account: nameOf.account(data.accounts, t.accountId),
      Type: t.type, Category: t.category || '(none)', Month: t.date.slice(0, 7),
    })[dim]
    const m = new Map<string, { key: string; incoming: number; outgoing: number; count: number }>()
    applyFilters(data.txns, f, data.accounts).filter(isFlow).forEach(t => {
      const k = key(t)
      const r = m.get(k) ?? { key: k, incoming: 0, outgoing: 0, count: 0 }
      if (t.direction === 'in') r.incoming += t.amount; else r.outgoing += t.amount
      r.count++
      m.set(k, r)
    })
    return [...m.values()].sort((a, b) => a.key.localeCompare(b.key))
  }, [data, members, f, dim])

  const tot = rows.reduce((a, r) => ({ i: a.i + r.incoming, o: a.o + r.outgoing, c: a.c + r.count }), { i: 0, o: 0, c: 0 })

  return (
    <>
      <Card title="Filters"><FilterBar f={f} set={setF} /></Card>
      <Card title="Report" actions={
        <div className="row">
          <label className="inline">Group by
            <select value={dim} onChange={e => setDim(e.target.value as typeof dim)}>{DIMS.map(d => <option key={d}>{d}</option>)}</select>
          </label>
          <button className="ghost" onClick={() => downloadCsv(`report-by-${dim}.csv`, [[dim, 'Incoming', 'Outgoing', 'Net', 'Count'], ...rows.map(r => [r.key, r.incoming, r.outgoing, r.incoming - r.outgoing, r.count])])}>Export CSV</button>
        </div>}>
        {rows.length > 0 && <>
          <label className="inline" style={{ marginBottom: '.6rem' }}>Chart type
            <select value={kind} onChange={e => setKind(e.target.value as typeof kind)}>{CHARTS.map(c => <option key={c} value={c}>{ICON[c]} {c}</option>)}</select>
          </label>
          <div key={kind + dim} className="rfade"><ResponsiveContainer width="100%" height={300}>{chart(kind, rows)}</ResponsiveContainer></div>
        </>}
        <div className="scroll"><table>
          <thead><tr><th>{dim}</th><th className="num">Incoming</th><th className="num">Outgoing</th><th className="num">Net</th><th className="num">Txns</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.key}><td>{r.key}</td><td className="num good">{inr(r.incoming)}</td><td className="num bad">{inr(r.outgoing)}</td>
              <td className="num">{inr(r.incoming - r.outgoing)}</td><td className="num">{r.count}</td></tr>))}</tbody>
          <tfoot><tr><td>Total</td><td className="num">{inr(tot.i)}</td><td className="num">{inr(tot.o)}</td><td className="num">{inr(tot.i - tot.o)}</td><td className="num">{tot.c}</td></tr></tfoot>
        </table></div>
      </Card>
    </>
  )
}
