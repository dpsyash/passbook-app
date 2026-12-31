import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, FilterBar } from '../components/ui'
import { useStore } from '../lib/store'
import { applyFilters, isFlow, downloadCsv, inr, nameOf, noFilters } from '../lib/utils'

const DIMS = ['Person', 'Bank', 'Account', 'Type', 'Category', 'Month'] as const

export default function ReportExplorer() {
  const { data, members } = useStore()
  const [f, setF] = useState(noFilters)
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
        {rows.length > 0 && (
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="key" /><YAxis /><Tooltip formatter={(v: number) => inr(v)} />
              <Bar dataKey="incoming" fill="#16a34a" /><Bar dataKey="outgoing" fill="#dc2626" /></BarChart>
          </ResponsiveContainer>)}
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
