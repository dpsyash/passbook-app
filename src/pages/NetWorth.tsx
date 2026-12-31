import { Link, useNavigate } from 'react-router-dom'
import { occAmount, occDate } from '../components/Recurring'
import { Fragment, useMemo, useState } from 'react'
import { Card, Stat } from '../components/ui'
import { useStore, upsert, remove } from '../lib/store'
import { isFlow, balances, inr, nextDueOf, today } from '../lib/utils'

type Lens = 'assets' | 'liab' | 'inv' | 'all'
const debt = (t: string) => t === 'loan' || t === 'credit_card'

/** An EMI whose loan account is tracked is already counted through that account's balance; counting both would double the debt. */
const loanTrackedIn = (accounts: { id: string; type: string }[]) => (e: { loanAccountId?: string }) => !!e.loanAccountId && accounts.some(a => a.id === e.loanAccountId && a.type === 'loan')

export default function NetWorth() {
  const { data, members } = useStore()
  const loanTracked = loanTrackedIn(data.accounts)
  const bal = balances(data.accounts, data.txns)
  const now = new Date()
  const rows = members.map(m => {
    const accs = data.accounts.filter(a => a.userId === m.uid && !data.deposits.some(d => d.fdAccountId === a.id))
    const cash = accs.filter(a => !debt(a.type)).reduce((s, a) => s + (bal.get(a.id) ?? 0), 0)
    const loans = accs.filter(a => debt(a.type)).reduce((s, a) => s + Math.abs(bal.get(a.id) ?? 0), 0)
    const inv = data.investments.filter(i => i.userId === m.uid && (i.status ?? 'active') === 'active')
    const invested = inv.reduce((s, i) => s + i.invested, 0)
    const invValue = inv.reduce((s, i) => s + i.current, 0)
    const deps = data.deposits.filter(d => d.userId === m.uid && (d.status ?? 'active') === 'active')
    const depPut = deps.reduce((s, d) => {
      if (d.kind !== 'RD') return s + d.principal
      const st = new Date(d.startDate)
      return s + d.monthly * (Math.max(0, (now.getFullYear() - st.getFullYear()) * 12 + now.getMonth() - st.getMonth()) + 1)
    }, 0)
    const emiLeft = data.emis.filter(e => e.userId === m.uid && !loanTracked(e) && (e.status ?? 'active') === 'active').reduce((s, e) => s + Math.max(0, e.tenure - e.paid) * e.monthly, 0)
    const monthEnd = today().slice(0, 7) + '-31'
    const emiDue = data.emis.filter(e => e.userId === m.uid && (e.status ?? 'active') === 'active' && e.paid < e.tenure && nextDueOf(e) <= monthEnd)
    const emiPending = emiDue.reduce((s, e) => s + e.monthly, 0)
    const billDue = data.recurring.filter(r => r.userId === m.uid && r.active && r.direction === 'out' && r.type !== 'emi' && occDate(r, r.posted) <= monthEnd && (!r.endDate || occDate(r, r.posted) <= r.endDate))
    const billPending = billDue.reduce((s, r) => s + occAmount(r, r.posted), 0)
    const emiCommitted = data.emis.filter(e => e.userId === m.uid && (e.status ?? 'active') === 'active').reduce((s, e) => s + Math.max(0, e.tenure - e.paid) * e.monthly, 0)
    const tx = data.txns.filter(t => t.userId === m.uid && isFlow(t))
    const sum = (f: (t: (typeof tx)[number]) => boolean) => tx.filter(f).reduce((s, t) => s + t.amount, 0)
    const income = sum(t => t.direction === 'in' && t.type === 'income')
    const expenses = sum(t => t.direction === 'out' && (t.type === 'expense' || t.type === 'bill'))
    const emiPaid = sum(t => t.type === 'emi')
    const retire = inv.filter(i => ['EPF', 'NPS'].includes(i.instrument)).reduce((s, i) => s + i.current, 0)
    const gross = cash + invValue + depPut
    const liabilities = loans + emiLeft
    return { m, cash, invested: invested + depPut, invValue: invValue + depPut, gross, liabilities, net: gross - liabilities, retire, income, expenses, emiPaid, emiLeft, emiPending, billPending, emiCommitted }
  })
  const nav = useNavigate()
  const [lens, setLens] = useState<Lens | ''>('')
  const [who, setWho] = useState('')
  const [pop, setPop] = useState('')
  const pick = (l: Lens) => setLens(lens === l ? '' : l)
  const T = (k: 'emiPending' | 'billPending' | 'emiCommitted' | 'gross' | 'liabilities' | 'net' | 'invested' | 'expenses' | 'income' | 'retire' | 'cash') => rows.reduce((s, r) => s + r[k], 0)
  return (
    <>
      <div className="stats">
        <Stat label="Family gross assets" value={inr(T('gross'))} active={lens === 'assets'} onClick={() => pick('assets')} />
        <Stat tone="bad" label="Liabilities (loans + EMIs left)" value={inr(T('liabilities'))} active={lens === 'liab'} onClick={() => pick('liab')} />
        <Stat tone={T('net') >= 0 ? 'good' : 'bad'} label="Family net worth" value={inr(T('net'))} active={lens === 'all'} onClick={() => pick('all')} />
        <Stat label="Total invested" value={inr(T('invested'))} active={lens === 'inv'} onClick={() => pick('inv')} />
      </div>
      <div className="stats">
        <Stat tone={rows.some(r => r.emiPending) ? 'bad' : undefined} label="EMI due this month" value={inr(T('emiPending'))} onClick={() => nav('/bills')} />
        <Stat tone={rows.some(r => r.billPending) ? 'bad' : undefined} label="Bills pending this month" value={inr(T('billPending'))} onClick={() => nav('/bills')} />
        <Stat tone="good" label="🏦 EPF + NPS (in net worth)" value={inr(T('retire'))} onClick={() => nav('/investments')} />
        <Stat label="💵 Cash in accounts" value={inr(T('cash'))} active={lens === 'assets'} onClick={() => pick('assets')} />
        <Stat label="EMI still to pay (info only)" value={inr(T('emiCommitted'))} onClick={() => nav('/emis')} />
      </div>
      <Card title="Net worth by person">
        <div className="members">{rows.map(r => (
          <div key={r.m.uid} className={`member ${who === r.m.uid ? "on" : ""}`} style={{ cursor: 'pointer' }} onClick={() => setPop(r.m.uid)}><div className="who">
            <b>{r.m.name}</b> {r.m.details?.relation && <span className="chip">{r.m.details.relation}</span>}
            <dl>
              <dt>Cash in accounts</dt><dd>{inr(r.cash)}</dd>
              <dt>Invested</dt><dd>{inr(r.invested)}</dd>
              <dt>Investments value</dt><dd>{inr(r.invValue)}</dd>
              <dt><b>Gross assets</b></dt><dd><b>{inr(r.gross)}</b></dd>
              <dt>Loans / cards</dt><dd>{inr(r.liabilities - r.emiLeft)}</dd>
              <dt>EMIs remaining (not on a loan account)</dt><dd>{inr(r.emiLeft)}</dd>
              <dt>EMI due this month</dt><dd className={r.emiPending ? 'bad' : ''}>{inr(r.emiPending)}</dd>
              <dt>Bills pending this month</dt><dd className={r.billPending ? 'bad' : ''}>{inr(r.billPending)}</dd>
              <dt>EMI still to pay (info, all months)</dt><dd className="muted">{inr(r.emiCommitted)}</dd>
              <dt><b>Net worth</b></dt><dd className={r.net >= 0 ? 'good' : 'bad'}><b>{inr(r.net)}</b></dd>
              <dt>Income (all time)</dt><dd>{inr(r.income)}</dd>
              <dt>Expenses &amp; bills</dt><dd>{inr(r.expenses)}</dd>
              <dt>EMIs paid</dt><dd>{inr(r.emiPaid)}</dd>
              <dt>Savings rate</dt><dd>{r.income ? Math.round(((r.income - r.expenses - r.emiPaid) / r.income) * 100) + '%' : '—'}</dd>
            </dl>
            <small className="muted">Tap for full details</small></div></div>))}</div>
        <p className="muted">Gross = account balances + investments + FD/RD. Net = gross − loans/cards − EMIs not tracked on a loan account. An EMI linked to a loan account is counted once, through the account; its remaining instalments are shown separately as information.</p>
      </Card>
      {rows.filter(r => r.m.uid === pop).map(r => (
        <div key={r.m.uid} className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) setPop('') }}>
          <div className="modal" role="dialog" aria-label={r.m.name}>
            <div className="modal-head"><h3>{r.m.name}</h3><button className="ghost" onClick={() => setPop('')}>✕</button></div>
            <div className="modal-body npop">
<dl>
              <dt>Cash in accounts</dt><dd>{inr(r.cash)}</dd>
              <dt>Invested</dt><dd>{inr(r.invested)}</dd>
              <dt>Investments value</dt><dd>{inr(r.invValue)}</dd>
              <dt><b>Gross assets</b></dt><dd><b>{inr(r.gross)}</b></dd>
              <dt>Loans / cards</dt><dd>{inr(r.liabilities - r.emiLeft)}</dd>
              <dt>EMIs remaining (not on a loan account)</dt><dd>{inr(r.emiLeft)}</dd>
              <dt>EMI due this month</dt><dd className={r.emiPending ? 'bad' : ''}>{inr(r.emiPending)}</dd>
              <dt>Bills pending this month</dt><dd className={r.billPending ? 'bad' : ''}>{inr(r.billPending)}</dd>
              <dt>EMI still to pay (info, all months)</dt><dd className="muted">{inr(r.emiCommitted)}</dd>
              <dt><b>Net worth</b></dt><dd className={r.net >= 0 ? 'good' : 'bad'}><b>{inr(r.net)}</b></dd>
              <dt>Income (all time)</dt><dd>{inr(r.income)}</dd>
              <dt>Expenses &amp; bills</dt><dd>{inr(r.expenses)}</dd>
              <dt>EMIs paid</dt><dd>{inr(r.emiPaid)}</dd>
              <dt>Savings rate</dt><dd>{r.income ? Math.round(((r.income - r.expenses - r.emiPaid) / r.income) * 100) + '%' : '—'}</dd>
            </dl>
              <button className="ghost" onClick={() => { setWho(r.m.uid); setLens(l => l || 'all'); setPop('') }}>See all items →</button>
            </div>
          </div>
        </div>))}
      {lens && <Items lens={lens} who={who} setWho={setWho} bal={bal} close={() => { setLens(''); setWho('') }} setLens={setLens} />}
    </>
  )
}

type Kind = 'Account' | 'Investment' | 'Deposit' | 'EMI'
interface Row { key: string; kind: Kind; id: string; userId: string; name: string; sub: string; value: number; liab: boolean; active: boolean; note: string }

function Items({ lens, who, setWho, bal, close, setLens }: { lens: Lens; who: string; setWho: (w: string) => void; bal: Map<string, number>; close: () => void; setLens: (l: Lens) => void }) {
  const { data, members } = useStore()
  const loanTracked = loanTrackedIn(data.accounts)
  const [kind, setKind] = useState('')
  const [q, setQ] = useState('')
  const [st, setSt] = useState('active')
  const [sort, setSort] = useState<'value' | 'name'>('value')
  const [edit, setEdit] = useState('')
  const [f, setF] = useState<Record<string, string>>({})
  const linkFor = (r: Row) => {
    const acc = r.kind === 'Account' ? r.id
      : r.kind === 'EMI' ? data.emis.find(e => e.id === r.id)?.loanAccountId || data.emis.find(e => e.id === r.id)?.accountId
      : r.kind === 'Deposit' ? data.deposits.find(d => d.id === r.id)?.fdAccountId || data.deposits.find(d => d.id === r.id)?.accountId
      : data.investments.find(i => i.id === r.id)?.accountId
    return acc && data.accounts.some(a => a.id === acc) ? `/accounts/${acc}${r.kind === 'EMI' ? '?tab=loan' : ''}` : ''
  }
  const owner = (id: string) => members.find(m => m.uid === id)?.name ?? '—'
  const now = new Date()

  const rows = useMemo(() => {
    const out: Row[] = []
    data.accounts.filter(a => !a.balHidden && !data.deposits.some(d => d.fdAccountId === a.id)).forEach(a => {
      const b = bal.get(a.id) ?? 0, l = debt(a.type)
      out.push({ key: 'a' + a.id, kind: 'Account', id: a.id, userId: a.userId, name: a.name, sub: a.type, value: l ? Math.abs(b) : b, liab: l, active: !a.closedOn, note: a.note ?? '' })
    })
    data.investments.forEach(i => out.push({ key: 'i' + i.id, kind: 'Investment', id: i.id, userId: i.userId, name: i.name, sub: i.instrument, value: i.current, liab: false, active: (i.status ?? 'active') === 'active', note: i.note ?? '' }))
    data.deposits.forEach(d => {
      const st0 = new Date(d.startDate)
      const v = d.kind === 'RD' ? d.monthly * (Math.max(0, (now.getFullYear() - st0.getFullYear()) * 12 + now.getMonth() - st0.getMonth()) + 1) : d.principal
      out.push({ key: 'd' + d.id, kind: 'Deposit', id: d.id, userId: d.userId, name: d.name, sub: `${d.kind} ${d.rate}%`, value: v, liab: false, active: (d.status ?? 'active') === 'active', note: d.note ?? '' })
    })
    data.emis.forEach(e => out.push({ key: 'e' + e.id, kind: 'EMI', id: e.id, userId: e.userId, name: e.title, sub: `${inr(e.monthly)}/mo · ${Math.max(0, e.tenure - e.paid)} left${loanTracked(e) ? ' · counted in its loan account' : ''}`, value: loanTracked(e) ? 0 : Math.max(0, e.tenure - e.paid) * e.monthly, liab: true, active: (e.status ?? 'active') === 'active' && e.paid < e.tenure, note: '' }))
    return out
  }, [data, bal])

  const shown = rows.filter(r => {
    if (lens === 'assets' && r.liab) return false
    if (lens === 'liab' && !r.liab) return false
    if (lens === 'inv' && r.kind !== 'Investment' && r.kind !== 'Deposit') return false
    if (who && r.userId !== who) return false
    if (kind && r.kind !== kind) return false
    if (st === 'active' && !r.active) return false
    if (st === 'closed' && r.active) return false
    if (q && !(r.name + ' ' + r.sub + ' ' + r.note).toLowerCase().includes(q.toLowerCase())) return false
    return true
  }).sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : b.value - a.value)
  const total = shown.reduce((s, r) => s + (r.liab ? -r.value : r.value), 0)

  const open = (r: Row) => {
    setEdit(r.key)
    if (r.kind === 'Account') { const a = data.accounts.find(x => x.id === r.id)!; setF({ name: a.name, opening: String(a.opening), note: a.note ?? '' }) }
    if (r.kind === 'Investment') { const i = data.investments.find(x => x.id === r.id)!; setF({ name: i.name, invested: String(i.invested), current: String(i.current), note: i.note ?? '' }) }
    if (r.kind === 'Deposit') { const d = data.deposits.find(x => x.id === r.id)!; setF({ name: d.name, principal: String(d.principal), monthly: String(d.monthly), rate: String(d.rate), note: d.note ?? '' }) }
    if (r.kind === 'EMI') { const e = data.emis.find(x => x.id === r.id)!; setF({ name: e.title, monthly: String(e.monthly), tenure: String(e.tenure), rate: String(e.rate) }) }
  }
  const n = (k: string) => Number(f[k]) || 0
  const t0 = new Date().toISOString().slice(0, 10)
  const save = (r: Row) => {
    if (r.kind === 'Account') { const a = data.accounts.find(x => x.id === r.id)!; upsert('accounts', { ...a, name: f.name || a.name, opening: n('opening'), note: f.note, ...(n('opening') !== a.opening ? { log: [...(a.log ?? []), { date: t0, field: 'opening', from: String(a.opening), to: String(n('opening')) }] } : {}) }) }
    if (r.kind === 'Investment') { const i = data.investments.find(x => x.id === r.id)!; upsert('investments', { ...i, name: f.name || i.name, invested: n('invested'), current: n('current'), note: f.note }) }
    if (r.kind === 'Deposit') { const d = data.deposits.find(x => x.id === r.id)!; upsert('deposits', { ...d, name: f.name || d.name, principal: n('principal'), monthly: n('monthly'), rate: n('rate'), note: f.note }) }
    if (r.kind === 'EMI') { const e = data.emis.find(x => x.id === r.id)!; upsert('emis', { ...e, title: f.name || e.title, monthly: n('monthly'), tenure: Math.max(e.paid, n('tenure')), rate: n('rate') }) }
    setEdit('')
  }
  const toggle = (r: Row) => {
    const on = r.active
    if (r.kind === 'Account') { const a = data.accounts.find(x => x.id === r.id)!; const { closedOn: _c, ...rest } = a; upsert('accounts', on ? { ...a, closedOn: t0 } : rest) }
    if (r.kind === 'Investment') { const i = data.investments.find(x => x.id === r.id)!; upsert('investments', { ...i, status: on ? 'closed' : 'active', closedDate: on ? t0 : undefined } as typeof i) }
    if (r.kind === 'Deposit') { const d = data.deposits.find(x => x.id === r.id)!; upsert('deposits', { ...d, status: on ? 'closed' : 'active', closedDate: on ? t0 : undefined } as typeof d) }
    if (r.kind === 'EMI') { const e = data.emis.find(x => x.id === r.id)!; upsert('emis', { ...e, status: on ? 'closed' : 'active' }) }
  }
  const del = (r: Row) => {
    if (!confirm(`Delete ${r.kind.toLowerCase()} "${r.name}"?`)) return
    remove(r.kind === 'Investment' ? 'investments' : r.kind === 'Deposit' ? 'deposits' : 'emis', r.id)
  }
  const inp = (k: string, label: string, num = false) => <label>{label}<input type={num ? 'number' : 'text'} value={f[k] ?? ''} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>
  const title = { assets: 'Assets', liab: 'Liabilities', inv: 'Investments & deposits', all: 'Everything (net worth)' }[lens]

  return (
    <Card title={`${title}${who ? ' · ' + owner(who) : ''}`}>
      <div className="filters">
        <select value={lens} onChange={e => setLens(e.target.value as Lens)}>
          <option value="all">Everything</option><option value="assets">Assets</option><option value="liab">Liabilities</option><option value="inv">Invested</option>
        </select>
        <select value={who} onChange={e => setWho(e.target.value)}><option value="">All people</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
        <select value={kind} onChange={e => setKind(e.target.value)}><option value="">All types</option><option>Account</option><option>Investment</option><option>Deposit</option><option>EMI</option></select>
        <select value={st} onChange={e => setSt(e.target.value)}><option value="active">Active</option><option value="closed">Closed</option><option value="">Both</option></select>
        <select value={sort} onChange={e => setSort(e.target.value as 'value' | 'name')}><option value="value">Sort: amount</option><option value="name">Sort: name</option></select>
        <input placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn" onClick={close}>✕ Close</button>
      </div>
      <p className="muted">{shown.length} items · net {inr(total)}</p>
      <table>
        <thead><tr><th>Name</th><th>Type</th><th>Owner</th><th className="num">Amount</th><th>Actions</th></tr></thead>
        <tbody>
          {shown.map(r => (
            <Fragment key={r.key}>
              <tr>
                <td><b>{r.name}</b><div className="muted">{r.sub}{r.note ? ' · ' + r.note : ''}</div></td>
                <td>{r.kind}</td><td>{owner(r.userId)}</td>
                <td className={`num ${r.liab ? 'bad' : ''}`}>{r.liab ? '−' : ''}{inr(r.value)}</td>
                <td>{linkFor(r) && <><Link className="btn" to={linkFor(r)}>View details ↗</Link> </>}<button onClick={() => edit === r.key ? setEdit('') : open(r)}>✎ Edit</button> <button onClick={() => toggle(r)}>{r.active ? 'Close' : 'Reopen'}</button>{r.kind !== 'Account' && <> <button onClick={() => del(r)}>🗑</button></>}</td>
              </tr>
              {edit === r.key && <tr><td colSpan={5}>
                <div className="grid">
                  {inp('name', 'Name')}
                  {r.kind === 'Account' && inp('opening', 'Opening balance', true)}
                  {r.kind === 'Investment' && <>{inp('invested', 'Invested', true)}{inp('current', 'Current value', true)}</>}
                  {r.kind === 'Deposit' && <>{inp('principal', 'Principal', true)}{inp('monthly', 'Monthly (RD)', true)}{inp('rate', 'Rate %', true)}</>}
                  {r.kind === 'EMI' && <>{inp('monthly', 'Monthly', true)}{inp('tenure', 'Tenure (months)', true)}{inp('rate', 'Rate %', true)}</>}
                  {r.kind !== 'EMI' && inp('note', 'Note')}
                </div>
                <p><button className="btn primary" onClick={() => save(r)}>Save</button> <button onClick={() => setEdit('')}>Cancel</button></p>
              </td></tr>}
            </Fragment>
          ))}
          {!shown.length && <tr><td colSpan={5} className="muted">Nothing matches these filters.</td></tr>}
        </tbody>
      </table>
      <p className="muted">Changes reach the database when you press Update.</p>
    </Card>
  )
}
