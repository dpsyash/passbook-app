import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, Stat } from '../components/ui'
import Growth from '../components/Growth'
import { useStore } from '../lib/store'
import { isFlow, byTxnDate, balances, inr, nameOf, today } from '../lib/utils'

export default function Dashboard() {
  const { data, members } = useStore()
  const recent = [...data.txns].sort(byTxnDate).slice(0, 10)
  const m = useMemo(() => {
    const month = today().slice(0, 7)
    const flow = data.txns.filter(isFlow)
    const cur = flow.filter(t => t.date.startsWith(month))
    const sum = (ts: typeof cur, f: (t: (typeof cur)[number]) => boolean) =>
      ts.filter(f).reduce((a, t) => a + t.amount, 0)
    const byMonth = new Map<string, { month: string; Incoming: number; Outgoing: number }>()
    flow.forEach(t => {
      const k = t.date.slice(0, 7)
      const r = byMonth.get(k) ?? { month: k, Incoming: 0, Outgoing: 0 }
      if (t.direction === 'in') r.Incoming += t.amount; else r.Outgoing += t.amount
      byMonth.set(k, r)
    })
    const bal = balances(data.accounts, data.txns)
    const net = data.accounts.filter(x => !data.deposits.some(d => d.fdAccountId === x.id)).reduce((a, x) => a + (x.type === 'loan' || x.type === 'credit_card' ? -Math.abs(bal.get(x.id) ?? 0) : bal.get(x.id) ?? 0), 0)
    const invested = data.investments.filter(i => (i.status ?? 'active') === 'active').reduce((a, i) => a + i.current, 0)
    const act = data.deposits.filter(d => (d.status ?? 'active') === 'active')
    const dep = (k: string) => act.filter(d => d.kind === k)
    const put = (d: (typeof act)[number]) => {
      if (d.kind !== 'RD') return d.principal
      const s = new Date(d.startDate), n = new Date()
      return d.monthly * Math.max(0, (n.getFullYear() - s.getFullYear()) * 12 + n.getMonth() - s.getMonth() + 1)
    }
    const fdInvested = dep('FD').reduce((a, d) => a + put(d), 0)
    const rdInvested = dep('RD').reduce((a, d) => a + put(d), 0)
    const otherDep = act.filter(d => d.kind !== 'FD' && d.kind !== 'RD').reduce((a, d) => a + put(d), 0)
    const depMaturity = act.reduce((a, d) => a + (d.maturityAmount || put(d)), 0)
    const emiDue = data.emis.filter(e => e.paid < e.tenure).reduce((a, e) => a + e.monthly, 0)
    return {
      inflow: sum(cur, t => t.direction === 'in'), outflow: sum(cur, t => t.direction === 'out'),
      net, invested, fdInvested, rdInvested, otherDep, depMaturity, emiDue, chart: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-12),
    }
  }, [data])

  return (
    <>
      <div className="stats">
        <Stat label="Net balance (all accounts)" value={inr(m.net)} />
        <Stat label="This month incoming" value={inr(m.inflow)} tone="good" />
        <Stat label="This month outgoing" value={inr(m.outflow)} tone="bad" />
        <Stat label="Investments (current value)" value={inr(m.invested)} />
        <Stat label="FD invested" value={inr(m.fdInvested)} />
        <Stat label="RD invested" value={inr(m.rdInvested)} />
        {m.otherDep > 0 && <Stat label="PPF / other schemes" value={inr(m.otherDep)} />}
        <Stat label="Deposits value at maturity" value={inr(m.depMaturity)} tone="good" />
        <Stat label="Total invested (all)" value={inr(m.invested + m.fdInvested + m.rdInvested + m.otherDep)} />
        <Stat label="Monthly EMIs due" value={inr(m.emiDue)} />
      </div>
      <Card title="Last 10 transactions">
        {recent.length === 0 ? <p className="muted">No transactions yet.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Date</th><th>Person</th><th>Account</th><th>Category</th><th className="num">Amount</th></tr></thead>
            <tbody>{recent.map(r => <tr key={r.id}><td>{r.date}</td><td>{nameOf.user(members, r.userId)}</td><td>{nameOf.account(data.accounts, r.accountId)}</td><td>{r.category || r.type}</td>
              <td className={`num ${r.direction === 'in' ? 'good' : 'bad'}`}>{r.direction === 'in' ? '+' : '−'}{inr(r.amount)}</td></tr>)}</tbody>
          </table></div>)}
      </Card>
      <Growth />
      <Card title="Incoming vs outgoing (last 12 months)">
        {m.chart.length === 0 ? <p className="muted">No transactions yet.</p> : (
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={m.chart}>
              <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="month" /><YAxis /><Tooltip formatter={(v: number) => inr(v)} /><Legend />
              <Bar dataKey="Incoming" fill="#16a34a" /><Bar dataKey="Outgoing" fill="#dc2626" />
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>
    </>
  )
}
