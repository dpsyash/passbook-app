import { canEditEntries } from '../lib/access'
import TxnEditor from '../components/TxnEditor'
import CardsTab from '../components/CardsTab'
import { useMemo, useState } from 'react'
import type React from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { FlowPanel, LoanPanel, LoanOverview } from '../components/AccountInfo'
import { Card, Stat, DateInput, MonthInput } from '../components/ui'
import { withRevision, backfillEmi, setHideBal, setHideTx, setSharing, accountFootprint, archiveAccount, eraseAccount, restoreAccount, adjustBalance, monitorsOf, newId, postTransfer, remove, editTxn, removeTxn, reverseTxn, upsert, upsertTxn, useAccess, useStore } from '../lib/store'
import { useCategories } from '../lib/categories'
import { amountOn } from '../components/Recurring'
import { TXN_TYPES } from '../lib/types'
import { Access, Account, Emi, Recurring, Txn } from '../lib/types'
import { addMonths, emiFor, monthsToClear, balances, loansPaidFrom, loansUnder, byTxnDateAsc, downloadCsv, FREQS, inr, nameOf, nextDueOf, signed, today } from '../lib/utils'

const TABS = [['over', '🏠 Overview'], ['pass', '📒 Passbook'], ['loan', '🏦 Loans & EMIs'], ['cards', '💳 Cards'], ['deps', '🏦 Deposits'], ['lns', '🏛 Loans'], ['links', '🔗 Linked'], ['share', '🔐 Sharing'], ['info', '⚙ Details']] as const
type Tab = (typeof TABS)[number][0]
type Act = '' | 'in' | 'out' | 'xfer' | 'adj'

export default function AccountView() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const { data, members, role, uid } = useStore()
  const [dz, setDz] = useState<'' | 'archive' | 'erase'>('')
  const can = useAccess()
  const cats = useCategories()
  const [sp] = useSearchParams()
  const [tab, setTab] = useState<Tab>(() => { const t = sp.get('tab'); return TABS.some(x => x[0] === t) ? (t as Tab) : 'over' })
  const [act, setAct] = useState<Act>('')
  const [cols, setCols] = useState<string[] | null>(null)
  const [f, setF] = useState({ amount: '', date: today(), category: '', note: '', to: '' })
  const [q, setQ] = useState(''), [dir, setDir] = useState(''), [month, setMonth] = useState(''), [limit, setLimit] = useState(30)
  const [ed, setEd] = useState<Partial<Account> | null>(null)
  const [cc, setCc] = useState({ name: '', last4: '', limit: '', owed: '', statementDay: '', dueDay: '', rate: '' })
  const [ccOpen, setCcOpen] = useState(false)
  const [dc, setDc] = useState({ label: '', last4: '', expiry: '' })

  const a = data.accounts.find(x => x.id === id)
  const rows = useMemo(() => {
    const acc = data.accounts.find(x => x.id === id)
    let run = acc?.opening ?? 0
    return data.txns.filter(t => t.accountId === id).sort(byTxnDateAsc).map(t => ({ t, bal: (run += signed(t)) }))
  }, [data, id])
  if (!a) return <Card title="Account"><p className="muted">Account not found.</p><Link to="/accounts">← Back to accounts</Link></Card>

  const owed = a.type === 'loan' || a.type === 'credit_card'
  const bal = rows.length ? rows[rows.length - 1].bal : a.opening
  const editable = can(a.id) === 'edit' && !a.closedOn
  const credits = rows.filter(r => r.t.direction === 'in').reduce((s, r) => s + r.t.amount, 0)
  const debits = rows.filter(r => r.t.direction === 'out').reduce((s, r) => s + r.t.amount, 0)
  const ym = today().slice(0, 7)
  const mIn = rows.filter(r => r.t.date.startsWith(ym) && r.t.direction === 'in').reduce((s, r) => s + r.t.amount, 0)
  const mOut = rows.filter(r => r.t.date.startsWith(ym) && r.t.direction === 'out').reduce((s, r) => s + r.t.amount, 0)
  const emisPaid = data.emis.filter(e => e.accountId === a.id && (e.status ?? 'active') === 'active' && e.paid < e.tenure)
  const emisOf = data.emis.filter(e => e.loanAccountId === a.id)
  const changePayer = (l: Account, to: string) => {
    data.emis.filter(e => e.loanAccountId === l.id && (e.status ?? 'active') === 'active').forEach(e => upsert('emis', { ...e, accountId: to }))
    upsert('accounts', { ...l, linked: Array.from(new Set([...(l.linked ?? []).filter(x => !data.accounts.some(z => z.id === x && (z.type === 'savings' || z.type === 'current'))), ...(to ? [to] : [])])) })
  }
  const [lf, setLf] = useState<null | { name: string; bankId: string; principal: string; rate: string; tenure: string; first: string; emi: string }>(null)
  const openLoanForm = () => setLf({ name: '', bankId: a.bankId, principal: '', rate: '', tenure: '60', first: '', emi: '' })
  const saveLoan = (e: React.FormEvent) => {
    e.preventDefault()
    if (!lf) return
    const P = Number(lf.principal), rate = Number(lf.rate) || 0
    if (!(P > 0) || !lf.name.trim()) return
    const open = today(), first = lf.first || addMonths(open, 1)
    const monthly = Number(lf.emi) > 0 ? Number(lf.emi) : Math.round(emiFor(P, rate, Math.max(1, Number(lf.tenure) || 1)))
    const n = Math.max(1, Math.ceil(monthsToClear(P, rate, monthly)) || 1)
    let past = 0
    while (past < n && addMonths(first, past) <= today()) past++
    const loan: Account = { id: newId(), userId: a.userId, bankId: lf.bankId, name: lf.name.trim(), type: 'loan', last4: '', opening: -P, openedOn: open, rate, linked: [a.id] }
    const emi: Emi = { id: newId(), userId: a.userId, accountId: a.id, loanAccountId: loan.id, title: loan.name, principal: P, rate, tenure: n, monthly, dueDay: Number(first.slice(8, 10)) || 5, billDate: first, freq: 'monthly', startDate: first, paid: past, auto: true }
    upsert('emis', withRevision(null, emi, 'opening', open))
    upsert('accounts', loan)
    if (past) backfillEmi(emi, loan, P, past)
    setLf(null)
  }
  const myLoans = loansUnder(data, a.id)
  const paying = loansPaidFrom(data, a.id).filter(l => !myLoans.some(x => x.id === l.id))
  const bal0 = useMemo(() => balances(data.accounts, data.txns), [data.accounts, data.txns])
  const myDeps = data.deposits.filter(d => d.accountId === a.id)
  const deps = data.deposits.filter(d => d.accountId === a.id || d.fdAccountId === a.id)
  const invs = data.investments.filter(i => i.accountId === a.id)
  const recs = data.recurring.filter(r => r.accountId === a.id)
  const linked = [...(a.linked ?? []), ...data.accounts.filter(y => y.linked?.includes(a.id) && !(a.linked ?? []).includes(y.id)).map(y => y.id)]
    .map(i => data.accounts.find(z => z.id === i)).filter(Boolean) as Account[]
  const myCards = data.accounts.filter(x => x.type === 'credit_card' && x.id !== a.id && (a.linked?.includes(x.id) || x.linked?.includes(a.id)))
  const others = data.accounts.filter(x => x.id !== a.id && !x.closedOn && x.type !== 'loan')
  const months = [...new Set(rows.map(r => r.t.date.slice(0, 7)))].sort().reverse()
  const shown = rows.filter(({ t }) => (!dir || t.direction === dir) && (!month || t.date.startsWith(month)) &&
    (!q || [t.type, t.category, t.note, String(t.amount)].join(' ').toLowerCase().includes(q.toLowerCase()))).reverse()
  const recent = rows.slice(-5).reverse()
  const rowsBal = (cid: string) => data.txns.filter(t => t.accountId === cid).reduce((b, t) => b + signed(t), data.accounts.find(x => x.id === cid)?.opening ?? 0)
  const hasTxns = rows.length > 0

  const [xb, setXb] = useState('')
  const [auto, setAuto] = useState({ on: false, freq: 'monthly' as Recurring['freq'], day: String(new Date().getDate()), start: today().slice(0, 7), end: '' })
  const reset = () => { setXb(''); setAuto({ on: false, freq: 'monthly', day: String(new Date().getDate()), start: today().slice(0, 7), end: '' }); setAct(''); setF({ amount: '', date: today(), category: '', note: '', to: '' }) }
  const submit = () => {
    const v = Number(f.amount)
    if (act === 'adj') {
      const why = f.note.trim()
      if (f.amount === '' || isNaN(v) || !why) { alert('Enter the actual balance and a reason in Note.'); return }
      adjustBalance(a.id, v, f.date, why); reset(); return
    }
    if (!(v > 0)) { alert('Enter an amount.'); return }
    if (act === 'xfer') {
      if (!f.to) { alert('Choose the other account.'); return }
      if (auto.on) {
        const to = data.accounts.find(x => x.id === f.to)
        const weekly = auto.freq === 'weekly'
        const [sy, sm] = auto.start.split('-').map(Number)
        const dim = (y: number, m: number) => new Date(y, m, 0).getDate()
        const startDate = weekly ? f.date : `${auto.start}-${String(Math.min(Number(auto.day), dim(sy, sm))).padStart(2, '0')}`
        const endDate = auto.end ? `${auto.end}-${String(dim(Number(auto.end.slice(0, 4)), Number(auto.end.slice(5, 7)))).padStart(2, '0')}` : undefined
        upsert('recurring', { id: newId(), userId: a.userId, accountId: a.id, toAccountId: f.to, title: f.note.trim() || `Auto-pay to ${to?.name ?? 'account'}`, category: 'Auto-pay', direction: 'out', type: 'transfer', freq: auto.freq, startDate, endDate, active: true, posted: 0, revisions: [{ from: startDate, amount: v }] })
        reset(); return
      }
      if (postTransfer(a.id, f.to, v, f.date, f.note)) reset()
      return
    }
    const inn = act === 'in'
    if (upsertTxn({ id: newId(), accountId: a.id, userId: a.userId, date: f.date, amount: v, direction: inn ? 'in' : 'out', type: inn ? 'income' : 'expense', category: f.category || (inn ? 'Income' : 'Expense'), note: f.note, tags: [] })) reset()
  }
  const saveInfo = () => {
    if (!ed) return
    const changed = (['name', 'accountNo', 'last4', 'rate', 'note', 'openedOn'] as const).filter(k => String(a[k] ?? '') !== String(ed[k] ?? a[k] ?? ''))
    const next = { ...a, ...ed, log: [...(a.log ?? []), ...changed.map(k => ({ date: today(), field: k, from: String(a[k] ?? ''), to: String(ed[k] ?? '') }))] } as Account
    upsert('accounts', next); setEd(null)
  }
  const close = () => { if (confirm(`Close ${a.name}? History is kept.`)) upsert('accounts', { ...a, closedOn: today(), log: [...(a.log ?? []), { date: today(), field: 'Account closed', from: '', to: inr(bal) }] }) }
  const reopen = () => upsert('accounts', { ...a, closedOn: undefined, log: [...(a.log ?? []), { date: today(), field: 'Account reopened', from: '', to: '' }] })
  const del = () => { if (hasTxns) return close(); if (confirm(`Delete ${a.name}?`)) { remove('accounts', a.id); nav('/accounts') } }
  const addCard = () => {
    if (!cc.name.trim() || cc.last4.length !== 4) { alert('Enter a card name and the last 4 digits.'); return }
    const cid = newId()
    upsert('accounts', { id: cid, userId: a.userId, bankId: a.bankId, name: cc.name.trim(), type: 'credit_card', last4: cc.last4, opening: -Math.abs(Number(cc.owed) || 0), openedOn: today(), limit: Number(cc.limit) || undefined, statementDay: Number(cc.statementDay) || undefined, dueDay: Number(cc.dueDay) || undefined, rate: cc.rate === '' ? undefined : Number(cc.rate), linked: [a.id] })
    upsert('accounts', { ...a, linked: [...new Set([...(a.linked ?? []), cid])] })
    setCc({ name: '', last4: '', limit: '', owed: '', statementDay: '', dueDay: '', rate: '' }); setCcOpen(false)
  }
  const [et, setEt] = useState<Txn | null>(null)
  const [editId, setEditId] = useState('')
  const setDebit = (cards: NonNullable<Account['debitCards']>) => upsert('accounts', { ...a, debitCards: cards })

  const Txns = ({ list, full }: { list: typeof rows; full?: boolean }) => (
    <div className="scroll"><table>
      <thead><tr><th>Date</th><th>Particulars</th><th className="num">Amount</th><th className="num">Balance</th>{full && editable && <th />}</tr></thead>
      <tbody>{list.map(({ t, bal: b }) => ([
        <tr key={t.id} className="clickable" onClick={() => setEditId(t.id)} style={t.reversedBy ? { opacity: .55 } : undefined}>
          <td>{t.date}</td>
          <td>{[t.type, t.category, t.note].filter(Boolean).join(' · ')}{t.reversedBy && <span className="chip">reversed</span>}{t.reversalOf && <span className="chip">reversal</span>}</td>
          <td className={`num ${t.direction === 'in' ? 'good' : 'bad'}`}>{t.direction === 'in' ? '+' : '−'}{inr(t.amount)}</td>
          <td className="num">{a.balHidden ? '🔒' : inr(b)}</td>
          {full && editable && <td>{!t.reversedBy && !t.reversalOf && <button className="link bad" onClick={() => { const why = prompt('Reason for reversing this entry?'); if (why) reverseTxn(t.id, why) }}>Reverse</button>}{canEditEntries(a, uid ?? '', role, monitorsOf(data)) && <button className="link" onClick={() => setEt(et?.id === t.id ? null : { ...t })}>Edit</button>}{(role === 'admin' || a.userId === uid) && <button className="link bad" onClick={() => confirm(`Permanently delete this entry (${t.date}, ${inr(t.amount)})?${t.transferId ? ' Its other transfer leg stays.' : ''} This leaves no trace.`) && removeTxn(t.id)}>Delete</button>}</td>}
        </tr>,
        full && et?.id === t.id && <tr key={t.id + 'e'}><td colSpan={5}><div className="form-grid">
          <label>Date<DateInput  value={et.date} onChange={e => setEt({ ...et, date: e.target.value })} /></label>
          <label>Amount<input type="number" value={et.amount} onChange={e => setEt({ ...et, amount: Number(e.target.value) })} /></label>
          <label>Direction<select value={et.direction} onChange={e => setEt({ ...et, direction: e.target.value as Txn['direction'] })}><option value="in">Money in</option><option value="out">Money out</option></select></label>
          <label>Type<select value={et.type} onChange={e => setEt({ ...et, type: e.target.value as Txn['type'] })}>{TXN_TYPES.map(x => <option key={x}>{x}</option>)}</select></label>
          <label>Category<input list="acc-cats" value={et.category} onChange={e => setEt({ ...et, category: e.target.value })} /></label>
          <label>Note<input value={et.note} onChange={e => setEt({ ...et, note: e.target.value })} /></label>
          <div className="row"><button onClick={() => editTxn(et) && setEt(null)}>Save</button><button className="ghost" onClick={() => setEt(null)}>Cancel</button></div>
        </div></td></tr>]))}
        {!list.length && <tr><td colSpan={5} className="muted">No entries.</td></tr>}</tbody>
    </table></div>
  )

  const pay = (k: Act, label: string) => <button key={k} className={act === k ? 'on' : 'ghost'} onClick={() => { setAct(act === k ? '' : k); setTab('over') }}>{label}</button>

  return (
    <>
      {editId && <TxnEditor id={editId} onClose={() => setEditId('')} />}
      <div className={`acc-hero hero-acc ty-${a.type}`}>
        <div className="row between">
          <button className="link" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/accounts'))}>← Accounts</button>
          {(() => {
            const main = data.accounts.find(z => z.id !== a.id && ((a.linked ?? []).includes(z.id) || z.linked?.includes(a.id)) && (z.type === 'savings' || z.type === 'current') && a.type !== z.type)
            const who = nameOf.user(members, a.userId)
            return <span className="row" style={{ gap: '.4rem' }}>
              <button className="chip link hero-main" title="Open bank" onClick={() => nav('/banks/' + a.bankId)}>🏦 {nameOf.bank(data.banks, a.bankId)} ›</button>
              {main ? <button className="chip link hero-main" title={`Open linked account: ${main.name}`} onClick={() => nav('/accounts/' + main.id)}>🔗 {who} · {main.name} ›</button> : <span className="muted">{who}</span>}
            </span>
          })()}
        </div>
        <div className="hero-kind">💼 ACCOUNT · {a.type.replace('_', ' ').toUpperCase()}</div>
        <h2>{a.name} {a.last4 && <small>••{a.last4}</small>} <span className="chip">{a.type}</span>{a.closedOn && <span className="chip bad">closed {a.closedOn}</span>}</h2>
        <div className={`big ${owed || bal < 0 ? 'bad' : ''}`}>{a.balHidden ? '🔒 Balance hidden' : <>{owed ? 'Owes ' : ''}{inr(owed ? Math.abs(bal) : bal)}</>}</div>
        {!a.balHidden && <div className="muted">This month: <span className="good">+{inr(mIn)}</span> · <span className="bad">−{inr(mOut)}</span>{a.rate != null && <> · {a.rate}% p.a.</>}{a.type === 'credit_card' && a.limit ? <> · limit {inr(a.limit)}, available {inr(a.limit - Math.abs(bal))}</> : null}</div>}
        {editable && <div className="row" style={{ marginTop: '.6rem' }}>
          {pay('in', '＋ Credit')}{pay('out', '－ Debit')}{pay('xfer', '⇄ Transfer')}{pay('adj', '⚖ Adjust')}
        </div>}
      </div>

      {act && (
        <Card title={{ in: 'Add credit', out: 'Add debit', xfer: 'Transfer to / from another account', adj: 'Adjust balance to match bank' }[act]} actions={<button className="ghost" onClick={reset}>Cancel</button>}>
          <div className="grid-form">
            <label>{act === 'adj' ? 'Actual balance ₹' : 'Amount ₹'}<input type="number" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} autoFocus /></label>
            {!(act === 'xfer' && auto.on && auto.freq !== 'weekly') && <label>{act === 'xfer' && auto.on ? 'First date' : 'Date'}<DateInput  value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></label>}
            {(act === 'in' || act === 'out') && <label>Category<input list="acc-cats" value={f.category} onChange={e => setF({ ...f, category: e.target.value })} /><datalist id="acc-cats">{cats.list(act === 'in' ? 'income' : 'expense').map(c => <option key={c} value={c} />)}</datalist></label>}
            {act === 'xfer' && <>
              <label>To bank<select value={xb} onChange={e => { setXb(e.target.value); setF({ ...f, to: '' }) }}><option value="">Select bank…</option>{[...new Set(others.map(x => x.bankId))].map(b => <option key={b} value={b}>{nameOf.bank(data.banks, b)}</option>)}</select></label>
              <label>To account<select value={f.to} disabled={!xb} onChange={e => setF({ ...f, to: e.target.value })}><option value="">{xb ? 'Select account…' : 'Pick a bank first'}</option>{others.filter(x => x.bankId === xb).map(x => <option key={x.id} value={x.id}>{x.name}{(x.last4 || (x.accountNo ?? '').slice(-4)) ? ` ••${x.last4 || (x.accountNo ?? '').slice(-4)}` : ''} · {x.type}</option>)}</select></label></>}
            {act === 'xfer' && <label className="autopay-toggle" style={{ gridColumn: '1/-1' }}><input type="checkbox" checked={auto.on} onChange={e => setAuto({ ...auto, on: e.target.checked })} /><span className="sw" /><span><b>🔁 Make this an auto-pay</b><small>Repeats automatically; instalments already due since the start are added now.</small></span></label>}
            {act === 'xfer' && auto.on && <>
              <label>Repeats<select value={auto.freq} onChange={e => setAuto({ ...auto, freq: e.target.value as Recurring['freq'] })}>{FREQS.filter(x => x[0] !== 'custom').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              {auto.freq !== 'weekly' && <>
                <label>Day of the month<select value={auto.day} onChange={e => setAuto({ ...auto, day: e.target.value })}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}{auto.freq === 'monthly' ? ' of every month' : ''}</option>)}</select></label>
                <label>Starting from<MonthInput value={auto.start} onChange={v => setAuto({ ...auto, start: v || today().slice(0, 7) })} /></label></>}
              <label>Until (blank = no end)<MonthInput value={auto.end} onChange={v => setAuto({ ...auto, end: v })} /></label>
              {auto.end && <button type="button" className="link" onClick={() => setAuto({ ...auto, end: '' })}>Clear end</button>}</>}
            <label>{act === 'adj' ? 'Reason (required)' : 'Note'}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></label>
            <div className="row"><button onClick={submit}>{act === 'xfer' && auto.on ? 'Start auto-pay' : 'Save'}</button></div>
          </div>
        </Card>)}

      {(() => { const mine = data.recurring.filter(r => r.toAccountId && (r.accountId === a.id || r.toAccountId === a.id)); if (!mine.length) return null
        const nm = (id?: string) => { const x = data.accounts.find(y => y.id === id); if (!x) return '?'; const l4 = x.last4 || (x.accountNo ?? '').slice(-4); return `${x.name}${l4 ? ` ••${l4}` : ''}` }
        return <Card title={`🔁 Auto-pays (${mine.length})`}>
          {mine.map(r => <div key={r.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '.4rem', padding: '.3rem 0', opacity: r.active ? 1 : .55 }}>
            <span><b>{inr(amountOn(r, today()))}</b> {r.freq} · {nm(r.accountId)} → {nm(r.toAccountId)} <span className="muted">· from {r.startDate}{r.endDate ? ` till ${r.endDate}` : ' · no end'} · {r.posted} posted{r.active ? '' : ' · stopped'}</span></span>
            {editable && r.accountId === a.id && <span className="row" style={{ gap: '.3rem' }}>
              <DateInput title="Change end date" value={r.endDate ?? ''} onChange={e => upsert('recurring', { ...r, endDate: e.target.value || undefined })} />
              <button className="ghost" onClick={() => upsert('recurring', { ...r, active: !r.active })}>{r.active ? 'Stop' : 'Resume'}</button></span>}
          </div>)}
        </Card> })()}

      <div className="tabs">{TABS.filter(([k]) => !(a.type === 'loan' && (k === 'cards' || k === 'lns' || k === 'deps')) && (k !== 'share' || a.userId === uid || role === 'admin') && (k !== 'lns' || ((a.type === 'savings' || a.type === 'current') && !a.closedOn) || myLoans.length || paying.length) && (k !== 'deps' || ((a.type === 'savings' || a.type === 'current') && !a.closedOn) || myDeps.length) && (k !== 'loan' || a.type === 'loan' || emisPaid.length || emisOf.length)).map(([k, l]) => <button key={k} className={tab === k ? 'on' : 'ghost'} onClick={() => setTab(k)}>{l}</button>)}</div>

      {tab === 'share' && (() => {
        const people = members.filter(m => !m.managed && m.uid !== a.userId)
        const hide = a.hideTx ?? {}
        const cp = people.filter(m => !cols || cols.includes(m.uid))
        const hidCount = (u: string) => Object.values(hide).filter(l => l.includes(u)).length
        const lv = (u: string): Access => a.shared?.[u] ?? a.access ?? 'view'
        const L: Record<string, string> = { private: '🔒 Hidden', items: '🔗 Linked items only', view: '👁 View', edit: '✏️ Edit & add entries', txedit: '🧾 Edit + transactions' }
        const catsHere = [...new Set(data.txns.filter(t => t.accountId === a.id).map(t => t.category).filter(Boolean))].sort()
        const setRule = (key: string, uids: string[]) => { const n = { ...hide }; if (uids.length) n[key] = uids; else delete n[key]; setHideTx(a.id, n) }
        const keys = ['@in', '@out', ...catsHere, ...Object.keys(hide).filter(k => !['@in', '@out', ...catsHere].includes(k))]
        const nm = (k: string) => (k === '@in' ? 'All income (credits)' : k === '@out' ? 'All spends (debits)' : k)
        return <>
          <Card title="Who can open this account">
            <p className="muted" style={{ marginTop: 0 }}>Owner: <b>{nameOf.user(members, a.userId)}</b>. Owners and family admins always see everything. Hidden accounts disappear everywhere for that person. <b>Hide balance</b> lets them still see the transactions you allow below, but never the balance, opening amount, totals or running balance (it's also left out of their net worth and forecasts).</p>
            <label>Everyone else <select value={a.access ?? 'view'} onChange={e => setSharing(a.id, e.target.value as Access, a.shared)}>{Object.entries(L).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <div className="scroll"><table><thead><tr><th>Member</th><th>Access</th><th>Effective</th><th>Hide balance</th><th></th></tr></thead><tbody>{people.filter(m => lv(m.uid) !== 'private').map(m => <tr key={m.uid}>
              <td>{m.name}</td>
              <td><select value={a.shared?.[m.uid] ?? ''} onChange={e => { const n = { ...(a.shared ?? {}) }; if (e.target.value) n[m.uid] = e.target.value as Access; else delete n[m.uid]; setSharing(a.id, a.access, n) }}>
                <option value="">Default</option>{Object.entries(L).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
              <td>{L[lv(m.uid)]}</td>
              <td><input type="checkbox" checked={!!a.hideBal?.includes(m.uid)} disabled={lv(m.uid) === 'private' || lv(m.uid) === 'items'} onChange={e => setHideBal(a.id, e.target.checked ? [...(a.hideBal ?? []), m.uid] : (a.hideBal ?? []).filter(x => x !== m.uid))} /></td>
              <td><button className="ghost" onClick={() => setSharing(a.id, a.access, { ...(a.shared ?? {}), [m.uid]: 'private' })}>Remove</button></td></tr>)}</tbody></table></div>
            {people.some(m => lv(m.uid) === 'private') && <label style={{ marginTop: '.6rem' }}>＋ Add person <select value="" onChange={e => { if (e.target.value) setSharing(a.id, a.access, { ...(a.shared ?? {}), [e.target.value]: 'view' }) }}><option value="">Choose…</option>{people.filter(m => lv(m.uid) === 'private').map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></label>}
            <p className="muted">Remove = Hidden for that person. Someone new must first join the family via Family → invite link; then they appear here. Access: View (read only) or Edit; the transaction table below narrows what each person sees.</p>
          </Card>
          <Card title="Hide specific transactions (e.g. Salary)">
            <p className="muted" style={{ marginTop: 0 }}>Even people who can open this account won't see these entries — anywhere (passbook, reports, calendar, charts). </p>
            {!people.length ? <p className="muted">No other members.</p> : <>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '0 0 8px' }}>
                <span className="muted">Show members:</span>
                {people.map(m => <label key={m.uid} className="inline" style={{ gap: 4 }}><input type="checkbox" checked={!cols || cols.includes(m.uid)} onChange={e => { const cur = cols ?? people.map(x => x.uid); setCols(e.target.checked ? [...cur, m.uid] : cur.filter(x => x !== m.uid)) }} />{m.name}{hidCount(m.uid) > 0 && <small className="muted"> ({hidCount(m.uid)} hidden)</small>}</label>)}
                <button className="ghost" onClick={() => setCols(null)}>All</button><button className="ghost" onClick={() => setCols([])}>None</button>
              </div>
              {!cp.length ? <p className="muted">Tick a member above to set what is hidden from them.</p> : <div className="scroll"><table><thead><tr><th>Transactions</th>{cp.map(m => <th key={m.uid}>Hide from {m.name}</th>)}</tr></thead>
              <tbody>{keys.map(k => <tr key={k}><td>{nm(k)}</td>{cp.map(m => <td key={m.uid}>
                <input type="checkbox" checked={!!hide[k]?.includes(m.uid)} disabled={lv(m.uid) === 'private'} onChange={e => setRule(k, e.target.checked ? [...(hide[k] ?? []), m.uid] : (hide[k] ?? []).filter(x => x !== m.uid))} /></td>)}</tr>)}</tbody></table></div>}</>}            <p className="muted">Categories listed are the ones used on this account. Changes are local until you press Update.</p>
          </Card>
        </>
      })()}

      {tab === 'over' && <>
        {a.type === 'loan' && <LoanOverview loan={a} />}
        <div className="stats">
          <Stat label="Total credits" value={a.balHidden ? "🔒" : inr(credits)} tone="good" onClick={() => { setDir('in'); setTab('pass') }} />
          <Stat label="Total debits" value={a.balHidden ? "🔒" : inr(debits)} tone="bad" onClick={() => { setDir('out'); setTab('pass') }} />
          <Stat label="Entries" value={String(rows.length)} onClick={() => { setDir(''); setTab('pass') }} />
          <Stat label="EMIs / month" value={inr(emisPaid.reduce((s, e) => s + e.monthly, 0))} onClick={() => setTab('loan')} />
        </div>
        <Card title="Recent activity" actions={<button className="ghost" onClick={() => setTab('pass')}>Full passbook →</button>}>{Txns({ list: recent })}</Card>
        <FlowPanel account={a} onOpen={i => nav('/accounts/' + i)} />
      </>}

      {tab === 'pass' && (
        <Card title="Passbook" actions={<button className="ghost" onClick={() => downloadCsv(`${a.name}.csv`, [['Date', 'Particulars', 'Debit', 'Credit', 'Balance'], ...rows.map(({ t, bal: b }) => [t.date, [t.type, t.category, t.note].filter(Boolean).join(' · '), t.direction === 'out' ? t.amount : '', t.direction === 'in' ? t.amount : '', a.balHidden ? '' : b])])}>Export CSV</button>}>
          <div className="filters">
            <input placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
            <select value={dir} onChange={e => setDir(e.target.value)}><option value="">Credits & debits</option><option value="in">Credits</option><option value="out">Debits</option></select>
            <select value={month} onChange={e => setMonth(e.target.value)}><option value="">All months</option>{months.map(m => <option key={m}>{m}</option>)}</select>
            <button className="ghost" onClick={() => { setQ(''); setDir(''); setMonth('') }}>Reset</button>
          </div>
          <p className="muted">Opening {inr(a.opening)} · {shown.length} entries</p>
          {Txns({ list: shown.slice(0, limit), full: true })}
          {shown.length > limit && <button className="ghost" onClick={() => setLimit(limit + 50)}>Show more ({shown.length - limit} left)</button>}
        </Card>)}

      {tab === 'loan' && <>
        {a.type === 'loan' && <LoanPanel loan={a} />}
        <Card title="EMIs">
          <div className="scroll"><table><thead><tr><th>EMI</th><th>Role</th><th className="num">Monthly</th><th>Progress</th><th>Next due</th></tr></thead>
            <tbody>{[...emisOf.map(e => [e, 'Loan account'] as const), ...emisPaid.filter(e => e.loanAccountId !== a.id).map(e => [e, 'Paid from here'] as const)].map(([e, role]) => (
              <tr key={e.id + role}><td><b>{e.title}</b></td><td>{role}</td><td className="num">{inr(e.monthly)}</td><td>{e.paid}/{e.tenure}</td><td>{e.paid < e.tenure ? nextDueOf(e) : 'done'}</td></tr>))}
              {!emisOf.length && !emisPaid.length && <tr><td colSpan={5} className="muted">No EMIs linked.</td></tr>}</tbody></table></div>
          <p className="muted">Mark instalments paid from Bills → Calendar.</p>
        </Card>
      </>}

      {tab === 'cards' && a.type !== 'loan' && <>
        {a.type === 'credit_card' && <Card title="Credit card">
          <div className="stats">
            <Stat label="Outstanding" value={a.balHidden ? "🔒" : inr(Math.abs(bal))} tone="bad" />
            <Stat label="Limit" value={a.limit ? inr(a.limit) : '—'} />
            <Stat label="Available" value={a.limit ? inr(a.limit - Math.abs(bal)) : '—'} />
            <Stat label="Statement / due day" value={`${a.statementDay ?? '—'} / ${a.dueDay ?? '—'}`} />
          </div>
        </Card>}
        <CardsTab accountId={a.id} />
      </>}

      {tab === 'lns' && a.type !== 'loan' && <>
        <div className="row" style={{ margin: '.3rem 0 .6rem' }}><button onClick={() => lf ? setLf(null) : openLoanForm()}>{lf ? 'Cancel' : '＋ Add loan paid from this account'}</button></div>
        {lf && <Card title="New loan"><form onSubmit={saveLoan} className="grid">
          <label>Loan name<input required autoFocus placeholder="e.g. Car loan" value={lf.name} onChange={e => setLf({ ...lf, name: e.target.value })} /></label>
          <label>Loan bank<select value={lf.bankId} onChange={e => setLf({ ...lf, bankId: e.target.value })}>{data.banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>Loan amount ₹<input required type="number" min="1" value={lf.principal} onChange={e => setLf({ ...lf, principal: e.target.value })} /></label>
          <label>Interest % p.a.<input type="number" step="0.01" value={lf.rate} onChange={e => setLf({ ...lf, rate: e.target.value })} /></label>
          <label>Tenure (months)<input type="number" min="1" value={lf.tenure} onChange={e => setLf({ ...lf, tenure: e.target.value })} /></label>
          <label>First EMI date<DateInput  value={lf.first} onChange={e => setLf({ ...lf, first: e.target.value })} /></label>
          <label>EMI ₹ (blank = calculate)<input type="number" min="0" value={lf.emi} onChange={e => setLf({ ...lf, emi: e.target.value })} /></label>
          <p className="muted" style={{ gridColumn: '1/-1', margin: 0 }}>Owner: {nameOf.user(members, a.userId)} · EMI paid from: {a.name} ({nameOf.bank(data.banks, a.bankId)})</p>
          <div className="row"><button>Create loan</button></div>
        </form></Card>}
        {!myLoans.length && <p className="muted">No loans under this account yet.</p>}
        <div className="pb-grid">{myLoans.map(l => {
          const em = data.emis.find(e => e.loanAccountId === l.id && (e.status ?? 'active') === 'active')
          const owes = Math.abs(bal0.get(l.id) ?? 0)
          return <div key={l.id} className={`pb-card ty-loan${l.closedOn ? ' closed' : ''}`} onClick={() => nav('/accounts/' + l.id)}>
            <span className="pb-type">loan{l.closedOn ? ' · closed' : ''}</span><div className="pb-name">{l.name}</div>
            <div className="pb-bal bad">{l.balHidden ? '🔒' : 'owes ' + inr(owes)}</div>
            <div className="muted pb-sub">{l.rate != null ? l.rate + '% · ' : ''}{em ? `EMI ${inr(em.monthly)}/mo · ${em.tenure - em.paid} left` : 'No active EMI'}</div>
            {can(l.id) === 'edit' && <details className="more" onClick={e => e.stopPropagation()}><summary>⋯ Update</summary>
              <label className="muted">EMI paid from<select value={em?.accountId ?? ''} onChange={e => changePayer(l, e.target.value)}>
                <option value="">— none —</option>
                {data.accounts.filter(x => (x.type === 'savings' || x.type === 'current') && !x.closedOn && x.userId === l.userId).map(x => <option key={x.id} value={x.id}>{x.name} · {nameOf.bank(data.banks, x.bankId)}</option>)}
              </select></label>
              <label className="muted">Loan bank<select value={l.bankId} onChange={e => upsert('accounts', { ...l, bankId: e.target.value })}>
                {data.banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
              <label className="muted">Rate %<input type="number" step="0.01" defaultValue={l.rate ?? ''} onBlur={e => e.target.value !== '' && Number(e.target.value) !== l.rate && upsert('accounts', { ...l, rate: Number(e.target.value) })} /></label>
            </details>}
          </div>
        })}</div>
        {paying.length > 0 && <Card title="EMIs paid from this account for loans at other banks">
          <ul>{paying.map(l => { const em = data.emis.find(e => e.loanAccountId === l.id && (e.status ?? 'active') === 'active'); return <li key={l.id}><button className="link" onClick={() => nav('/accounts/' + l.id)}>{l.name}</button> · {nameOf.bank(data.banks, l.bankId)}{em ? ` · EMI ${inr(em.monthly)}/mo` : ''}</li> })}</ul>
        </Card>}
      </>}
      {tab === 'deps' && (() => {
        const act = myDeps.filter(d => (d.status ?? 'active') === 'active'), done = myDeps.filter(d => (d.status ?? 'active') !== 'active')
        const amt = (d: typeof myDeps[number]) => d.kind === 'RD' ? d.monthly : d.principal
        const Sec = ({ title, list }: { title: string; list: typeof myDeps }) => !list.length ? null : <Card title={`${title} (${list.length})`}>
          <table><thead><tr><th>Name</th><th>Linked account</th><th className="num">{title === 'RD' ? 'Monthly' : 'Amount'}</th><th>Rate</th><th>Started</th><th>Matures</th><th className="num">At maturity</th><th></th></tr></thead>
            <tbody>{list.map(d => <tr key={d.id}><td>{d.name}</td><td>{d.fdAccountId ? <Link className="link" to={'/accounts/' + d.fdAccountId}>open ↗</Link> : '—'}</td><td className="num">{inr(amt(d))}</td><td>{d.rate}%</td><td>{d.startDate}</td><td>{d.maturityDate}</td><td className="num">{inr(d.maturityAmount ?? 0)}</td><td><Link className="link" to="/deposits">manage</Link></td></tr>)}</tbody></table></Card>
        return <>
          <div className="stats"><Stat label="Active deposits" value={String(act.length)} /><Stat label="FD / other principal" value={inr(act.filter(d => d.kind !== 'RD').reduce((t, d) => t + d.principal, 0))} /><Stat label="RD monthly" value={inr(act.filter(d => d.kind === 'RD').reduce((t, d) => t + d.monthly, 0))} /><Stat label="Closed / matured" value={String(done.length)} /></div>
          <div className="row" style={{ margin: '.5rem 0' }}><button onClick={() => nav('/deposits?account=' + a.id + '&new=1')}>＋ Add FD / RD under this account</button></div>
          {!myDeps.length && <p className="muted">No deposits under this account yet.</p>}
          <Sec title="FD" list={act.filter(d => d.kind === 'FD')} />
          <Sec title="RD" list={act.filter(d => d.kind === 'RD')} />
          <Sec title="Other deposits" list={act.filter(d => d.kind !== 'FD' && d.kind !== 'RD')} />
          <Sec title="Closed / matured" list={done} />
        </>
      })()}
      {tab === 'links' && <>
        <Card title="Linked accounts">
          <div className="chips">{linked.map(y => <button key={y.id} className="chip link" onClick={() => nav('/accounts/' + y.id)}>↔ {y.name} · {nameOf.bank(data.banks, y.bankId)}</button>)}{!linked.length && <span className="muted">None. Link accounts from Edit.</span>}</div>
        </Card>
        <Card title="Deposits, investments & recurring">
          <ul>
            {deps.map(d => <li key={d.id}>{d.kind} <b>{d.name}</b> · {inr(d.kind === 'RD' ? d.monthly : d.principal)}{d.kind === 'RD' ? '/mo' : ''} @ {d.rate}% · matures {d.maturityDate} <Link to="/deposits">open →</Link></li>)}
            {invs.map(i => <li key={i.id}>Investment <b>{i.name}</b> · {inr(i.current)} <Link to="/investments">open →</Link></li>)}
            {recs.map(r => <li key={r.id}>{r.direction === 'in' ? '⬇' : '⬆'} {r.title} · {inr(amountOn(r, today()))} <Link to="/bills">open →</Link></li>)}
            {!deps.length && !invs.length && !recs.length && <li className="muted">Nothing else linked to this account.</li>}
          </ul>
        </Card>
      </>}

      {tab === 'info' && <>
        <Card title="Details" actions={editable && (ed ? <><button onClick={saveInfo}>Save</button> <button className="ghost" onClick={() => setEd(null)}>Cancel</button></> : <button onClick={() => setEd({})}>✎ Edit</button>)}>
          {ed ? <div className="grid-form">
            <label>Name<input defaultValue={a.name} onChange={e => setEd({ ...ed, name: e.target.value })} /></label>
            <label>Account number<input defaultValue={a.accountNo ?? ''} onChange={e => setEd({ ...ed, accountNo: e.target.value, last4: e.target.value.replace(/\D/g, '').slice(-4) || a.last4 })} /></label>
            <label>Interest / loan rate %<input type="number" step="0.01" defaultValue={a.rate ?? ''} onChange={e => setEd({ ...ed, rate: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
            <label>Opened on<DateInput  value={a.openedOn ?? ''} onChange={e => setEd({ ...ed, openedOn: e.target.value })} /></label>
            <label>Note<input defaultValue={a.note ?? ''} onChange={e => setEd({ ...ed, note: e.target.value })} /></label>
            {a.type === 'credit_card' && <><label>Limit ₹<input type="number" defaultValue={a.limit ?? ''} onChange={e => setEd({ ...ed, limit: Number(e.target.value) || undefined })} /></label>
              <label>Statement day<input type="number" min={1} max={28} defaultValue={a.statementDay ?? ''} onChange={e => setEd({ ...ed, statementDay: Number(e.target.value) || undefined })} /></label>
              <label>Due day<input type="number" min={1} max={28} defaultValue={a.dueDay ?? ''} onChange={e => setEd({ ...ed, dueDay: Number(e.target.value) || undefined })} /></label></>}
          </div> : <dl className="who" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '.2rem 1rem' }}>
            <dt>Bank</dt><dd>{nameOf.bank(data.banks, a.bankId)}</dd><dt>Owner</dt><dd>{nameOf.user(members, a.userId)}</dd>
            <dt>Account no.</dt><dd>{a.accountNo || (a.last4 ? '••••' + a.last4 : '—')}</dd><dt>Opened</dt><dd>{a.openedOn || '—'}</dd>
            <dt>Rate</dt><dd>{a.rate != null ? a.rate + '%' : '—'}</dd><dt>Opening</dt><dd>{inr(a.opening)}</dd><dt>Note</dt><dd>{a.note || '—'}</dd>
          </dl>}
          <p className="muted">Owner, bank, type, linking and sharing are managed from <Link to="/accounts">Accounts</Link>.</p>
          <div className="row">{a.closedOn ? <button className="ghost" onClick={reopen}>Reopen account</button> : <button className="ghost" onClick={close}>Close account</button>}</div>
        </Card>
        {role === 'admin' && <Card title="Delete account">
          {a.archivedOn ? <>
            <p className="muted">Archived on {a.archivedOn}. It and its entries are hidden everywhere unless “Show archived” is on.</p>
            <div className="row"><button onClick={() => { restoreAccount(a.id) }}>Restore account</button>{role === 'admin' && <button className="ghost bad" onClick={() => setDz(dz === 'erase' ? '' : 'erase')}>Erase permanently…</button>}</div>
          </> : <div className="row"><button className="ghost bad" onClick={() => setDz(dz === 'archive' ? '' : 'archive')}>Delete (archive)…</button>{role === 'admin' && <button className="ghost bad" onClick={() => setDz(dz === 'erase' ? '' : 'erase')}>Erase permanently…</button>}</div>}
          {dz && (() => {
            const fp = accountFootprint(a.id)
            const items: [string, number][] = [['Transactions', fp.txns.length], ['EMIs', fp.emis.length], ['Recurring plans', fp.recurring.length], ['Investments', fp.investments.length], ['FD / RD deposits', fp.deposits.length], ['Calendar events', fp.events.length]]
            return <div className="card" style={{ marginTop: 12 }}>
              <b>{dz === 'archive' ? 'Archive — nothing is lost, it is just hidden:' : 'Erase permanently — no trace, cannot be undone:'}</b>
              <ul>{items.map(([k, n]) => <li key={k}>{k}: <b>{n}</b></li>)}</ul>
              {dz === 'erase' && fp.otherLegs.length > 0 && <p className="bad">{fp.otherLegs.length} matching transfer entries in other accounts stay behind, so those accounts will show a one-sided transfer.</p>}
              {dz === 'erase' && fp.linkedFrom.length > 0 && <p className="muted">Links from {fp.linkedFrom.map(x => x.name).join(', ')} will be removed.</p>}
              {dz === 'erase' && fp.txns.length > 0 && <div className="scroll" style={{ maxHeight: 200 }}><table><thead><tr><th>Date</th><th>Note</th><th>Amount</th></tr></thead><tbody>{[...fp.txns].sort((x, y) => y.date.localeCompare(x.date)).slice(0, 50).map(t => <tr key={t.id}><td>{t.date}</td><td>{t.note || t.category}</td><td>{inr(signed(t))}</td></tr>)}</tbody></table>{fp.txns.length > 50 && <p className="muted">…and {fp.txns.length - 50} more.</p>}</div>}
              <div className="row"><button className="ghost bad" onClick={() => {
                if (dz === 'archive') { archiveAccount(a.id); nav('/accounts') }
                else if (confirm(`Erase ${a.name} and ${fp.txns.length} transactions forever?`)) { eraseAccount(a.id); nav('/accounts') }
              }}>{dz === 'archive' ? 'Archive account' : 'Erase everything'}</button><button className="ghost" onClick={() => setDz('')}>Cancel</button></div>
            </div>
          })()}
        </Card>}
        <Card title="Change history">
          {(a.log ?? []).length ? <div className="scroll"><table><thead><tr><th>Date</th><th>What</th><th>From</th><th>To</th></tr></thead>
            <tbody>{[...(a.log ?? [])].reverse().map((l, i) => <tr key={i}><td>{l.date}</td><td>{l.field}</td><td>{l.from || '—'}</td><td>{l.to || '—'}</td></tr>)}</tbody></table></div> : <p className="muted">No changes recorded yet.</p>}
        </Card>
      </>}
    </>
  )
}
