import { useEffect, useState } from 'react'
import { DateInput } from './ui'
import { useCategories } from '../lib/categories'
import { useAuth } from '../lib/auth'
import { canEditEntries, monitorLevel } from '../lib/access'
import { editTxn, monitorsOf, reverseTxn, useAccess, useStore } from '../lib/store'
import { Txn, TXN_TYPES } from '../lib/types'
import { accLabel, inr, nameOf, stamp } from '../lib/utils'

/** Click-to-edit dialog for any transaction. Respects account access, owner/admin rules, and reversals. */
export default function TxnEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const { me } = useAuth()
  const { data, members } = useStore()
  const can = useAccess()
  const cats = useCategories()
  const tx = data.txns.find(x => x.id === id)
  const [t, setT] = useState<Txn | null>(tx ?? null)
  useEffect(() => { setT(tx ?? null) }, [tx?.id, tx?.updatedAt])
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  if (!tx || !t) return null

  const acc = data.accounts.find(a => a.id === tx.accountId)
  const sealed = !!tx.reversedBy || !!tx.reversalOf
  const closed = !!acc?.closedOn
  const entryEdit = !!acc && can(tx.accountId) === 'edit' && canEditEntries(acc, me?.uid ?? '', me?.role ?? 'member', monitorsOf(data))
  const writable = entryEdit && !sealed && !closed
  const canReverse = can(tx.accountId) === 'edit' && !sealed && !closed && !tx.tags.includes('adjustment')
  const why = !acc ? '' : sealed ? 'Reversed entries are locked.' : closed ? 'This account is closed.'
 : can(tx.accountId) !== 'edit' ? 'You have view-only access to this account.'
    : !entryEdit ? 'You can add entries here, but changing them needs “Edit + transactions” access from the account owner.' : ''
  const dirty = (['date', 'amount', 'direction', 'type', 'category', 'note'] as const).some(k => t[k] !== tx[k]) || t.tags.join(',') !== tx.tags.join(',')
  const types = TXN_TYPES.includes(t.type) ? TXN_TYPES : [...TXN_TYPES, t.type]

  return (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-label="Transaction">
        <div className="modal-head">
          <div><h3>{t.direction === 'in' ? '+' : '−'}{inr(tx.amount)} · {tx.category || tx.type}</h3>
            <small>{acc ? accLabel(acc, data.banks) : '—'} · {nameOf.user(members, tx.userId)}</small></div>
          <button className="ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">
          {why && <p className="muted" style={{ margin: 0 }}>🔒 {why}</p>}
          <div className="grid-form">
            <label>Date<DateInput disabled={!writable} value={t.date} onChange={e => setT({ ...t, date: e.target.value })} /></label>
            <label>Amount ₹<input type="number" step="0.01" min="0" disabled={!writable} value={t.amount || ''} onChange={e => setT({ ...t, amount: Number(e.target.value) })} /></label>
            <label>Flow<select disabled={!writable} value={t.direction} onChange={e => setT({ ...t, direction: e.target.value as Txn['direction'] })}><option value="out">Outgoing</option><option value="in">Incoming</option></select></label>
            <label>Type<select disabled={!writable} value={t.type} onChange={e => setT({ ...t, type: e.target.value as Txn['type'] })}>{types.map(x => <option key={x}>{x}</option>)}</select></label>
            <label>Category<input disabled={!writable} value={t.category} list="txe-cats" onChange={e => setT({ ...t, category: e.target.value })} /></label>
            <datalist id="txe-cats">{cats.list(t.direction === 'in' ? 'income' : 'expense').map(c => <option key={c} value={c} />)}</datalist>
            <label>Note<input disabled={!writable} value={t.note} onChange={e => setT({ ...t, note: e.target.value })} /></label>
            <label>Tags (comma separated)<input disabled={!writable} value={t.tags.join(',')} onChange={e => setT({ ...t, tags: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} /></label>
          </div>
          {tx.transferId && <p className="muted" style={{ margin: 0 }}>Linked entry: changing date or amount also updates the other side.</p>}
          <p className="muted" style={{ margin: 0, fontSize: '.8rem' }}>
            Recorded {stamp(tx.createdAt) || '—'}{tx.updatedAt && tx.updatedAt !== tx.createdAt ? ` · last edited ${stamp(tx.updatedAt)}` : ''}
            {tx.reversedBy && ' · reversed'}{tx.reversalOf && ' · is a reversal'}
          </p>
          <div className="row">
            <button disabled={!writable || !dirty || !(t.amount > 0)} onClick={() => { if (editTxn(t)) onClose() }}>Save changes</button>
            <button className="ghost" disabled={!canReverse} title="Posts an opposite entry; the original is kept" onClick={() => { const r = window.prompt('Reason for reversing this entry?'); if (r) { reverseTxn(tx.id, r); onClose() } }}>↩ Reverse</button>
            <button className="ghost" onClick={onClose}>Cancel</button>
          </div>
          <details><summary>Change history ({(tx.log ?? []).length})</summary>
            {(tx.log ?? []).length === 0 ? <p className="muted">No changes since it was posted.</p> : (
              <div className="scroll"><table data-nosort><thead><tr><th>When</th><th>Field</th><th>From</th><th>To</th></tr></thead>
                <tbody>{[...(tx.log ?? [])].reverse().map((l, i) => <tr key={i}><td>{stamp(l.at)}</td><td>{l.field}</td><td className="df-old">{l.from || '—'}</td><td className="df-new">{l.to || '—'}</td></tr>)}</tbody></table></div>)}
          </details>
        </div>
      </div>
    </div>
  )
}
