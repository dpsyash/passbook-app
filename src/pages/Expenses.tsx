import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, Stat } from '../components/ui'
import RecurringPlans from '../components/Recurring'
import { TxnForm } from './Transactions'
import { useStore } from '../lib/store'
import { useCategories } from '../lib/categories'
import { isFlow, inr, today } from '../lib/utils'

const COLORS = ['#2563eb', '#16a34a', '#dc2626', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d']

export default function Expenses() {
  const { data, members } = useStore()
  const catStore = useCategories()
  const [formKey, setFormKey] = useState(0)
  const [adding, setAdding] = useState(false)
  const [mode, setMode] = useState<'daily' | 'monthly'>('daily')
  const [month, setMonth] = useState(today().slice(0, 7))
  const [user, setUser] = useState('')

  const out = useMemo(() => data.txns.filter(t => isFlow(t) && t.direction === 'out' && (!user || t.userId === user)), [data, user])
  const series = useMemo(() => {
    const m = new Map<string, number>()
    out.filter(t => mode === 'monthly' || t.date.startsWith(month)).forEach(t => {
      const k = mode === 'daily' ? t.date : t.date.slice(0, 7)
      m.set(k, (m.get(k) ?? 0) + t.amount)
    })
    return [...m].map(([k, v]) => ({ k, v })).sort((a, b) => a.k.localeCompare(b.k))
  }, [out, mode, month])
  const cats = useMemo(() => {
    const m = new Map<string, number>()
    out.filter(t => t.date.startsWith(month)).forEach(t => m.set(t.category || t.type, (m.get(t.category || t.type) ?? 0) + t.amount))
    return [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  }, [out, month])
  const total = series.reduce((a, r) => a + r.v, 0)

  return (
    <>
      <Card title="Add expense" actions={<button className="btn primary" onClick={() => setAdding(!adding)}>{adding ? '✕ Close' : '＋ Add expense'}</button>}>
        {!adding && <p className="muted" style={{ margin: 0 }}>Groceries, fuel, bills… — tap “Add expense”.</p>}
        {adding && <>
        <TxnForm key={formKey} onDone={() => { setFormKey(k => k + 1); setAdding(false) }} />
        <p className="muted">Pick the account, amount and category (Groceries, Fuel…). It appears in Transactions, the Passbook and these charts. For regular bills or EMIs use the EMIs &amp; Bills tab.</p>
        </>}
      </Card>
      <RecurringPlans direction="out" type="expense" categories={catStore.list('expense')} title="Recurring expenses / auto-renewals" />
      <Card title="Expenses" actions={
        <div className="row">
          <select value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="daily">Daily</option><option value="monthly">Monthly</option></select>
          <input type="month" value={month} onChange={e => setMonth(e.target.value)} />
          <select value={user} onChange={e => setUser(e.target.value)}><option value="">Everyone</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
        </div>}>
        <div className="stats">
          <Stat label="Total" value={inr(total)} tone="bad" />
          <Stat label={mode === 'daily' ? 'Avg per day' : 'Avg per month'} value={inr(series.length ? total / series.length : 0)} />
          <Stat label="Highest" value={inr(Math.max(0, ...series.map(r => r.v)))} />
        </div>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={series}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="k" /><YAxis /><Tooltip formatter={(v: number) => inr(v)} /><Bar dataKey="v" name="Spent" fill="#dc2626" /></BarChart>
        </ResponsiveContainer>
      </Card>
      <Card title={`Category split — ${month}`}>
        {cats.length === 0 ? <p className="muted">No expenses this month.</p> : (
          <ResponsiveContainer width="100%" height={280}>
            <PieChart><Pie data={cats} dataKey="value" nameKey="name" label>{cats.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={(v: number) => inr(v)} /></PieChart>
          </ResponsiveContainer>)}
      </Card>
    </>
  )
}
