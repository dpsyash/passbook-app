import { FormEvent, useState } from 'react'
import TxnEditor from '../components/TxnEditor'
import AccountPicker, { payable } from '../components/AccountPicker'
import { Card, FilterBar, LimitSelect, DateInput } from '../components/ui'
import { useAuth } from '../lib/auth'
import { useCategories } from '../lib/categories'
import { newId, postTransfer, reverseTxn, upsert, upsertTxn, useAccess, useStore } from '../lib/store'
import { Recurring, Txn, TXN_TYPES } from '../lib/types'
import { isFlow, byTxnDate, stamp, accLabel, applyFilters, FREQS, downloadCsv, inr, nameOf, noFilters, today } from '../lib/utils'

export function TxnForm({ initial, onDone, preset }: { initial?: Txn; onDone: () => void; preset?: Partial<Txn> }) {
  const { data, members } = useStore()
  const cats = useCategories()
  const { me } = useAuth()
  const can = useAccess()
  const writable = data.accounts.filter(a => can(a.id) === 'edit' && !a.closedOn)
  const [t, setT] = useState<Txn>(initial ?? {
    id: newId(), accountId: writable[0]?.id ?? '', userId: me?.uid ?? '', date: today(), amount: 0,
    direction: 'out', type: 'expense', category: '', note: '', tags: [], ...preset,
  })
  const locked = !!initial
  const [rep, setRep] = useState<{ on: boolean; freq: Recurring['freq']; every: number; end: string }>({ on: false, freq: 'monthly', every: 30, end: '' })
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!t.accountId || t.amount <= 0) return
    const acc = data.accounts.find(a => a.id === t.accountId)
    if (rep.on) {
      // the recurring plan posts this and every later occurrence
      upsert('recurring', { id: newId(), userId: acc?.userId ?? t.userId, accountId: t.accountId, title: t.category || t.note || t.type, category: t.category, direction: t.direction, type: t.type, freq: rep.freq, every: rep.freq === 'custom' ? rep.every : undefined, startDate: t.date, endDate: rep.end || undefined, active: true, posted: initial ? 1 : 0, revisions: [{ from: t.date, amount: t.amount }] })
    }
    if (!rep.on || initial) upsertTxn({ ...t, userId: acc?.userId ?? t.userId })
    onDone()
  }
  return (
    <form className="grid-form" onSubmit={submit}>
      <label>Date<DateInput  disabled={locked} value={t.date} onChange={e => setT({ ...t, date: e.target.value })} required /></label>
      {locked ? <label>Account<input disabled value={nameOf.account(data.accounts, t.accountId)} /></label> : <AccountPicker accounts={writable.filter(a => payable(a) && (t.type !== 'investment' || a.type !== 'credit_card'))} value={t.accountId} onChange={id => setT({ ...t, accountId: id })} />}
      <label>Amount ₹<input type="number" step="0.01" min="0" disabled={locked} value={t.amount || ''} onChange={e => setT({ ...t, amount: Number(e.target.value) })} required /></label>
      <label>Flow
        <select disabled={locked} value={t.direction} onChange={e => setT({ ...t, direction: e.target.value as Txn['direction'] })}>
          <option value="out">Outgoing</option><option value="in">Incoming</option>
        </select>
      </label>
      <label>Type
        <select disabled={locked} value={t.type} onChange={e => setT({ ...t, type: e.target.value as Txn['type'] })}>
          {(locked ? [...TXN_TYPES, 'adjustment' as const] : TXN_TYPES).map(x => <option key={x}>{x}</option>)}
        </select>
      </label>
      <label>Category<input value={t.category} onChange={e => setT({ ...t, category: e.target.value })} placeholder="Groceries, Rent, SIP…" list="cat-list" /><datalist id="cat-list">{cats.list(t.direction === 'in' ? 'income' : t.type === 'investment' ? 'saving' : 'expense').map(c => <option key={c} value={c} />)}</datalist></label>
      <label>Note<input value={t.note} onChange={e => setT({ ...t, note: e.target.value })} /></label>
      <label>Tags (comma separated)<input value={t.tags.join(',')} onChange={e => setT({ ...t, tags: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} /></label>
      {locked && <p className="muted" style={{ gridColumn: '1/-1', margin: 0 }}>🔒 Posted entries keep their date, account, amount and type. You can edit the category, note and tags (every edit is logged). To correct an amount, use <b>Reverse</b> and enter a new transaction.</p>}
      {!locked && <>
        <label className="inline"><input type="checkbox" checked={rep.on} onChange={e => setRep({ ...rep, on: e.target.checked })} />Recurring (repeat automatically)</label>
        {rep.on && <>
          <label>Repeats<select value={rep.freq} onChange={e => setRep({ ...rep, freq: e.target.value as Recurring['freq'] })}>{FREQS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {rep.freq === 'custom' && <label>Every (days)<input type="number" min="1" value={rep.every} onChange={e => setRep({ ...rep, every: Number(e.target.value) })} /></label>}
          <label>Until (optional)<DateInput  value={rep.end} onChange={e => setRep({ ...rep, end: e.target.value })} /></label>
        </>}
      </>}
      <div className="row"><button>Save</button><button type="button" className="ghost" onClick={onDone}>Cancel</button></div>
    </form>
  )
}

function TransferForm({ onDone }: { onDone: () => void }) {
  const { data } = useStore()
  const can = useAccess()
  const writable = data.accounts.filter(a => can(a.id) === 'edit' && !a.closedOn)
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [amt, setAmt] = useState(''), [date, setDate] = useState(today()), [note, setNote] = useState('')
  const opt = (id: string) => writable.filter(a => a.id !== id && a.type !== 'loan').map(a => <option key={a.id} value={a.id}>{accLabel(a, data.banks)}</option>)
  return (
    <form className="form" onSubmit={e => { e.preventDefault(); postTransfer(from, to, Number(amt), date, note); onDone() }}>
      <label>From<select required value={from} onChange={e => setFrom(e.target.value)}><option value="">Select…</option>{opt(to)}</select></label>
      <label>To<select required value={to} onChange={e => setTo(e.target.value)}><option value="">Select…</option>{opt(from)}</select></label>
      <label>Amount ₹<input required type="number" step="0.01" min="0.01" value={amt} onChange={e => setAmt(e.target.value)} /></label>
      <label>Date<DateInput  value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>Note<input value={note} onChange={e => setNote(e.target.value)} /></label>
      <p className="muted" style={{ gridColumn: '1/-1', margin: 0 }}>Posts one debit and one credit linked together. It changes both balances but isn't counted as income or spending.</p>
      <button>Transfer</button> <button type="button" className="ghost" onClick={onDone}>Cancel</button>
    </form>
  )
}

export default function Transactions() {
  const { data, members } = useStore()
  const can = useAccess()
  const [f, setF] = useState(noFilters)
  const [limit, setLimit] = useState('10')
  const [editing, setEditing] = useState<Txn | 'new' | null>(null)
  const [xfer, setXfer] = useState(false)
  const [viewId, setViewId] = useState('')
  const rows = applyFilters(data.txns, f, data.accounts).sort(byTxnDate)
  const shown = limit === '0' ? rows : rows.slice(0, Number(limit))
  const totalIn = rows.filter(r => isFlow(r) && r.direction === 'in').reduce((a, r) => a + r.amount, 0)
  const totalOut = rows.filter(r => isFlow(r) && r.direction === 'out').reduce((a, r) => a + r.amount, 0)

  return (
    <>
      <Card title="Filters"><FilterBar f={f} set={setF} /></Card>
      <Card title={`Transactions (showing ${shown.length} of ${rows.length})`} actions={
        <div className="row">
          <LimitSelect value={limit} set={setLimit} />
          <button className="ghost" onClick={() => downloadCsv('transactions.csv', [
            ['Date', 'Person', 'Bank', 'Account', 'Type', 'Category', 'Flow', 'Amount', 'Note', 'Tags'],
            ...rows.map(r => [r.date, nameOf.user(members, r.userId), nameOf.bank(data.banks, data.accounts.find(a => a.id === r.accountId)?.bankId ?? ''), nameOf.account(data.accounts, r.accountId), r.type, r.category, r.direction, r.amount, r.note, r.tags.join(' ')]),
          ])}>Export CSV</button>
          <button className="ghost" onClick={() => setXfer(true)} disabled={data.accounts.filter(a => can(a.id) === 'edit' && !a.closedOn).length < 2}>⇄ Transfer</button>
          <button onClick={() => setEditing('new')} disabled={!data.accounts.some(a => can(a.id) === 'edit')}>+ Add</button>
        </div>}>
        {!data.accounts.length && <p className="muted">Add an account first.</p>}
        {xfer && <TransferForm onDone={() => setXfer(false)} />}
        {editing && <TxnForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}
        <p className="muted" style={{ margin: 0 }}>Totals exclude reversed pairs, adjustments and transfers.</p>
        <p>Incoming <b className="good">{inr(totalIn)}</b> · Outgoing <b className="bad">{inr(totalOut)}</b> · Net <b>{inr(totalIn - totalOut)}</b></p>
        {viewId && <TxnEditor id={viewId} onClose={() => setViewId('')} />}
        <div className="scroll"><table>
          <thead><tr><th>Date</th><th>Person</th><th>Account</th><th>Type</th><th>Category</th><th>Note</th><th className="num">Amount</th><th /></tr></thead>
          <tbody>{shown.map(r => (
            <tr key={r.id} className="clickable" onClick={() => setViewId(r.id)} style={r.reversedBy ? { opacity: .55, textDecoration: 'line-through' } : undefined}>
              <td>{r.date}{(r.createdAt || r.updatedAt) && <div className="muted" style={{ fontSize: '.7rem' }} title="Transaction date is when it happened; entered / edited times are when it was recorded in the app">entered {stamp(r.createdAt)}{r.updatedAt && r.updatedAt !== r.createdAt ? ` · edited ${stamp(r.updatedAt)}` : ''}</div>}</td><td>{nameOf.user(members, r.userId)}</td><td>{nameOf.account(data.accounts, r.accountId)}</td>
              <td>{r.type}</td><td>{r.category}</td><td>{r.note}{r.reversedBy && <span className="chip bad">reversed</span>}{r.reversalOf && <span className="chip">reversal</span>}{r.tags.includes('adjustment') && <span className="chip">adjustment</span>}{r.tags.includes('recurring') && <span className="chip" title="Posted by a recurring entry">🔁</span>}</td>
              <td className={`num ${r.direction === 'in' ? 'good' : 'bad'}`}>{r.direction === 'in' ? '+' : '−'}{inr(r.amount)}</td>
              <td className="row" onClick={e => e.stopPropagation()}>{can(r.accountId) === 'edit' ? (<><button className="link" onClick={() => setViewId(r.id)}>Edit</button>
                {!r.reversedBy && !r.reversalOf && !r.tags.includes('adjustment') && <button className="link" onClick={() => { const why = window.prompt('Reason for reversing this entry?'); if (why) reverseTxn(r.id, why) }}>Reverse</button>}</>) : <span className="muted">read only</span>}</td>
            </tr>))}</tbody>
        </table></div>
      </Card>
    </>
  )
}
