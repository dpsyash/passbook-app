import { Link, useSearchParams } from 'react-router-dom'
import { FormEvent, useEffect, useState } from 'react'
import { useFieldCatalog } from '../lib/fieldCatalog'
import ExtraFields from '../components/ExtraFields'
import AccountPicker, { payable } from '../components/AccountPicker'
import { Card, Stat, DateInput } from '../components/ui'
import DepositTracker from '../components/DepositTracker'
import { useAuth } from '../lib/auth'
import { newId, postTransfer, remove, upsert, upsertTxn, useStore, wouldOverdraw, isAdmin, getState } from '../lib/store'
import { Account, Deposit, Payout, Status } from '../lib/types'
import { accLabel, addMonths, balances, fdMaturity, inr, monthsDiff, nameOf, PREMIUM_MONTHS, premiumDates, rdMaturity, today } from '../lib/utils'

const KINDS: Deposit['kind'][] = ['FD', 'RD', 'PPF', 'Bond', 'Policy', 'Savings scheme', 'Other']

export default function Deposits() {
  const { data, members } = useStore()
  const { me } = useAuth()
  const cat = useFieldCatalog()
  const [sp, setSp] = useSearchParams()
  const accFilter = sp.get('account') ?? ''
  const accF = data.accounts.find(a => a.id === accFilter)
  const blank = (): Deposit => ({
    id: newId(), userId: me?.uid ?? '', bankId: data.banks[0]?.id ?? '', kind: 'FD', name: '',
    principal: 0, monthly: 0, rate: 7, tenure: 12, startDate: today(), maturityDate: today(), maturityAmount: 0, autoPay: false,
  })
  const [d, setD] = useState<Deposit>(blank())
  const [kind, setKind] = useState('')
  const [tracker, setTracker] = useState(false)
  const [user, setUser] = useState('')
  const [status, setStatus] = useState<string>('active')
  const list = data.deposits.filter(x => (!accFilter || x.accountId === accFilter) && (!kind || x.kind === kind) && (!user || x.userId === user) && (!status || (x.status ?? 'active') === status))
    .sort((a, b) => a.maturityDate.localeCompare(b.maturityDate))
  const invested = (x: Deposit) => (x.kind === 'RD' ? x.monthly * Math.max(0, monthsDiff(x.startDate, today()) + 1) : x.principal)
  const total = list.reduce((a, x) => a + invested(x), 0)
  const maturity = list.reduce((a, x) => a + x.maturityAmount, 0)

  function closeIt(x: Deposit, st: Status) {
    const pending = (x.payouts ?? []).filter(p => !p.paid)
    const v = window.prompt('Amount received (₹)', String(pending.length ? pending.reduce((s, p) => s + p.interest + p.principal, 0) : x.maturityAmount || x.principal))
    if (v === null) return
    const got = Number(v) || 0
    const fd = x.fdAccountId ? data.accounts.find(a => a.id === x.fdAccountId) : undefined
    if (fd && x.accountId) {
      const held = balances(data.accounts, data.txns).get(fd.id) ?? 0
      const diff = Math.round((got - held) * 100) / 100
      const base = { userId: fd.userId, accountId: fd.id, date: today(), category: x.kind, tags: [x.kind.toLowerCase()] }
      if (diff > 0) upsertTxn({ ...base, id: newId(), amount: diff, direction: 'in', type: 'income', category: 'Interest', note: `${x.kind} interest: ${x.name}` })
      else if (diff < 0) upsertTxn({ ...base, id: newId(), amount: -diff, direction: 'out', type: 'expense', category: 'Penalty / loss', note: `${x.kind} shortfall: ${x.name}` })
      if (got > 0 && !postTransfer(fd.id, x.accountId, got, today(), `${x.kind} ${st === 'matured' ? 'matured' : 'closed early'}: ${x.name}`)) return
      upsert('accounts', { ...fd, closedOn: today(), log: [...(fd.log ?? []), { date: today(), field: `${x.kind} ${st}`, from: '', to: inr(got) }] })
    } else if (x.accountId && got > 0) log(x, 'in', got, st === 'matured' ? `${x.kind} matured` : `${x.kind} closed early`)
    upsert('deposits', { ...x, status: st, closedDate: today(), closedAmount: got, payouts: (x.payouts ?? []).map(p => p.paid ? p : { ...p, paid: today() }) })
  }

  function log(x: Deposit, direction: 'in' | 'out', amount: number, note: string) {
    if (x.fdAccountId && x.accountId) {
      if (direction === 'out') postTransfer(x.accountId, x.fdAccountId, amount, today(), `${note}: ${x.name}`)
      else postTransfer(x.fdAccountId, x.accountId, amount, today(), `${note}: ${x.name}`)
      return
    }
    upsertTxn({ id: newId(), accountId: x.accountId!, userId: x.userId, date: today(), amount, direction, type: 'investment', category: x.kind, note: `${note}: ${x.name}`, tags: [x.kind.toLowerCase()] })
  }
  const payInstalment = (x: Deposit) => log(x, 'out', x.monthly, 'RD instalment')
  const payPremium = (x: Deposit) => {
    if (!x.premium || !window.confirm(`Pay premium ${inr(x.premium)} for ${x.name}?`)) return
    log(x, 'out', x.premium, 'Policy premium')
    upsert('deposits', { ...x, principal: x.principal + x.premium })
  }
  /** Credit one scheduled payout: interest/bonus as income, principal as a transfer back from the deposit's own account. */
  function receivePayout(x: Deposit, p: Payout) {
    const to = x.payoutAccountId || x.accountId
    if (!to) { alert('Pick the account the payout is credited to (edit this deposit).'); return }
    const dest = data.accounts.find(a => a.id === to)
    if (!window.confirm(`Credit ${inr(p.interest + p.principal)} (interest ${inr(p.interest)}, principal ${inr(p.principal)}) to ${dest?.name ?? 'account'}?`)) return
    const note = `${x.kind} payout: ${x.name}`
    if (p.principal > 0) {
      if (x.fdAccountId) { if (!postTransfer(x.fdAccountId, to, p.principal, today(), `${note} (principal)`)) return }
      else upsertTxn({ id: newId(), accountId: to, userId: x.userId, date: today(), amount: p.principal, direction: 'in', type: 'income', category: x.kind, note: `${note} (principal)`, tags: [x.kind.toLowerCase()] })
    }
    if (p.interest > 0) upsertTxn({ id: newId(), accountId: to, userId: x.userId, date: today(), amount: p.interest, direction: 'in', type: 'income', category: 'Interest', note: `${note} (interest)`, tags: [x.kind.toLowerCase()] })
    upsert('deposits', { ...x, payouts: (x.payouts ?? []).map(z => z.id === p.id ? { ...z, paid: today() } : z) })
  }

  // recompute dependent fields whenever an input driving them changes
  const calc = (n: Deposit): Deposit => {
    const months = n.tenure ?? 0
    const sched = (n.payouts ?? []).reduce((s, p) => s + p.interest + p.principal, 0)
    const maturityDate = months > 0 ? addMonths(n.startDate, months) : n.maturityDate
    const amt = n.kind === 'RD' ? rdMaturity(n.monthly, n.rate, months)
      : n.kind === 'FD' ? fdMaturity(n.principal, n.rate, months) : n.maturityAmount
    const fromSchedule = !['FD', 'RD'].includes(n.kind) && n.kind !== 'Policy' && sched > 0
    return { ...n, maturityDate, maturityAmount: fromSchedule ? sched : months > 0 ? amt : n.maturityAmount }
  }
  const set = (patch: Partial<Deposit>) => setD(calc({ ...d, ...patch }))
  const monthsLeft = monthsDiff(today(), d.maturityDate)
  const editing = data.deposits.some(x => x.id === d.id)
  const [showForm, setShowForm] = useState(false)
  useEffect(() => {
    if (sp.get('new') && accF) {
      setD(v => ({ ...blank(), userId: accF.userId, bankId: accF.bankId, accountId: accF.id, id: v.id }))
      setShowForm(true)
      setSp({ account: accF.id }, { replace: true })
    }
  }, [])
  const openForm = () => { setShowForm(true); setTimeout(() => document.getElementById('dep-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }
  const isRD = d.kind === 'RD'
  const auto = d.kind === 'FD' || d.kind === 'RD'
  const [manual, setManual] = useState(false)
  const investedTotal = isRD ? d.monthly * (d.tenure ?? 0) : d.principal
  const autoName = (x: Deposit) => { const ac = data.accounts.find(z => z.id === x.accountId); return `${x.kind} · ${nameOf.bank(data.banks, ac?.bankId ?? x.bankId)}${ac?.last4 ? ' ••' + ac.last4 : ''}` }
  const pickKind = (k: Deposit['kind']) => { setManual(false); setD(calc({ ...d, kind: k, principal: k === 'RD' ? 0 : d.principal, monthly: k === 'RD' ? d.monthly : 0 })) }

  const [gen, setGen] = useState({ every: 6, interest: 0 })
  const setPayouts = (payouts: Payout[]) => set({ payouts })
  const editPayout = (id: string, patch: Partial<Payout>) => setPayouts((d.payouts ?? []).map(p => p.id === id ? { ...p, ...patch } : p))
  /** Regular coupons from the start date until maturity; the principal comes back with the last one. */
  function generate() {
    const out: Payout[] = []
    for (let k = 1; k < 600; k++) {
      const dt = addMonths(d.startDate, k * gen.every)
      if (dt > d.maturityDate) break
      out.push({ id: newId(), date: dt, interest: gen.interest, principal: 0 })
    }
    if (!out.length || out[out.length - 1].date < d.maturityDate) out.push({ id: newId(), date: d.maturityDate, interest: out.length ? 0 : gen.interest, principal: 0 })
    out[out.length - 1].principal = d.principal
    setPayouts([...(d.payouts ?? []).filter(p => p.paid), ...out])
  }

  function save(e: FormEvent) {
    e.preventDefault()
    if (!d.bankId) { alert('Pick a bank or linked account.'); return }
    const isNew = !data.deposits.some(x => x.id === d.id)
    const bankId = data.accounts.find(x => x.id === d.accountId)?.bankId ?? d.bankId
    const dep = { ...d, bankId, name: d.name.trim() || autoName({ ...d, bankId }) }
    const opening = dep.kind === 'RD' ? dep.monthly : dep.principal
    if (!isNew) {
      const fd = dep.fdAccountId ? data.accounts.find(z => z.id === dep.fdAccountId) : undefined
      if (fd) upsert('accounts', { ...fd, name: dep.name, rate: dep.rate })
      upsert('deposits', dep)
      setD(blank()); setManual(false); setShowForm(false)
      return
    }
    // every deposit is its own account, linked to the savings account it is funded from
    let sv: Account | undefined = dep.accountId ? data.accounts.find(z => z.id === dep.accountId) : getState().data.accounts.find(z => z.userId === dep.userId && z.bankId === bankId && z.type === 'savings' && !z.closedOn)
    if (sv && wouldOverdraw(sv.id, opening)) {
      if (dep.accountId) { alert(`${sv.name} doesn't have ₹${opening.toLocaleString('en-IN')} — add funds first, or pick another savings account.`); return }
      // Auto mode: assume the bank's savings account funded it, so cover the shortfall in its opening balance
      const short = opening - (data.txns.reduce((t, x) => (x.accountId === sv!.id ? t + (x.direction === 'in' ? x.amount : -x.amount) : t), sv.opening))
      sv = { ...sv, opening: sv.opening + short, note: `${sv.note ? sv.note + ' · ' : ''}Opening raised by ₹${short.toLocaleString('en-IN')} to fund ${dep.name}` }
    }
    if (!sv) {
      sv = { id: newId(), userId: dep.userId, bankId, name: `${nameOf.bank(data.banks, bankId)} Savings`, type: 'savings', last4: '', opening, openedOn: dep.startDate, note: `Auto-created for ${dep.name}. Opening balance assumes the funds for this ${dep.kind} — edit if different.` }
    }
    const fdId = newId()
    const fd: Account = { id: fdId, userId: dep.userId, bankId, name: dep.name, type: 'investment', last4: '', opening: 0, openedOn: dep.startDate, rate: dep.rate, linked: [sv.id], note: `${dep.kind} · funded from ${sv.name}` }
    upsert('accounts', { ...sv, linked: Array.from(new Set([...(sv.linked ?? []), fdId])) })
    upsert('accounts', fd)
    upsert('deposits', { ...dep, bankId, accountId: sv.id, fdAccountId: fdId })
    if (opening > 0) postTransfer(sv.id, fdId, opening, dep.startDate, `${dep.kind} opened: ${dep.name}`)
    setD(blank()); setManual(false); setShowForm(false)
  }

  return (
    <>
      <div className="stats">
        <Stat label="Deposits" value={String(list.length)} />
        <Stat label="Invested so far" value={inr(total)} />
        <Stat label="Maturity value" value={inr(maturity)} tone="good" />
        <Stat label="Interest expected" value={inr(maturity - total)} tone="good" />
      </div>
      {accF && <div className="row between card" style={{ marginBottom: 8 }}><span>🏦 Deposits under <b>{accF.name}</b> · {list.filter(z => z.kind === 'FD').length} FD · {list.filter(z => z.kind === 'RD').length} RD · {list.length} total</span><span><Link className="link" to={'/accounts/' + accF.id}>Open account ↗</Link> <button className="ghost" onClick={() => setSp({})}>Show all</button></span></div>}
      <div className="row" style={{ marginBottom: 8, gap: '.5rem' }}><button onClick={openForm}>＋ Add deposit</button><button className={tracker ? '' : 'ghost'} onClick={() => setTracker(!tracker)}>📈 Returns tracker</button></div>
      {tracker && <DepositTracker list={list} />}
      <Card title="FD / RD / bonds / policies / schemes" actions={
        <div className="row">
          <select value={user} onChange={e => setUser(e.target.value)}><option value="">All people</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
          <select value={status} onChange={e => setStatus(e.target.value)}><option value="">All status</option><option value="active">Active</option><option value="matured">Matured</option><option value="closed">Closed</option></select>
          <select value={kind} onChange={e => setKind(e.target.value)}><option value="">All kinds</option>{KINDS.map(k => <option key={k}>{k}</option>)}</select>
        </div>}>
        <div className="scroll"><table>
          <thead><tr><th>Name</th><th>Kind</th><th>Person</th><th>Bank</th><th className="num">Amount</th><th>Rate</th><th>Status</th><th>Matures</th><th>Days left</th><th className="num">Maturity</th><th /></tr></thead>
          <tbody>{list.map(x => {
            const days = Math.ceil((new Date(x.maturityDate).getTime() - Date.now()) / 864e5)
            return (
              <tr key={x.id}><td>{x.name}{x.extras && Object.values(x.extras).some(Boolean) && <div className="muted">{Object.entries(x.extras).filter(([, v]) => v).map(([k, v]) => `${cat.get(k)?.label ?? k}: ${v}`).join(' · ')}</div>}{(() => { const n = (x.payouts ?? []).filter(p => !p.paid).sort((a, b) => a.date.localeCompare(b.date))[0]; return n ? <div className="muted">Next payout {n.date} · {inr(n.interest + n.principal)}</div> : null })()}</td><td>{x.kind}{x.autoPay ? ' · auto' : ''}</td><td>{nameOf.user(members, x.userId)}</td><td>{nameOf.bank(data.banks, x.bankId)}</td>
                <td className="num">{inr(x.kind === 'RD' ? x.monthly : x.principal)}{x.kind === 'RD' ? '/mo' : ''}{x.kind === 'Policy' && x.premium ? <div className="muted">premium {inr(x.premium)}/{x.premiumFreq ?? 'yearly'}</div> : null}</td><td>{x.rate}%</td><td>{x.status ?? 'active'}{x.closedAmount ? ` (${inr(x.closedAmount)})` : ''}</td><td>{x.maturityDate}</td>
                <td className={days <= 30 ? 'bad' : ''}>{days < 0 ? 'matured' : days}</td><td className="num">{inr(x.maturityAmount)}</td>
                <td className="row">
                  {(x.fdAccountId || x.accountId) && <Link className="link" to={`/accounts/${x.fdAccountId || x.accountId}`}>View details ↗</Link>}
                  {(x.status ?? 'active') === 'active' && <>
                    {(() => { const n = (x.payouts ?? []).filter(p => !p.paid).sort((a, b) => a.date.localeCompare(b.date))[0]; return n ? <button className="link" onClick={() => receivePayout(x, n)}>Receive payout</button> : null })()}
                    {x.kind === 'Policy' && x.premium && x.accountId && <button className="link" onClick={() => payPremium(x)}>Pay premium</button>}
                    {x.kind === 'RD' && x.accountId && <button className="link" onClick={() => payInstalment(x)}>Pay instalment</button>}</>}
                  <button className="link" onClick={() => { setD(x); openForm() }}>Edit</button>
                  <details className="more"><summary>⋯</summary><div className="more-menu">
                    {(x.status ?? 'active') === 'active' ? <>
                      <button className="link" onClick={() => closeIt(x, 'matured')}>Mark matured</button>
                      <button className="link" onClick={() => closeIt(x, 'closed')}>Close early</button></>
                      : <button className="link" onClick={() => upsert('deposits', { ...x, status: 'active', closedDate: '', closedAmount: 0 })}>Reopen</button>}
                    {isAdmin() && <button className="link bad" onClick={() => window.confirm('Delete?') && remove('deposits', x.id)}>Delete</button>}</div></details></td></tr>)
          })}</tbody>
        </table></div>
      </Card>
      {(showForm || editing) ? <div id="dep-form"><Card title={editing ? `Edit ${d.kind}` : 'Add deposit'} actions={<button className="ghost" onClick={() => { setD(blank()); setManual(false); setShowForm(false) }}>{editing ? 'Cancel' : 'Close'}</button>}>
        <div className="tabs">
          {KINDS.map(k => <button key={k} type="button" className={d.kind === k ? 'on' : 'ghost'} onClick={() => pickKind(k)}>{k}</button>)}
        </div>
        <form className="grid-form" onSubmit={save}>
          <label>Person<select value={d.userId} onChange={e => setD({ ...d, userId: e.target.value, accountId: '' })}>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></label>
          <AccountPicker label="Linked savings account" accounts={data.accounts.filter(a => (a.type === 'savings' || a.type === 'current') && !a.closedOn && a.userId === d.userId)} value={d.accountId ?? ''} allowNone="Auto — use this bank's savings, or create one"
            onChange={id => setD({ ...d, accountId: id, bankId: data.accounts.find(x => x.id === id)?.bankId ?? d.bankId })} />
          {!d.accountId && <label>Bank<select required value={d.bankId} onChange={e => setD({ ...d, bankId: e.target.value })}>{data.banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <label>Name <span className="muted">(optional)</span><input placeholder={autoName(d)} value={d.name} onChange={e => setD({ ...d, name: e.target.value })} /></label>
          <ExtraFields value={d.extras} onChange={x => setD({ ...d, extras: x })} />
          {isRD
            ? <label>Monthly instalment ₹<input required type="number" min="1" value={d.monthly || ''} onChange={e => set({ monthly: Number(e.target.value) })} /></label>
            : <label>{d.kind === 'FD' ? 'Deposit amount ₹' : 'Amount deposited ₹'}<input required type="number" min="1" value={d.principal || ''} onChange={e => set({ principal: Number(e.target.value) })} /></label>}
          {d.kind === 'Policy' && <>
            <label>Premium ₹<input type="number" min="0" value={d.premium ?? ''} onChange={e => set({ premium: Number(e.target.value) })} /></label>
            <label>Premium frequency<select value={d.premiumFreq ?? 'yearly'} onChange={e => set({ premiumFreq: e.target.value as Deposit['premiumFreq'] })}>{Object.keys(PREMIUM_MONTHS).map(k => <option key={k}>{k}</option>)}</select></label>
          </>}
          <label>{d.kind === 'Bond' ? 'Coupon / interest rate % p.a.' : 'Interest rate % p.a.'}<input type="number" step="0.01" value={d.rate} onChange={e => set({ rate: Number(e.target.value) })} /></label>
          <label>Start date<DateInput required  value={d.startDate} onChange={e => set({ startDate: e.target.value })} /></label>
          <label>Tenure (months)<input type="number" min="0" value={d.tenure ?? ''} onChange={e => set({ tenure: Number(e.target.value) })} /></label>
          <div className="panel" style={{ gridColumn: '1/-1', margin: 0 }}>
            <b>Auto-calculated</b>
            <div className="stats" style={{ marginTop: '.4rem' }}>
              <div className="stat"><span className="muted">Matures on</span><b>{d.maturityDate}</b><span className="muted">{monthsLeft} months left</span></div>
              <div className="stat"><span className="muted">{isRD ? 'Total instalments' : 'Invested'}</span><b>{inr(investedTotal)}</b></div>
              <div className="stat"><span className="muted">Maturity value</span><b>{inr(d.maturityAmount)}</b></div>
              <div className="stat"><span className="muted">Interest</span><b className="ok">{inr(Math.max(0, d.maturityAmount - investedTotal))}</b></div>
            </div>
            <label className="inline"><input type="checkbox" checked={manual || !auto} disabled={!auto} onChange={e => setManual(e.target.checked)} />{auto ? 'Enter maturity date / amount myself (bank certificate)' : 'This type is entered manually'}</label>
            {(manual || !auto) && (
              <div className="grid-form">
                <label>Maturity date<DateInput  value={d.maturityDate} onChange={e => setD({ ...d, maturityDate: e.target.value, tenure: monthsDiff(d.startDate, e.target.value) })} /></label>
                <label>Maturity amount ₹<input type="number" value={d.maturityAmount || ''} onChange={e => setD({ ...d, maturityAmount: Number(e.target.value) })} /></label>
              </div>)}
            <p className="muted" style={{ margin: '.3rem 0 0' }}>Quarterly compounding. Opening logs a debit in the linked account{isRD ? ' (first instalment)' : ''}; maturing or closing logs a credit.</p>
          </div>
          <details style={{ gridColumn: '1/-1' }} open={['Bond', 'Policy', 'Other'].includes(d.kind) || !!d.payouts?.length}><summary className="muted">Payout schedule (interest / principal / bonus credited to an account)</summary>
            <div className="grid-form">
              <AccountPicker label="Credit payouts to" accounts={data.accounts.filter(a => (a.type === 'savings' || a.type === 'current') && !a.closedOn && a.userId === d.userId)} value={d.payoutAccountId ?? ''} allowNone="Same as linked savings account"
                onChange={id => setD({ ...d, payoutAccountId: id })} />
              <label>Every (months)<input type="number" min="1" value={gen.every} onChange={e => setGen({ ...gen, every: Math.max(1, Number(e.target.value)) })} /></label>
              <label>Interest each payout ₹<input type="number" min="0" value={gen.interest || ''} onChange={e => setGen({ ...gen, interest: Number(e.target.value) })} /></label>
              <div className="row"><button type="button" className="ghost" onClick={generate}>Generate till maturity (principal on last)</button></div>
            </div>
            {(d.payouts ?? []).sort((a, b) => a.date.localeCompare(b.date)).map(p => (
              <div key={p.id} className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                <DateInput  disabled={!!p.paid} value={p.date} onChange={e => editPayout(p.id, { date: e.target.value })} />
                <input type="number" min="0" disabled={!!p.paid} style={{ width: 120 }} placeholder="Interest ₹" value={p.interest || ''} onChange={e => editPayout(p.id, { interest: Number(e.target.value) })} />
                <input type="number" min="0" disabled={!!p.paid} style={{ width: 120 }} placeholder="Principal ₹" value={p.principal || ''} onChange={e => editPayout(p.id, { principal: Number(e.target.value) })} />
                {p.paid ? <span className="ok">received {p.paid}</span> : <button type="button" className="link" onClick={() => setPayouts((d.payouts ?? []).filter(z => z.id !== p.id))}>Remove</button>}
              </div>))}
            <button type="button" className="ghost" style={{ marginTop: 6 }} onClick={() => setPayouts([...(d.payouts ?? []), { id: newId(), date: d.maturityDate, interest: 0, principal: 0 }])}>+ Add payout</button>
            <p className="muted" style={{ margin: '.3rem 0 0' }}>Receiving a payout credits interest as income and principal as a transfer back from this deposit. Maturity value = total of all payouts.</p>
          </details>
          <details style={{ gridColumn: '1/-1' }}><summary className="muted">More options</summary>
            <div className="grid-form">
              <label>Status<select value={d.status ?? 'active'} onChange={e => setD({ ...d, status: e.target.value as Status })}><option value="active">Active</option><option value="matured">Matured</option><option value="closed">Closed</option></select></label>
              <label>Note<input value={d.note ?? ''} onChange={e => setD({ ...d, note: e.target.value })} /></label>
              <label className="inline"><input type="checkbox" checked={d.autoPay} onChange={e => setD({ ...d, autoPay: e.target.checked })} />{isRD ? 'Auto-debit instalments' : 'Auto-renew on maturity'}</label>
            </div>
          </details>
          <div className="row"><button>{editing ? 'Save changes' : `Add ${d.kind}`}</button></div>
        </form>
      </Card></div> : <p className="muted" style={{ textAlign: 'center' }}>Need to add one? <button className="link" onClick={openForm}>＋ Add FD / RD / bond / policy</button></p>}
    </>
  )
}

