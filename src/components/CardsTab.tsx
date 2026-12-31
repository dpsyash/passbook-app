import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Card, Stat } from './ui'
import { useAuth } from '../lib/auth'
import { balances, inr, nameOf, today } from '../lib/utils'
import { newId, upsert, useAccess, useStore } from '../lib/store'
import { Account } from '../lib/types'

interface Row { key: string; kind: 'Credit' | 'Debit'; acc: Account; label: string; last4: string; expiry: string; blocked: boolean; closed: boolean; owed: number; limit?: number; dueDay?: number; cardId?: string }

/** All credit and debit cards in one list. `bankId` locks it to one bank. */
export default function CardsTab({ bankId = '', accountId = '' }: { bankId?: string; accountId?: string }) {
  const { data, members } = useStore()
  const { me } = useAuth()
  const can = useAccess()
  const nav = useNavigate()
  const bal = balances(data.accounts, data.txns)
  const [fp, setFp] = useState(''), [fb, setFb] = useState(bankId), [fk, setFk] = useState(''), [fs, setFs] = useState('active'), [fq, setFq] = useState('')
  const [add, setAdd] = useState(false)
  const ctx = data.accounts.find(x => x.id === accountId)
  const isBase = ctx && (ctx.type === 'savings' || ctx.type === 'current')
  const firstParent = (bank: string, user: string) => data.accounts.find(a => (a.type === 'savings' || a.type === 'current') && !a.closedOn && a.bankId === bank && a.userId === user)?.id ?? ''
  const mkBlank = () => {
    const bank = ctx?.bankId || bankId || data.banks[0]?.id || '', user = ctx?.userId || me?.uid || ''
    return { kind: isBase ? 'Debit' : 'Credit', bank, user, parent: isBase ? ctx!.id : firstParent(bank, user), label: '', last4: '', expiry: '', limit: '', owed: '', statementDay: '', dueDay: '', rate: '' }
  }
  const blank = mkBlank()
  const [f, setF] = useState(blank)

  const rows: Row[] = []
  data.accounts.forEach(a => {
    if (a.type === 'credit_card') rows.push({ key: a.id, kind: 'Credit', acc: a, label: a.name, last4: a.last4, expiry: '', blocked: false, closed: !!a.closedOn, owed: Math.abs(bal.get(a.id) ?? 0), limit: a.limit, dueDay: a.dueDay })
    ;(a.debitCards ?? []).forEach(c => rows.push({ key: a.id + c.id, kind: 'Debit', acc: a, label: c.label, last4: c.last4, expiry: c.expiry ?? '', blocked: !!c.blocked, closed: !!a.closedOn, owed: 0, cardId: c.id }))
  })
  const mine = (r: Row) => !accountId || r.acc.id === accountId || !!data.accounts.find(x => x.id === accountId)?.linked?.includes(r.acc.id) || !!r.acc.linked?.includes(accountId)
  const shown = rows.filter(r => mine(r) && (!fp || r.acc.userId === fp) && (!fb || r.acc.bankId === fb) && (!fk || r.kind === fk) &&
    (fs === '' || (fs === 'active' ? !r.closed && !r.blocked : r.closed || r.blocked)) && (!fq || (r.label + r.last4 + r.acc.name).toLowerCase().includes(fq.toLowerCase())))
  const credit = shown.filter(r => r.kind === 'Credit')
  const owed = credit.reduce((s, r) => s + r.owed, 0)
  const limit = credit.reduce((s, r) => s + (r.limit ?? 0), 0)
  const parents = data.accounts.filter(a => (a.type === 'savings' || a.type === 'current') && !a.closedOn && a.bankId === f.bank && a.userId === f.user)

  const save = () => {
    if (!f.bank) { alert('Choose a bank.'); return }
    if (f.last4.length !== 4) { alert('Enter the last 4 digits.'); return }
    if (f.kind === 'Debit') {
      const p = data.accounts.find(a => a.id === f.parent)
      if (!p) { alert('Choose the account this debit card belongs to.'); return }
      upsert('accounts', { ...p, debitCards: [...(p.debitCards ?? []), { id: newId(), label: f.label.trim() || 'Debit card', last4: f.last4, expiry: f.expiry }] })
    } else {
      if (!f.label.trim()) { alert('Enter a card name.'); return }
      upsert('accounts', { id: newId(), userId: f.user, bankId: f.bank, name: f.label.trim(), type: 'credit_card', last4: f.last4, opening: -Math.abs(Number(f.owed) || 0), openedOn: today(), limit: Number(f.limit) || undefined, statementDay: Number(f.statementDay) || undefined, dueDay: Number(f.dueDay) || undefined, rate: f.rate === '' ? undefined : Number(f.rate), linked: f.parent ? [f.parent] : [] })
    }
    setF(mkBlank()); setAdd(false)
  }
  const patchDebit = (r: Row, fn: (c: NonNullable<Account['debitCards']>[number]) => NonNullable<Account['debitCards']>[number] | null) =>
    upsert('accounts', { ...r.acc, debitCards: (r.acc.debitCards ?? []).map(c => c.id === r.cardId ? fn(c) : c).filter(Boolean) as NonNullable<Account['debitCards']> })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  return (
    <>
      <div className="stats">
        <Stat label="Cards" value={String(shown.length)} onClick={() => { setFk(''); setFs('') }} />
        <Stat label="Credit cards" value={String(credit.length)} active={fk === 'Credit'} onClick={() => setFk(fk === 'Credit' ? '' : 'Credit')} />
        <Stat label="Debit cards" value={String(shown.length - credit.length)} active={fk === 'Debit'} onClick={() => setFk(fk === 'Debit' ? '' : 'Debit')} />
        <Stat label="Owed / limit" tone="bad" value={`${inr(owed)} / ${limit ? inr(limit) : '—'}`} />
      </div>
      <Card title="Cards" actions={<button onClick={() => { if (!add) setF(mkBlank()); setAdd(!add) }}>{add ? 'Cancel' : '＋ Add card'}</button>}>
        <div className="filters">
          <input placeholder="Search…" value={fq} onChange={e => setFq(e.target.value)} />
          <select value={fp} onChange={e => setFp(e.target.value)}><option value="">All people</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
          {!bankId && <select value={fb} onChange={e => setFb(e.target.value)}><option value="">All banks</option>{data.banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
          <select value={fk} onChange={e => setFk(e.target.value)}><option value="">Credit & debit</option><option>Credit</option><option>Debit</option></select>
          <select value={fs} onChange={e => setFs(e.target.value)}><option value="active">Active</option><option value="closed">Closed / blocked</option><option value="">All</option></select>
          <button className="ghost" onClick={() => { setFp(''); setFb(bankId); setFk(''); setFs('active'); setFq('') }}>Reset</button>
        </div>
        {add && (
          <div className="grid-form" style={{ margin: '.8rem 0' }}>
            <label>Type<select value={f.kind} onChange={set('kind')}><option>Credit</option><option>Debit</option></select></label>
            <label>Bank<select value={f.bank} disabled={!!bankId} onChange={e => setF({ ...f, bank: e.target.value, parent: firstParent(e.target.value, f.user) })}>{data.banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label>Person<select value={f.user} onChange={e => setF({ ...f, user: e.target.value, parent: firstParent(f.bank, e.target.value) })}>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></label>
            <label>{f.kind === 'Debit' ? 'Linked account (required)' : 'Pay bill from (optional)'}<select value={f.parent} onChange={set('parent')}><option value="">—</option>{parents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label>{f.kind === 'Debit' ? 'Label' : 'Card name'}<input value={f.label} onChange={set('label')} placeholder={f.kind === 'Debit' ? 'Visa Platinum' : 'HDFC Regalia'} /></label>
            <label>Last 4 digits<input maxLength={4} value={f.last4} onChange={e => setF({ ...f, last4: e.target.value.replace(/\D/g, '') })} /></label>
            {f.kind === 'Debit' ? <label>Expiry<input placeholder="MM/YY" value={f.expiry} onChange={set('expiry')} /></label> : <>
              <label>Credit limit ₹<input type="number" value={f.limit} onChange={set('limit')} /></label>
              <label>Currently owed ₹<input type="number" value={f.owed} onChange={set('owed')} /></label>
              <label>Statement day<input type="number" min={1} max={28} value={f.statementDay} onChange={set('statementDay')} /></label>
              <label>Due day<input type="number" min={1} max={28} value={f.dueDay} onChange={set('dueDay')} /></label>
              <label>Interest % p.a.<input type="number" step="0.01" value={f.rate} onChange={set('rate')} /></label></>}
            <div className="row"><button onClick={save}>Save card</button></div>
          </div>)}
        <div className="ccards">{shown.map(r => {
          const pct = r.limit ? Math.min(100, Math.round(r.owed / r.limit * 100)) : 0
          return <div key={r.key} className={`ccard ${r.kind === 'Credit' ? 'cc-credit' : 'cc-debit'}${r.closed || r.blocked ? ' off' : ''}`} onClick={() => nav('/accounts/' + r.acc.id)}>
            <div className="row between"><span className="cc-bank">{nameOf.bank(data.banks, r.acc.bankId)}</span><span className="cc-kind">{r.kind.toUpperCase()}</span></div>
            <div className="cc-chip" />
            <div className="cc-num">•••• •••• •••• {r.last4 || '••••'}</div>
            <div className="row between"><span className="cc-name">{r.label}</span>{r.expiry && <span className="cc-exp">{r.expiry}</span>}</div>
            <div className="cc-owner">{nameOf.user(members, r.acc.userId)}{r.kind === 'Debit' ? ' · ' + r.acc.name : ''}</div>
            {r.kind === 'Credit' && <div className="cc-use"><div className="cc-bar"><i style={{ width: pct + '%' }} /></div><span>{inr(r.owed)} owed{r.limit ? ` of ${inr(r.limit)} (${pct}%)` : ''}</span></div>}
            {(r.closed || r.blocked) && <span className="chip bad cc-st">{r.closed ? 'closed' : 'blocked'}</span>}
            <div className="cc-act" onClick={e => e.stopPropagation()}>
              <Link className="link" to={`/accounts/${r.acc.id}${r.kind === 'Debit' ? '?tab=cards' : ''}`}>Details ↗</Link>
              {accountId && can(r.acc.id) === 'edit' && <details className="more"><summary>⋯ Manage</summary>{can(r.acc.id) === 'edit' && (r.kind === 'Debit' ? <>
                <button className="link" onClick={() => patchDebit(r, c => ({ ...c, blocked: !c.blocked }))}>{r.blocked ? 'Unblock' : 'Block'}</button>
                <button className="link" onClick={() => confirm('Remove this card?') && patchDebit(r, () => null)}>Remove</button></>
                : r.closed ? <button className="link" onClick={() => upsert('accounts', { ...r.acc, closedOn: undefined })}>Reopen</button>
                  : <button className="link" onClick={() => r.owed > 0 ? alert('Clear the outstanding amount before closing.') : confirm(`Close ${r.label}?`) && upsert('accounts', { ...r.acc, closedOn: today() })}>Close</button>)}</details>}
            </div>
          </div>
        })}</div>
        {!shown.length && <p className="muted">No cards match. Press ＋ Add card.</p>}
      </Card>
    </>
  )
}
