import { FormEvent, useState } from 'react'
import { Card, DateInput } from './ui'
import AccountPicker, { payable } from './AccountPicker'
import { getState, newId, useAccess, useStore, upsert, upsertTxn, remove, isAdmin } from '../lib/store'
import { useAuth } from '../lib/auth'
import { accLabel, dueAt, FREQS, inr, nameOf, today } from '../lib/utils'
import type { Recurring, TxnType } from '../lib/types'

export const amountOn = (r: Recurring, date: string) => [...r.revisions].filter(v => v.from <= date).sort((a, b) => b.from.localeCompare(a.from))[0]?.amount ?? r.revisions[0]?.amount ?? 0
export const occAmount = (r: Recurring, k: number) => r.overrides?.[k]?.amount ?? amountOn(r, occDate(r, k))
export const occDate = (r: Recurring, k: number) => r.overrides?.[k]?.date ?? dueOf(r, k)
export const dueOf = (r: Recurring, k: number) => dueAt({ startDate: r.startDate, dueDay: 1, billDate: r.startDate, freq: r.freq, every: r.every, paid: 0 }, k)

/** Posts one occurrence. Auto-pays (toAccountId) post a linked pair of legs sharing the source id as transferId. */
export function postRecurringOcc(r: Recurring, k: number, due: string): boolean {
  const amount = occAmount(r, k), note = r.overrides?.[k]?.note ? ' · ' + r.overrides[k].note : ''
  if (!r.toAccountId) return upsertTxn({ id: `rec-${r.id}-${k}`, accountId: r.accountId, userId: r.userId, date: due, amount, direction: r.direction, type: r.type, category: r.category, note: `${r.title} (recurring)${note}`, tags: ['recurring'] })
  const { accounts } = getState().data
  const to = accounts.find(a => a.id === r.toAccountId), from = accounts.find(a => a.id === r.accountId)
  if (!to || !from) return false
  const tid = `rec-${r.id}-${k}`
  const ok = upsertTxn({ id: tid, accountId: from.id, userId: from.userId, date: due, amount, direction: 'out', type: 'transfer', category: 'Auto-pay', note: `${r.title} → ${to.name} (auto-pay)${note}`, tags: ['recurring', 'transfer'], transferId: tid })
  return ok && upsertTxn({ id: `recx-${r.id}-${k}`, accountId: to.id, userId: to.userId, date: due, amount, direction: 'in', type: 'transfer', category: 'Auto-pay', note: `${r.title} ← ${from.name} (auto-pay)${note}`, tags: ['recurring', 'transfer'], transferId: tid })
}

/** Adds every occurrence that has fallen due. Past postings are never touched; only unposted ones use the latest amount. */
export function autoPostRecurring(list: Recurring[]) {
  const t0 = today()
  list.filter(r => r.active && r.accountId).forEach(r => {
    let posted = r.posted
    for (let k = posted; k < 2000; k++) {
      const due = occDate(r, k)
      if (due > t0 || (r.endDate && due > r.endDate)) break
      if (!postRecurringOcc(r, k, due)) break
      posted = k + 1
    }
    if (posted !== r.posted) upsert('recurring', { ...r, posted })
  })
}

export default function RecurringPlans({ direction, type, categories, title }: { direction: 'in' | 'out'; type: TxnType; categories: string[]; title: string }) {
  const { data, members } = useStore()
  const { me } = useAuth()
  const can = useAccess()
  const accounts = data.accounts.filter(a => can(a.id) === 'edit')
  const blank = (): Recurring => ({ id: newId(), userId: me?.uid ?? '', accountId: '', title: '', category: categories[0], direction, type, freq: 'monthly', startDate: today(), active: true, posted: 0, revisions: [{ from: today(), amount: 0 }] })
  const [r, setR] = useState<Recurring>(blank)
  const [formOpen, setFormOpen] = useState(false)
  const [rev, setRev] = useState<Record<string, { amount: string; from: string; note: string }>>({})
  const list = data.recurring.filter(x => x.direction === direction && x.type === type)

  function save(e: FormEvent) {
    e.preventDefault()
    if (!r.accountId || !r.title || !(r.revisions[0].amount > 0)) return
    const acc = data.accounts.find(a => a.id === r.accountId)
    upsert('recurring', { ...r, userId: acc?.userId ?? r.userId, revisions: [{ ...r.revisions[0], from: r.startDate }] })
    setR(blank()); setFormOpen(false)
  }
  function revise(x: Recurring) {
    const v = rev[x.id]
    if (!v || !(Number(v.amount) > 0) || !v.from) return
    upsert('recurring', { ...x, revisions: [...x.revisions.filter(o => o.from !== v.from), { from: v.from, amount: Number(v.amount), note: v.note }].sort((a, b) => a.from.localeCompare(b.from)) })
    setRev({ ...rev, [x.id]: { amount: '', from: today(), note: '' } })
  }

  return (
    <Card title={title} actions={<button className={formOpen ? 'ghost' : ''} onClick={() => { setR(blank()); setFormOpen(!formOpen) }}>{formOpen ? '✕ Close' : '＋ Add'}</button>}>
      {formOpen && <form className="grid-form" onSubmit={save}>
        <label>Name<input value={r.title} placeholder="e.g. Salary — Company" onChange={e => setR({ ...r, title: e.target.value })} required /></label>
        <label>Category<select value={r.category} onChange={e => setR({ ...r, category: e.target.value })}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
        <AccountPicker accounts={accounts.filter(payable)} value={r.accountId} onChange={id => setR({ ...r, accountId: id })} />
        <label>Amount ₹<input type="number" min="0" value={r.revisions[0].amount || ''} onChange={e => setR({ ...r, revisions: [{ ...r.revisions[0], amount: Number(e.target.value) }] })} required /></label>
        <label>First date<DateInput  value={r.startDate} onChange={e => setR({ ...r, startDate: e.target.value })} /></label>
        <label>Repeats<select value={r.freq} onChange={e => setR({ ...r, freq: e.target.value as Recurring['freq'] })}>{FREQS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {r.freq === 'custom' && <label>Every (days)<input type="number" min="1" value={r.every ?? 30} onChange={e => setR({ ...r, every: Number(e.target.value) })} /></label>}
        <label>End date (optional)<DateInput  value={r.endDate ?? ''} onChange={e => setR({ ...r, endDate: e.target.value || undefined })} /></label>
        <div className="row"><button>Add recurring</button></div>
      </form>}
      <p className="muted">Posts automatically into the passbook on each date (while the app is open, including missed dates). Changing the amount adds a revision from a date — transactions already posted never change.</p>
      {list.length === 0 ? <p className="muted">No recurring entries yet.</p> : <div className="emis">{list.map(x => {
        const v = rev[x.id] ?? { amount: '', from: today(), note: '' }
        const acc = data.accounts.find(a => a.id === x.accountId)
        return (
          <div key={x.id} className={`emi ${x.active ? 'good' : 'muted'}`}>
            <div className="row between"><b>{x.title}</b><span className="chip">{FREQS.find(f => f[0] === x.freq)?.[1]}</span></div>
            <div className="muted">{nameOf.user(members, x.userId)} · {acc ? accLabel(acc, data.banks) : '—'}</div>
            <p style={{ margin: '.3rem 0' }}>Now <b>{inr(amountOn(x, today()))}</b> · next <b>{dueOf(x, x.posted)}</b> · {x.posted} posted</p>
            <details><summary>Amount history ({x.revisions.length})</summary>
              <table><tbody>{[...x.revisions].reverse().map(o => <tr key={o.from}><td>from {o.from}</td><td className="num">{inr(o.amount)}</td><td className="muted">{o.note}</td></tr>)}</tbody></table>
            </details>
            <details><summary>✏️ Change amount / manage</summary>
            <div className="row">
              <input type="number" placeholder="New amount" value={v.amount} style={{ width: '8rem' }} onChange={e => setRev({ ...rev, [x.id]: { ...v, amount: e.target.value } })} />
              <DateInput  title="Effective from" value={v.from} onChange={e => setRev({ ...rev, [x.id]: { ...v, from: e.target.value } })} />
              <input placeholder="Note (e.g. hike)" value={v.note} onChange={e => setRev({ ...rev, [x.id]: { ...v, note: e.target.value } })} />
              <button type="button" onClick={() => revise(x)}>Update amount</button>
            </div>
            <div className="row">
              <button className="link" onClick={() => upsert('recurring', { ...x, active: !x.active })}>{x.active ? 'Pause' : 'Resume'}</button>
              {isAdmin() && <button className="link" onClick={() => window.confirm('Delete this recurring entry? Posted transactions stay.') && remove('recurring', x.id)}>Delete</button>}
            </div>
            </details>
          </div>)
      })}</div>}
    </Card>
  )
}
