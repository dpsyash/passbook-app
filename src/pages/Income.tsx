import PayrollCard from '../components/PayrollCard'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, Stat } from '../components/ui'
import RecurringPlans from '../components/Recurring'
import { TxnForm } from './Transactions'
import { useStore } from '../lib/store'
import { useCategories } from '../lib/categories'
import { isFlow, byTxnDate, inr, nameOf, today } from '../lib/utils'


export default function Income() {
  const { data, members } = useStore()
  const SOURCES = useCategories().list('income')
  const [formKey, setFormKey] = useState(0)
  const [adding, setAdding] = useState(false)
  const [source, setSource] = useState('Salary')
  const [year, setYear] = useState(today().slice(0, 4))
  const [user, setUser] = useState('')

  const inc = useMemo(() => data.txns.filter(t => isFlow(t) && t.direction === 'in' && t.type === 'income' && t.date.startsWith(year) && (!user || t.userId === user)), [data, year, user])
  const months = useMemo(() => {
    const m = new Map<string, number>()
    inc.forEach(t => m.set(t.date.slice(0, 7), (m.get(t.date.slice(0, 7)) ?? 0) + t.amount))
    return [...m].map(([k, v]) => ({ k, v })).sort((a, b) => a.k.localeCompare(b.k))
  }, [inc])
  const bySource = useMemo(() => {
    const m = new Map<string, number>()
    inc.forEach(t => m.set(t.category || 'Other', (m.get(t.category || 'Other') ?? 0) + t.amount))
    return [...m].sort((a, b) => b[1] - a[1])
  }, [inc])
  const byUser = useMemo(() => {
    const m = new Map<string, number>()
    inc.forEach(t => m.set(t.userId, (m.get(t.userId) ?? 0) + t.amount))
    return [...m].sort((a, b) => b[1] - a[1])
  }, [inc])
  const total = inc.reduce((a, t) => a + t.amount, 0)
  const recent = [...inc].sort(byTxnDate).slice(0, 10)

  return (
    <>
      <Card title="Add income" actions={<button className="btn primary" onClick={() => setAdding(!adding)}>{adding ? '✕ Close' : '＋ Add income'}</button>}>
        {!adding && <p className="muted" style={{ margin: 0 }}>Salary, interest, rent and more — tap “Add income”.</p>}
        {adding && <>
        <div className="row" style={{ marginBottom: '.5rem' }}>
          {SOURCES.map(s => <button key={s} type="button" className={source === s ? '' : 'link'} onClick={() => { setSource(s); setFormKey(k => k + 1) }}>{s}</button>)}
        </div>
        <TxnForm key={formKey + source} preset={{ direction: 'in', type: 'income', category: source }} onDone={() => { setFormKey(k => k + 1); setAdding(false) }} />
        <p className="muted">Choose the account that receives the money. It is added to Transactions, the Passbook, Net worth and Reports.</p>
        </>}
      </Card>
      <RecurringPlans direction="in" type="income" categories={SOURCES} title="Recurring income (salary / CTC changes)" />
      <PayrollCard uid={user} />
      <Card title="Income" actions={
        <div className="row">
          <input type="number" value={year} onChange={e => setYear(e.target.value)} style={{ width: '6rem' }} />
          <select value={user} onChange={e => setUser(e.target.value)}><option value="">Everyone</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
        </div>}>
        <div className="stats">
          <Stat label={`Total ${year}`} value={inr(total)} tone="good" />
          <Stat label="Avg per month" value={inr(months.length ? total / months.length : 0)} />
          <Stat label="Entries" value={String(inc.length)} />
        </div>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={months}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="k" /><YAxis /><Tooltip formatter={(v: number) => inr(v)} /><Bar dataKey="v" name="Income" fill="#16a34a" /></BarChart>
        </ResponsiveContainer>
      </Card>
      <Card title="By source and person">
        <div className="two">
          <table><thead><tr><th>Source</th><th className="num">Amount</th></tr></thead><tbody>{bySource.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{inr(v)}</td></tr>)}</tbody></table>
          <table><thead><tr><th>Person</th><th className="num">Amount</th></tr></thead><tbody>{byUser.map(([k, v]) => <tr key={k}><td>{nameOf.user(members, k)}</td><td className="num">{inr(v)}</td></tr>)}</tbody></table>
        </div>
      </Card>
      <Card title="Last 10 income entries">
        <table><thead><tr><th>Date</th><th>Source</th><th>Person</th><th className="num">Amount</th></tr></thead>
          <tbody>{recent.map(t => <tr key={t.id}><td>{t.date}</td><td>{t.category}</td><td>{nameOf.user(members, t.userId)}</td><td className="num">{inr(t.amount)}</td></tr>)}</tbody></table>
      </Card>
    </>
  )
}
