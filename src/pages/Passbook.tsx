import TxnEditor from '../components/TxnEditor'
import { useMemo, useState } from 'react'
import { Card, FilterBar, LimitSelect, Stat } from '../components/ui'
import { useStore } from '../lib/store'
import { byTxnDateAsc, accLabel, applyFilters, balances, downloadCsv, inr, nameOf, noFilters, signed } from '../lib/utils'

type View = 'account' | 'user' | 'bank' | 'all'

export default function Passbook() {
  const { data, members } = useStore()
  const [view, setView] = useState<View>('account')
  const [sel, setSel] = useState('')
  const [editId, setEditId] = useState('')
  const [f, setF] = useState(noFilters)
  const [limit, setLimit] = useState('10')

  const bal = useMemo(() => balances(data.accounts, data.txns), [data])
  const accById = useMemo(() => new Map(data.accounts.map(a => [a.id, a])), [data])

  const groups = useMemo(() => {
    const key = (a: (typeof data.accounts)[number]) =>
      view === 'user' ? a.userId : view === 'bank' ? a.bankId : view === 'account' ? a.id : 'all'
    const label = (k: string) =>
      view === 'user' ? nameOf.user(members, k) : view === 'bank' ? nameOf.bank(data.banks, k)
        : view === 'account' ? (accById.get(k) ? accLabel(accById.get(k)!, data.banks) : '—') : 'Everything'
    const m = new Map<string, { id: string; label: string; ids: string[]; balance: number }>()
    const used = new Set(data.txns.map(t => t.accountId))
    data.accounts.forEach(a => {
      if (!used.has(a.id)) return
      const k = key(a)
      const g = m.get(k) ?? { id: k, label: label(k), ids: [], balance: 0 }
      g.ids.push(a.id); g.balance += bal.get(a.id) ?? 0
      m.set(k, g)
    })
    return [...m.values()]
  }, [data, members, view, bal])

  const group = groups.find(g => g.id === sel) ?? groups[0]
  if (!group) return <Card title="Passbook"><p className="muted">Add an account to see its passbook.</p></Card>

  const opening = group.ids.reduce((a, id) => a + (accById.get(id)?.opening ?? 0), 0)
  const all = data.txns.filter(t => group.ids.includes(t.accountId))
    .sort(byTxnDateAsc)
  let run = opening
  const withBal = all.map(t => ({ t, balance: (run += signed(t)) }))
  const visibleIds = new Set(applyFilters(all, f, data.accounts).map(t => t.id))
  const rows = withBal.filter(r => visibleIds.has(r.t.id))
  const credits = rows.filter(r => r.t.direction === 'in').reduce((a, r) => a + r.t.amount, 0)
  const debits = rows.filter(r => r.t.direction === 'out').reduce((a, r) => a + r.t.amount, 0)
  const largest = rows.reduce((a, r) => (r.t.amount > a ? r.t.amount : a), 0)

  return (
    <>
      {editId && <TxnEditor id={editId} onClose={() => setEditId('')} />}
      <div className="stats">
        {groups.map(g => (
          <button key={g.id} className={`stat pick ${g.id === group.id ? 'on' : ''}`} onClick={() => setSel(g.id)}>
            <span>{g.label}</span><b>{inr(g.balance)}</b><span>{g.ids.length} account(s)</span>
          </button>))}
      </div>
      <Card title="Passbook" actions={
        <div className="row">
          <LimitSelect value={limit} set={setLimit} />
          <select value={view} onChange={e => { setView(e.target.value as View); setSel('') }}>
            <option value="account">By account</option><option value="user">By user</option>
            <option value="bank">By bank</option><option value="all">All accounts</option>
          </select>
          <button className="ghost" onClick={() => downloadCsv(`passbook-${group.label}.csv`, [
            ['Date', 'Person', 'Bank', 'Account', 'Particulars', 'Debit', 'Credit', 'Balance'],
            ...rows.map(({ t, balance }) => {
              const a = accById.get(t.accountId)
              return [t.date, nameOf.user(members, t.userId), nameOf.bank(data.banks, a?.bankId ?? ''), a?.name ?? '', [t.type, t.category, t.note].filter(Boolean).join(' · '), t.direction === 'out' ? t.amount : '', t.direction === 'in' ? t.amount : '', balance]
            }),
          ])}>Export CSV</button>
          <button className="ghost" onClick={() => window.print()}>Print</button>
        </div>}>
        <FilterBar f={f} set={setF} />
        <div className="stats" style={{ marginTop: '.75rem' }}>
          <Stat label="Opening balance" value={inr(opening)} />
          <Stat label="Total credits" value={inr(credits)} tone="good" active={f.direction === 'in'} onClick={() => setF({ ...f, direction: f.direction === 'in' ? '' : 'in' })} />
          <Stat label="Total debits" value={inr(debits)} tone="bad" active={f.direction === 'out'} onClick={() => setF({ ...f, direction: f.direction === 'out' ? '' : 'out' })} />
          <Stat label="Closing balance" value={inr(run)} />
          <Stat label="Entries / largest" value={`${rows.length} / ${inr(largest)}`} onClick={() => setF(noFilters)} />
        </div>
        <div className="scroll"><table>
          <thead><tr><th>Date</th><th>Person</th><th>Bank</th><th>Account</th><th>Particulars</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead>
          <tbody>
            <tr><td /><td /><td /><td /><td>{limit !== '0' && rows.length > Number(limit) ? `… ${rows.length - Number(limit)} earlier entries hidden (pick All)` : 'Opening balance'}</td><td /><td /><td className="num">{inr(opening)}</td></tr>
            {(limit === '0' ? rows : rows.slice(-Number(limit))).map(({ t, balance }) => {
              const a = accById.get(t.accountId)
              return (
                <tr key={t.id} className="clickable" onClick={() => setEditId(t.id)}>
                  <td>{t.date}</td><td>{nameOf.user(members, t.userId)}</td><td>{nameOf.bank(data.banks, a?.bankId ?? '')}</td><td>{a?.name}</td>
                  <td>{[t.type, t.category, t.note].filter(Boolean).join(' · ')}</td>
                  <td className="num bad">{t.direction === 'out' ? inr(t.amount) : ''}</td>
                  <td className="num good">{t.direction === 'in' ? inr(t.amount) : ''}</td>
                  <td className="num">{a?.balHidden ? '🔒' : inr(balance)}</td>
                </tr>)
            })}
          </tbody>
          <tfoot><tr><td colSpan={5}>Totals (filtered)</td><td className="num">{inr(debits)}</td><td className="num">{inr(credits)}</td><td className="num">{inr(run)}</td></tr></tfoot>
        </table></div>
      </Card>
    </>
  )
}
