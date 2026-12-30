import { Link } from 'react-router-dom'
import { FormEvent, useState } from 'react'
import AccountPicker, { payable } from '../components/AccountPicker'
import { Card, Stat } from '../components/ui'
import { useAuth } from '../lib/auth'
import { newId, postTransfer, remove, upsert, upsertTxn, useStore, wouldOverdraw } from '../lib/store'
import { Account, Deposit, Status } from '../lib/types'
import { accLabel, addMonths, balances, fdMaturity, inr, monthsDiff, nameOf, rdMaturity, today } from '../lib/utils'

const KINDS: Deposit['kind'][] = ['FD', 'RD', 'PPF', 'Savings scheme', 'Other']

export default function Deposits() {
  const { data, members } = useStore()
  const { me } = useAuth()
  const blank = (): Deposit => ({
    id: newId(), userId: me?.uid ?? '', bankId: data.banks[0]?.id ?? '', kind: 'FD', name: '',
    principal: 0, monthly: 0, rate: 7, tenure: 12, startDate: today(), maturityDate: today(), maturityAmount: 0, autoPay: false,
  })
  const [d, setD] = useState<Deposit>(blank())
  const [kind, setKind] = useState('')
  const [user, setUser] = useState('')
  const [status, setStatus] = useState<string>('active')
  const list = data.deposits.filter(x => (!kind || x.kind === kind) && (!user || x.userId === user) && (!status || (x.status ?? 'active') === status))
    .sort((a, b) => a.maturityDate.localeCompare(b.maturityDate))
  const invested = (x: Deposit) => (x.kind === 'RD' ? x.monthly * Math.max(0, monthsDiff(x.startDate, today()) + 1) : x.principal)
  const total = list.reduce((a, x) => a + invested(x), 0)
  const maturity = list.reduce((a, x) => a + x.maturityAmount, 0)

  function closeIt(x: Deposit, st: Status) {
    const v = window.prompt('Amount received (₹)', String(x.maturityAmount || x.principal))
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
    upsert('deposits', { ...x, status: st, closedDate: today(), closedAmount: got })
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

  // recompute dependent fields whenever an input driving them changes
  const calc = (n: Deposit): Deposit => {
    const months = n.tenure ?? 0
    const maturityDate = months > 0 ? addMonths(n.startDate, months) : n.maturityDate
    const amt = n.kind === 'RD' ? rdMaturity(n.monthly, n.rate, months)
      : n.kind === 'FD' ? fdMaturity(n.principal, n.rate, months) : n.maturityAmount
    return { ...n, maturityDate, maturityAmount: months > 0 ? amt : n.maturityAmount }
  }
  const set = (patch: Partial<Deposit>) => setD(calc({ ...d, ...patch }))
  const monthsLeft = monthsDiff(today(), d.maturityDate)
  const editing = data.deposits.some(x => x.id === d.id)
  const isRD = d.kind === 'RD'
  const auto = d.kind === 'FD' || d.kind === 'RD'
  const [manual, setManual] = useState(false)
  const investedTotal = isRD ? d.monthly * (d.tenure ?? 0) : d.principal
  const autoName = (x: Deposit) => { const ac = data.accounts.find(z => z.id === x.accountId); return `${x.kind} · ${nameOf.bank(data.banks, ac?.bankId ?? x.bankId)}${ac?.last4 ? ' ••' + ac.last4 : ''}` }
  const pickKind = (k: Deposit['kind']) => { setManual(false); setD(calc({ ...d, kind: k, principal: k === 'RD' ? 0 : d.principal, monthly: k === 'RD' ? d.monthly : 0 })) }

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
      setD(blank()); setManual(false)
      return
    }
    // every deposit is its own account, linked to the savings account it is funded from
    let sv: Account | undefined = dep.accountId ? data.accounts.find(z => z.id === dep.accountId) : data.accounts.find(z => z.userId === dep.userId && z.bankId === bankId && z.type === 'savings' && !z.closedOn)
    if (sv && wouldOverdraw(sv.id, opening)) { alert(`${sv.name} doesn't have ₹${opening.toLocaleString('en-IN')} — add funds first, or pick another savings account.`); return }
    if (!sv) {
      sv = { id: newId(), userId: dep.userId, bankId, name: 'Savings', type: 'savings', last4: '', opening, openedOn: dep.startDate, note: `Auto-created for ${dep.name}. Opening balance assumes the funds for this ${dep.kind} — edit if different.` }
    }
    const fdId = newId()
    const fd: Account = { id: fdId, userId: dep.userId, bankId, name: dep.name, type: 'investment', last4: '', opening: 0, openedOn: dep.startDate, rate: dep.rate, linked: [sv.id], note: `${dep.kind} · funded from ${sv.name}` }
    upsert('accounts', { ...sv, linked: Array.from(new Set([...(sv.linked ?? []), fdId])) })
    upsert('accounts', fd)
    upsert('deposits', { ...dep, bankId, accountId: sv.id, fdAccountId: fdId })
    if (opening > 0) postTransfer(sv.id, fdId, opening, dep.startDate, `${dep.kind} opened: ${dep.name}`)
    setD(blank()); setManual(false)
  }

  return (
    <>
      <div className="stats">
        <Stat label="Deposits" value={String(list.length)} />
        <Stat label="Invested so far" value={inr(total)} />
        <Stat label="Maturity value" value={inr(maturity)} tone="good" />
        <Stat label="Interest expected" value={inr(maturity - total)} tone="good" />
      </div>
      <Card title="FD / RD / savings schemes" actions={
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
              <tr key={x.id}><td>{x.name}</td><td>{x.kind}{x.autoPay ? ' · auto' : ''}</td><td>{nameOf.user(members, x.userId)}</td><td>{nameOf.bank(data.banks, x.bankId)}</td>
                <td className="num">{inr(x.kind === 'RD' ? x.monthly : x.principal)}{x.kind === 'RD' ? '/mo' : ''}</td><td>{x.rate}%</td><td>{x.status ?? 'active'}{x.closedAmount ? ` (${inr(x.closedAmount)})` : ''}</td><td>{x.maturityDate}</td>
                <td className={days <= 30 ? 'bad' : ''}>{days < 0 ? 'matured' : days}</td><td className="num">{inr(x.maturityAmount)}</td>
                <td className="row">
                  {(x.fdAccountId || x.accountId) && <Link className="link" to={`/accounts/${x.fdAccountId || x.accountId}`}>View details ↗</Link>}
                  {(x.status ?? 'active') === 'active' ? <>
                    {x.kind === 'RD' && x.accountId && <button className="link" onClick={() => payInstalment(x)}>Pay instalment</button>}
                    <button className="link" onClick={() => closeIt(x, 'matured')}>Mark matured</button>
                    <button className="link" onClick={() => closeIt(x, 'closed')}>Close early</button></>
                    : <button className="link" onClick={() => upsert('deposits', { ...x, status: 'active', closedDate: '', closedAmount: 0 })}>Reopen</button>}
                  <button className="link" onClick={() => { setD(x); window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }) }}>Edit</button>
                  <button className="link" onClick={() => window.confirm('Delete?') && remove('deposits', x.id)}>Delete</button></td></tr>)
          })}</tbody>
        </table></div>
      </Card>
      <Card title={editing ? `Edit ${d.kind}` : 'Add deposit'} actions={editing ? <button className="ghost" onClick={() => setD(blank())}>Cancel</button> : undefined}>
        <div className="tabs">
          {KINDS.map(k => <button key={k} type="button" className={d.kind === k ? 'on' : 'ghost'} onClick={() => pickKind(k)}>{k}</button>)}
        </div>
        <form className="grid-form" onSubmit={save}>
          <label>Person<select value={d.userId} onChange={e => setD({ ...d, userId: e.target.value, accountId: '' })}>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></label>
          <AccountPicker label="Linked savings account" accounts={data.accounts.filter(a => (a.type === 'savings' || a.type === 'current') && !a.closedOn && a.userId === d.userId)} value={d.accountId ?? ''} allowNone="Auto — use this bank's savings, or create one"
            onChange={id => setD({ ...d, accountId: id, bankId: data.accounts.find(x => x.id === id)?.bankId ?? d.bankId })} />
          {!d.accountId && <label>Bank<select required value={d.bankId} onChange={e => setD({ ...d, bankId: e.target.value })}>{data.banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <label>Name <span className="muted">(optional)</span><input placeholder={autoName(d)} value={d.name} onChange={e => setD({ ...d, name: e.target.value })} /></label>
          {isRD
            ? <label>Monthly instalment ₹<input required type="number" min="1" value={d.monthly || ''} onChange={e => set({ monthly: Number(e.target.value) })} /></label>
            : <label>{d.kind === 'FD' ? 'Deposit amount ₹' : 'Amount deposited ₹'}<input required type="number" min="1" value={d.principal || ''} onChange={e => set({ principal: Number(e.target.value) })} /></label>}
          <label>Interest rate % p.a.<input required type="number" step="0.01" value={d.rate} onChange={e => set({ rate: Number(e.target.value) })} /></label>
          <label>Start date<input required type="date" value={d.startDate} onChange={e => set({ startDate: e.target.value })} /></label>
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
                <label>Maturity date<input type="date" value={d.maturityDate} onChange={e => setD({ ...d, maturityDate: e.target.value, tenure: monthsDiff(d.startDate, e.target.value) })} /></label>
                <label>Maturity amount ₹<input type="number" value={d.maturityAmount || ''} onChange={e => setD({ ...d, maturityAmount: Number(e.target.value) })} /></label>
              </div>)}
            <p className="muted" style={{ margin: '.3rem 0 0' }}>Quarterly compounding. Opening logs a debit in the linked account{isRD ? ' (first instalment)' : ''}; maturing or closing logs a credit.</p>
          </div>
          <details style={{ gridColumn: '1/-1' }}><summary className="muted">More options</summary>
            <div className="grid-form">
              <label>Status<select value={d.status ?? 'active'} onChange={e => setD({ ...d, status: e.target.value as Status })}><option value="active">Active</option><option value="matured">Matured</option><option value="closed">Closed</option></select></label>
              <label>Note<input value={d.note ?? ''} onChange={e => setD({ ...d, note: e.target.value })} /></label>
              <label className="inline"><input type="checkbox" checked={d.autoPay} onChange={e => setD({ ...d, autoPay: e.target.checked })} />{isRD ? 'Auto-debit instalments' : 'Auto-renew on maturity'}</label>
            </div>
          </details>
          <div className="row"><button>{editing ? 'Save changes' : `Add ${d.kind}`}</button></div>
        </form>
      </Card>
    </>
  )
}

