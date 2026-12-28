import { FormEvent, useState } from 'react'
import AccountPicker from '../components/AccountPicker'
import { Card, Stat } from '../components/ui'
import { useAuth } from '../lib/auth'
import { newId, postTransfer, reverseTxn, upsert, upsertTxn, useStore } from '../lib/store'
import { Account } from '../lib/types'
import { dueOf } from '../components/Recurring'
import { addMonths, balances, dueAt, emiFor, FREQS, inr, nameOf, today } from '../lib/utils'

const day = (d?: number) => String(Math.min(Math.max(d ?? 1, 1), 28)).padStart(2, '0')
/** Next occurrence (today or later) of a day-of-month. */
function nextDay(d?: number) {
  if (!d) return ''
  const t = today()
  const c = `${t.slice(0, 7)}-${day(d)}`
  return c >= t ? c : addMonths(c, 1)
}
const daysTo = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today())) / 864e5)
const tone = (n: number) => (n <= 3 ? 'bad' : n <= 7 ? 'warn' : '')

export default function Cards() {
  const { data, members } = useStore()
  const { me } = useAuth()
  const bal = balances(data.accounts, data.txns)
  const cards = data.accounts.filter(a => a.type === 'credit_card' && !a.closedOn)
  const savings = data.accounts.filter(a => (a.type === 'savings' || a.type === 'current') && !a.closedOn)
  const [f, setF] = useState({ id: '', name: '', userId: me?.uid ?? '', bankId: data.banks[0]?.id ?? '', last4: '', limit: 0, statementDay: 1, dueDay: 20, owed: 0 })
  const [tab, setTab] = useState<'credit' | 'debit' | 'upcoming'>('credit')
  const [showForm, setShowForm] = useState(false)
  const [pane, setPane] = useState<'history' | 'add' | 'pay' | 'details'>('history')
  const [hist, setHist] = useState(25)
  const [open, setOpen] = useState<string>('')
  const [pay, setPay] = useState({ from: '', amount: 0 })
  const [editId, setEditId] = useState('')
  const [plan, setPlan] = useState({ mode: 'once' as 'once' | 'emi' | 'recurring', months: 6, rate: 0, freq: 'monthly' as (typeof FREQS)[number][0], every: 30 })
  const [sp, setSp] = useState({ dir: 'out' as 'in' | 'out', amount: 0, category: 'Shopping', note: '', date: today() })
  const [dc, setDc] = useState({ accountId: '', label: '', last4: '', expiry: '' })

  function save(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim() || !f.bankId) { alert('Enter a card name and pick a bank.'); return }
    const old = data.accounts.find(a => a.id === f.id)
    const a: Account = { ...(old ?? { id: newId(), opening: -Math.abs(f.owed), openedOn: today() }), userId: f.userId, bankId: f.bankId, name: f.name.trim(), type: 'credit_card', last4: f.last4, limit: f.limit, statementDay: f.statementDay, dueDay: f.dueDay }
    upsert('accounts', a)
    setF({ ...f, id: '', name: '', last4: '', limit: 0, owed: 0 }); setShowForm(false)
  }
  const edit = (a: Account) => { setF({ id: a.id, name: a.name, userId: a.userId, bankId: a.bankId, last4: a.last4, limit: a.limit ?? 0, statementDay: a.statementDay ?? 1, dueDay: a.dueDay ?? 20, owed: 0 }); setShowForm(true); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  function spend(a: Account) {
    if (sp.amount <= 0) { alert('Enter an amount above zero.'); return }
    if (a.limit && Math.abs(Math.min(bal.get(a.id) ?? 0, 0)) + sp.amount > a.limit && !confirm('This goes over the card limit. Add anyway?')) return
    if (!editId && sp.dir === 'out' && plan.mode === 'emi') {
      if (plan.months < 2) { alert('EMI needs at least 2 months.'); return }
      const monthly = Math.round(emiFor(sp.amount, plan.rate, plan.months))
      const first = addMonths(sp.date, 1)
      upsert('emis', { id: newId(), userId: a.userId, accountId: a.id, title: `${sp.note || sp.category} (card EMI)`, principal: sp.amount, rate: plan.rate, tenure: plan.months, monthly, dueDay: Number(first.slice(8)), startDate: first, paid: 0, auto: true, status: 'active' })
      setSp({ ...sp, amount: 0, note: '' })
      return
    }
    if (!editId && sp.dir === 'out' && plan.mode === 'recurring') {
      if (!upsertTxn({ id: newId(), accountId: a.id, userId: a.userId, date: sp.date, amount: sp.amount, direction: 'out', type: 'expense', category: sp.category, note: sp.note, tags: ['card'] })) return
      upsert('recurring', { id: newId(), userId: a.userId, accountId: a.id, title: sp.note || sp.category, category: sp.category, direction: 'out', type: 'expense', freq: plan.freq, every: plan.freq === 'custom' ? plan.every : undefined, startDate: sp.date, active: true, posted: 1, revisions: [{ from: sp.date, amount: sp.amount }] })
      setSp({ ...sp, amount: 0, note: '' })
      return
    }
    const ok = upsertTxn({ id: newId(), accountId: a.id, userId: a.userId, date: sp.date, amount: sp.amount, direction: sp.dir, type: sp.dir === 'out' ? 'expense' : 'income', category: sp.dir === 'out' ? sp.category : 'Refund / cashback', note: sp.note, tags: ['card'] })
    if (ok) {
      if (editId) reverseTxn(editId, 'Edited')
      setEditId(''); setSp({ ...sp, amount: 0, note: '' })
    }
  }
  function payBill(a: Account) {
    if (!pay.from || pay.amount <= 0) { alert('Pick the account to pay from and an amount.'); return }
    if (postTransfer(pay.from, a.id, pay.amount, today(), `Card bill: ${a.name}`)) setPay({ from: '', amount: 0 })
  }
  function addDebit() {
    const a = data.accounts.find(x => x.id === dc.accountId)
    if (!a || !dc.label.trim()) { alert('Pick a savings account and name the card.'); return }
    upsert('accounts', { ...a, debitCards: [...(a.debitCards ?? []), { id: newId(), label: dc.label.trim(), last4: dc.last4, expiry: dc.expiry }] })
    setDc({ ...dc, label: '', last4: '', expiry: '' })
  }
  const setDebit = (a: Account, id: string, fn: (c: NonNullable<Account['debitCards']>[number]) => NonNullable<Account['debitCards']>[number] | null) =>
    upsert('accounts', { ...a, debitCards: (a.debitCards ?? []).map(c => c.id === id ? fn(c) : c).filter(Boolean) as NonNullable<Account['debitCards']> })

  const owedOf = (a: Account) => Math.abs(Math.min(bal.get(a.id) ?? 0, 0))
  const totalOwed = cards.reduce((s, a) => s + owedOf(a), 0)
  const totalLimit = cards.reduce((s, a) => s + (a.limit ?? 0), 0)

  type Up = { date: string; what: string; amount: number; kind: string }
  const upcoming: Up[] = []
  cards.forEach(a => { const d = nextDay(a.dueDay); if (d) upcoming.push({ date: d, what: `${a.name} bill due`, amount: owedOf(a), kind: 'Card' }) })
  data.emis.filter(e => (e.status ?? 'active') === 'active' && e.paid < e.tenure).forEach(e => upcoming.push({ date: e.nextDue ?? dueAt(e, e.paid), what: e.title, amount: e.monthly, kind: e.loanAccountId ? 'EMI' : 'Bill' }))
  data.recurring.filter(r => r.active && r.direction === 'out').forEach(r => { const d = dueOf(r, r.posted); if (!r.endDate || d <= r.endDate) upcoming.push({ date: d, what: r.title, amount: r.revisions[r.revisions.length - 1]?.amount ?? 0, kind: 'Recurring' }) })
  upcoming.sort((a, b) => a.date.localeCompare(b.date))

  const sel = cards.find(c => c.id === open) ?? cards[0]
  const tile = (a: Account, big: boolean) => {
    const owed = owedOf(a), lim = a.limit ?? 0, used = lim ? Math.min(100, Math.round((owed / lim) * 100)) : 0
    const st = nextDay(a.statementDay), due = nextDay(a.dueDay)
    return (
      <div key={a.id} onClick={() => { setOpen(a.id); setPane('history') }} style={{ cursor: 'pointer', background: 'linear-gradient(135deg,#1e293b,#4f46e5)', color: '#fff', borderRadius: 16, padding: '1.1rem 1.3rem', boxShadow: sel?.id === a.id ? '0 0 0 3px #818cf8, 0 6px 18px #0003' : '0 4px 14px #0002', minWidth: 280, flex: big ? '1 1 380px' : '1 1 280px', maxWidth: 440 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', opacity: .85, fontSize: '.85rem' }}><span>{a.name}</span><span>{nameOf.bank(data.banks, a.bankId)}</span></div>
        <div style={{ fontSize: '1rem', letterSpacing: 2, margin: '.5rem 0' }}>•••• •••• •••• {a.last4 || '••••'}</div>
        <div style={{ opacity: .8, fontSize: '.75rem' }}>Outstanding</div>
        <div style={{ fontSize: '1.7rem', fontWeight: 700 }}>{inr(owed)}</div>
        {lim > 0 && <div style={{ background: '#ffffff40', borderRadius: 6, height: 6, margin: '.4rem 0' }}><div style={{ width: `${used}%`, background: used > 70 ? '#f87171' : '#4ade80', height: 6, borderRadius: 6 }} /></div>}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.8rem' }}><span>Available {lim ? inr(Math.max(0, lim - owed)) : '—'}</span><span>Limit {lim ? inr(lim) : '—'}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.78rem', marginTop: '.5rem', opacity: .9 }}><span>Stmt {st ? `${st.slice(5)} · ${daysTo(st)}d` : '—'}</span><span>Due {due ? `${due.slice(5)} · ${daysTo(due)}d` : '—'}</span></div>
        <div style={{ fontSize: '.75rem', marginTop: '.3rem', opacity: .75 }}>{nameOf.user(members, a.userId)}</div>
        <div style={{ display: 'flex', gap: '.4rem', marginTop: '.7rem', flexWrap: 'wrap' }} onClick={e => e.stopPropagation()}>
          {([['add', '＋ Spend'], ['pay', '💸 Pay'], ['history', '🧾 History'], ['details', '⚙ Manage']] as const).map(([k, l]) => (
            <button key={k} className="btn" style={{ padding: '.25rem .6rem', fontSize: '.8rem', background: '#ffffff26', color: '#fff', border: '1px solid #ffffff55' }} onClick={() => { setOpen(a.id); setPane(k) }}>{l}</button>
          ))}
        </div>
      </div>
    )
  }
  const field = { display: 'flex', flexWrap: 'wrap' as const, gap: '.8rem', alignItems: 'end' }
  const owedSel = sel ? owedOf(sel) : 0
  const txs = sel ? data.txns.filter(t => t.accountId === sel.id).sort((x, y) => y.date.localeCompare(x.date) || (y.createdAt ?? '').localeCompare(x.createdAt ?? '')).slice(0, hist) : []

  return (
    <>
      <div className="stats">
        <Stat label="Credit cards" value={String(cards.length)} />
        <Stat label="Total outstanding" value={inr(totalOwed)} tone={totalOwed ? 'bad' : undefined} />
        <Stat label="Total limit" value={inr(totalLimit)} />
        <Stat label="Available credit" value={inr(Math.max(0, totalLimit - totalOwed))} tone="good" />
      </div>

      <div className="tabs">
        {([['credit', '💳 Credit cards'], ['debit', '🏧 Debit cards'], ['upcoming', '📅 Upcoming payments']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'credit' && (
        <>
          <div className="row between" style={{ marginBottom: '.8rem' }}>
            <span className="muted">{cards.length ? 'Tap a card to see its history and actions.' : 'No credit cards yet.'}</span>
            <button className="btn primary" onClick={() => { setF({ ...f, id: '', name: '', last4: '', limit: 0, owed: 0 }); setShowForm(!showForm) }}>{showForm && !f.id ? '✕ Close' : '＋ Add credit card'}</button>
          </div>
          {showForm && (
            <Card title={f.id ? 'Edit credit card' : 'Add credit card'}>
              <form onSubmit={save} style={field}>
                <label>Card name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="e.g. HDFC Regalia" /></label>
                <label>Owner<select value={f.userId} onChange={e => setF({ ...f, userId: e.target.value })}>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></label>
                <label>Bank<select value={f.bankId} onChange={e => setF({ ...f, bankId: e.target.value })}>{data.banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
                <label>Last 4 digits<input maxLength={4} style={{ width: 90 }} value={f.last4} onChange={e => setF({ ...f, last4: e.target.value })} /></label>
                <label>Credit limit ₹<input type="number" min={0} value={f.limit || ''} onChange={e => setF({ ...f, limit: Number(e.target.value) })} /></label>
                <label>Statement day<input type="number" min={1} max={28} style={{ width: 90 }} value={f.statementDay} onChange={e => setF({ ...f, statementDay: Number(e.target.value) })} /></label>
                <label>Due day<input type="number" min={1} max={28} style={{ width: 90 }} value={f.dueDay} onChange={e => setF({ ...f, dueDay: Number(e.target.value) })} /></label>
                {!f.id && <label>Already owed ₹<input type="number" min={0} value={f.owed || ''} onChange={e => setF({ ...f, owed: Number(e.target.value) })} /></label>}
                <button className="btn primary">{f.id ? 'Save card' : 'Add card'}</button>
                <button type="button" className="btn" onClick={() => { setShowForm(false); setF({ ...f, id: '' }) }}>Cancel</button>
              </form>
            </Card>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>{cards.map(a => tile(a, false))}</div>

          {sel && (
            <Card title={`${sel.name}${sel.last4 ? ` ••${sel.last4}` : ''} · ${nameOf.user(members, sel.userId)}`}>
              <div className="tabs" style={{ marginTop: 0 }}>
                {([['history', '🧾 History'], ['add', '＋ Add transaction'], ['pay', '💸 Pay bill'], ['details', '⚙ Details']] as const).map(([k, l]) => <button key={k} className={pane === k ? 'on' : ''} onClick={() => setPane(k)}>{l}</button>)}
              </div>

              {pane === 'add' && (
                <div style={field}>
                  <label>Type<select value={sp.dir} onChange={e => setSp({ ...sp, dir: e.target.value as 'in' | 'out' })}><option value="out">Spend</option><option value="in">Refund / cashback</option></select></label>
                  {!editId && sp.dir === 'out' && <label>Payment<select value={plan.mode} onChange={e => setPlan({ ...plan, mode: e.target.value as typeof plan.mode })}><option value="once">One-time</option><option value="emi">Convert to EMI</option><option value="recurring">Recurring payment</option></select></label>}
                  <label>Date<input type="date" value={sp.date} onChange={e => setSp({ ...sp, date: e.target.value })} /></label>
                  <label>Amount ₹<input type="number" min={0} value={sp.amount || ''} onChange={e => setSp({ ...sp, amount: Number(e.target.value) })} /></label>
                  <label>Category<input value={sp.category} onChange={e => setSp({ ...sp, category: e.target.value })} /></label>
                  <label>Note<input value={sp.note} onChange={e => setSp({ ...sp, note: e.target.value })} /></label>
                  {!editId && sp.dir === 'out' && plan.mode === 'emi' && <>
                    <label>Months<input type="number" min={2} style={{ width: 90 }} value={plan.months} onChange={e => setPlan({ ...plan, months: Number(e.target.value) })} /></label>
                    <label>Interest % p.a.<input type="number" min={0} step="0.1" style={{ width: 110 }} value={plan.rate} onChange={e => setPlan({ ...plan, rate: Number(e.target.value) })} /></label>
                    <span className="muted">EMI ≈ {inr(Math.round(emiFor(sp.amount, plan.rate, plan.months)))} / month, charged to this card from {addMonths(sp.date, 1)}</span>
                  </>}
                  {!editId && sp.dir === 'out' && plan.mode === 'recurring' && <>
                    <label>Repeats<select value={plan.freq} onChange={e => setPlan({ ...plan, freq: e.target.value as typeof plan.freq })}>{FREQS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                    {plan.freq === 'custom' && <label>Every N days<input type="number" min={1} style={{ width: 90 }} value={plan.every} onChange={e => setPlan({ ...plan, every: Number(e.target.value) })} /></label>}
                  </>}
                  <button className="btn primary" onClick={() => spend(sel)}>{editId ? '✓ Save changes' : 'Add'}</button>
                  {editId && <button className="btn" onClick={() => { setEditId(''); setSp({ ...sp, amount: 0, note: '' }) }}>Cancel edit</button>}
                </div>
              )}

              {pane === 'pay' && (
                <div style={field}>
                  <AccountPicker label="Pay from" accounts={savings} value={pay.from} onChange={v => setPay({ ...pay, from: v })} />
                  <label>Amount ₹<input type="number" min={0} value={pay.amount || ''} onChange={e => setPay({ ...pay, amount: Number(e.target.value) })} /></label>
                  <button type="button" className="btn" onClick={() => setPay({ ...pay, amount: owedSel })}>Full ({inr(owedSel)})</button>
                  <button className="btn primary" onClick={() => payBill(sel)}>Pay bill</button>
                </div>
              )}

              {pane === 'details' && (
                <div className="row">
                  <button className="btn" onClick={() => edit(sel)}>✎ Edit card</button>
                  <button className="btn" onClick={() => { if (owedSel > 0) alert('Clear the outstanding amount before closing.'); else upsert('accounts', { ...sel, closedOn: today() }) }}>Close card</button>
                </div>
              )}

              {pane === 'history' && (
                <>
                  <div className="row between"><b>Transaction history</b>
                    <select value={hist} onChange={e => setHist(Number(e.target.value))}>{[10, 25, 50, 100, 9999].map(n => <option key={n} value={n}>{n === 9999 ? 'All' : `Last ${n}`}</option>)}</select></div>
                  {txs.length === 0 ? <p className="muted">No transactions yet.</p> : (
                    <table><thead><tr><th>Date</th><th>Note</th><th>Category</th><th>Amount</th><th></th></tr></thead><tbody>
                      {txs.map(t => {
                        const dead = !!t.reversedBy || !!t.reversalOf
                        const own = t.type === 'expense' || t.type === 'income'
                        return <tr key={t.id} style={dead ? { opacity: .5, textDecoration: 'line-through' } : undefined}><td>{t.date}</td><td>{t.note}{t.reversedBy ? ' (reversed)' : t.reversalOf ? ' (reversal)' : ''}</td><td>{t.category}</td><td className={t.direction === 'out' ? 'neg' : 'pos'}>{t.direction === 'out' ? '+' : '−'}{inr(t.amount)}</td>
                          <td>{!dead && <>{own && <button className="btn" onClick={() => { setPane('add'); setEditId(t.id); setSp({ dir: t.direction, amount: t.amount, category: t.category, note: t.note, date: t.date }) }}>Edit</button>} <button className="btn" onClick={() => confirm('Delete this entry? A reversal is recorded so history stays intact.') && reverseTxn(t.id, 'Deleted')}>Delete</button></>}</td></tr>
                      })}
                    </tbody></table>
                  )}
                </>
              )}
            </Card>
          )}
        </>
      )}

      {tab === 'debit' && (
        <>
          <Card title="Add debit card">
            <div style={field}>
              <AccountPicker label="Savings account" accounts={savings} value={dc.accountId} onChange={v => setDc({ ...dc, accountId: v })} />
              <label>Card name<input value={dc.label} onChange={e => setDc({ ...dc, label: e.target.value })} placeholder="e.g. SBI Rupay" /></label>
              <label>Last 4<input maxLength={4} style={{ width: 90 }} value={dc.last4} onChange={e => setDc({ ...dc, last4: e.target.value })} /></label>
              <label>Expiry<input type="month" value={dc.expiry} onChange={e => setDc({ ...dc, expiry: e.target.value })} /></label>
              <button className="btn primary" onClick={addDebit}>Add debit card</button>
            </div>
          </Card>
          <Card title="Debit cards">
            <table><thead><tr><th>Card</th><th>Account</th><th>Owner</th><th>Expiry</th><th>Status</th><th></th></tr></thead><tbody>
              {data.accounts.flatMap(a => (a.debitCards ?? []).map(c => (
                <tr key={c.id}><td>{c.label}{c.last4 ? ` ••${c.last4}` : ''}</td><td>{nameOf.bank(data.banks, a.bankId)} · {a.name}</td><td>{nameOf.user(members, a.userId)}</td>
                  <td>{c.expiry ?? '—'}{c.expiry && c.expiry < today().slice(0, 7) ? ' ⚠ expired' : ''}</td><td>{c.blocked ? '🚫 Blocked' : 'Active'}</td>
                  <td><button className="btn" onClick={() => setDebit(a, c.id, x => ({ ...x, blocked: !x.blocked }))}>{c.blocked ? 'Unblock' : 'Block'}</button> <button className="btn" onClick={() => confirm('Remove this card?') && setDebit(a, c.id, () => null)}>Remove</button></td></tr>
              )))}
            </tbody></table>
          </Card>
        </>
      )}

      {tab === 'upcoming' && (
        <Card title="Upcoming payments — card bills, EMIs & bills">
          <table><thead><tr><th>Due</th><th>In</th><th>What</th><th>Type</th><th>Amount</th></tr></thead><tbody>
            {upcoming.slice(0, 30).map((u, i) => { const n = daysTo(u.date); return <tr key={i} className={tone(n)}><td>{u.date}</td><td>{n < 0 ? `${-n}d overdue` : `${n}d`}</td><td>{u.what}</td><td>{u.kind}</td><td>{inr(u.amount)}</td></tr> })}
            {!upcoming.length && <tr><td colSpan={5} className="muted">Nothing upcoming.</td></tr>}
          </tbody></table>
        </Card>
      )}
    </>
  )
}
