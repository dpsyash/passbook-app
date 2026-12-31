import { Link } from 'react-router-dom'
import { FormEvent, useState } from 'react'
import { useFieldCatalog } from '../lib/fieldCatalog'
import ExtraFields from '../components/ExtraFields'
import AccountPicker, { payable } from '../components/AccountPicker'
import { Card, DateInput, FormCard } from '../components/ui'
import { useAuth } from '../lib/auth'
import { newId, remove, upsert, upsertTxn, useStore, isAdmin } from '../lib/store'
import { deriveValues, useInvTypes } from '../lib/invTypes'
import { FieldDef, Investment, Status } from '../lib/types'
import { accLabel, inr, nameOf, today } from '../lib/utils'

export default function Investments() {
  const { data, members } = useStore()
  const { me } = useAuth()
  const blank = (): Investment => ({ id: newId(), userId: me?.uid ?? '', name: '', instrument: 'Mutual fund', invested: 0, current: 0, date: today() })
  const [i, setI] = useState<Investment>(blank())
  const [formOpen, setFormOpen] = useState(false)
  const [status, setStatus] = useState('active')
  const [kind, setKind] = useState('')
  const inv = useInvTypes()
  const cat = useFieldCatalog()
  const KINDS = inv.types.map(t => t.name)
  if (!KINDS.includes(i.instrument) && i.instrument) KINDS.push(i.instrument)
  const fields = inv.types.find(t => t.name === i.instrument)?.fields ?? []
  const setDetail = (fl: FieldDef, val: string | number | boolean) => {
    const details = { ...(i.details ?? {}), [fl.id]: val }
    const dv = deriveValues(fields, details)
    setI({ ...i, details, ...(dv.invested !== undefined ? { invested: dv.invested } : {}), ...(dv.current !== undefined ? { current: dv.current } : {}) })
  }
  const summary = (x: Investment) => (inv.types.find(t => t.name === x.instrument)?.fields ?? []).filter(fl => x.details?.[fl.id] !== undefined && x.details[fl.id] !== '').slice(0, 4)
    .map(fl => `${fl.label}: ${fl.type === 'money' ? inr(Number(x.details![fl.id])) : fl.type === 'checkbox' ? (x.details![fl.id] ? 'Yes' : 'No') : x.details![fl.id]}`).join(' · ')
  const list = data.investments.filter(x => (!status || (x.status ?? 'active') === status) && (!kind || x.instrument === kind))
  function closeIt(x: Investment) {
    const v = window.prompt('Sale / redemption amount (₹)', String(x.current))
    if (v === null) return
    upsert('investments', { ...x, status: 'closed', closedDate: today(), closedAmount: Number(v) || 0 })
    if (x.accountId && Number(v) > 0) log(x, 'in', Number(v), 'sold')
  }

  const byUser = members.map(m => {
    const mine = list.filter(x => x.userId === m.uid)
    return { m, invested: mine.reduce((a, x) => a + x.invested, 0), current: mine.reduce((a, x) => a + x.current, 0) }
  })

  const deps = data.deposits.filter(x => (x.status ?? 'active') === 'active')
  const put = (x: (typeof deps)[number]) => x.kind === 'RD'
    ? x.monthly * (Math.max(0, (new Date().getFullYear() - new Date(x.startDate).getFullYear()) * 12 + new Date().getMonth() - new Date(x.startDate).getMonth()) + 1)
    : x.principal
  const act = list.filter(x => (x.status ?? 'active') === 'active')
  const rows = new Map<string, { invested: number; current: number; n: number }>()
  const add = (k: string, inv: number, cur: number) => { const r = rows.get(k) ?? { invested: 0, current: 0, n: 0 }; r.invested += inv; r.current += cur; r.n++; rows.set(k, r) }
  act.forEach(x => add(x.instrument, x.invested, x.current))
  if (!kind) deps.forEach(x => add(x.kind, put(x), x.maturityAmount || put(x)))
  const tot = [...rows.values()].reduce((a, r) => ({ invested: a.invested + r.invested, current: a.current + r.current }), { invested: 0, current: 0 })

  function log(x: Investment, direction: 'in' | 'out', amount: number, note: string) {
    upsertTxn({ id: newId(), accountId: x.accountId!, userId: x.userId, date: today(), amount, direction, type: 'investment', category: x.instrument, note: `${note}: ${x.name}`, tags: [x.instrument.toLowerCase()] })
  }
  function save(e: FormEvent) {
    e.preventDefault()
    const isNew = !data.investments.some(x => x.id === i.id)
    upsert('investments', i)
    if (isNew && i.accountId && i.invested > 0) log(i, 'out', i.invested, 'bought')
    setI(blank()); setFormOpen(false)
  }

  return (
    <>
      <Card title="Full portfolio by type (investments + FD / RD)">
        <div className="scroll"><table>
          <thead><tr><th>Type</th><th className="num">Items</th><th className="num">Invested</th><th className="num">Current / maturity</th></tr></thead>
          <tbody>{[...rows].map(([k, r]) => <tr key={k}><td>{k}</td><td className="num">{r.n}</td><td className="num">{inr(r.invested)}</td><td className="num">{inr(r.current)}</td></tr>)}
            <tr><td><b>Total</b></td><td /><td className="num"><b>{inr(tot.invested)}</b></td><td className="num"><b>{inr(tot.current)}</b></td></tr></tbody>
        </table></div>
        <p className="muted">FD / RD / PPF come from the FD / RD tab (current = maturity value); everything else is added here.</p>
      </Card>
      <Card title="Investments by person">
        <div className="scroll"><table>
          <thead><tr><th>Person</th><th className="num">Invested</th><th className="num">Current</th><th className="num">Gain / loss</th></tr></thead>
          <tbody>{byUser.map(({ m, invested, current }) => (
            <tr key={m.uid}><td>{m.name}</td><td className="num">{inr(invested)}</td><td className="num">{inr(current)}</td>
              <td className={`num ${current >= invested ? 'good' : 'bad'}`}>{inr(current - invested)}</td></tr>))}</tbody>
        </table></div>
      </Card>
      <FormCard open={formOpen} addLabel="＋ Add investment" onAdd={() => { setI(blank()); setFormOpen(true) }} onClose={() => { setI(blank()); setFormOpen(false) }} title={data.investments.some(x => x.id === i.id) ? 'Edit investment' : 'Add investment'}>
        <form className="grid-form" onSubmit={save}>
          <label>Name<input value={i.name} onChange={e => setI({ ...i, name: e.target.value })} required placeholder="Nifty 50 index fund" /></label>
          <ExtraFields value={i.extras} onChange={x => setI({ ...i, extras: x })} />
          <AccountPicker label="Paid from account (logs in passbook)" owner={i.userId} accounts={data.accounts.filter(a => a.type === 'savings' || a.type === 'current')} value={i.accountId ?? ''} allowNone="None — don't log transactions" onChange={id => setI({ ...i, accountId: id })} />
          <label>Category<select value={i.instrument} onChange={e => {
            if (e.target.value === '__new') { const n = window.prompt('New category name (e.g. Art, Chit fund)'); if (n?.trim()) setI({ ...i, instrument: inv.addCustom(n), details: {} }); return }
            setI({ ...i, instrument: e.target.value, details: {} })
          }}>{KINDS.map(k => <option key={k}>{k}</option>)}<option value="__new">➕ New category…</option></select></label>
          <label>Person
            <select value={i.userId} onChange={e => setI({ ...i, userId: e.target.value, accountId: '' })}>
              {members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}
            </select>
          </label>
          {fields.map(fl => {
            const val = i.details?.[fl.id]
            const lab = <>{fl.label}{fl.required ? ' *' : ''}{fl.role ? <span className="muted"> · auto-calculates value</span> : null}</>
            if (fl.type === 'checkbox') return <label key={fl.id} className="inline"><input type="checkbox" checked={!!val} onChange={e => setDetail(fl, e.target.checked)} />{fl.label}</label>
            if (fl.type === 'select') return <label key={fl.id}>{lab}<select required={fl.required} value={String(val ?? '')} onChange={e => setDetail(fl, e.target.value)}><option value="">—</option>{(fl.options ?? []).map(o => <option key={o}>{o}</option>)}</select></label>
            if (fl.type === 'account') return <AccountPicker key={fl.id} owner={i.userId} label={fl.label} accounts={data.accounts.filter(payable)} value={String(val ?? '')} allowNone="None" onChange={id => setDetail(fl, id)} />
            const num = fl.type === 'number' || fl.type === 'money'
            return <label key={fl.id}>{lab}<input required={fl.required} type={num ? 'number' : fl.type === 'date' ? 'date' : 'text'} step={num ? 'any' : undefined} value={String(val ?? '')} onChange={e => setDetail(fl, num && e.target.value !== '' ? Number(e.target.value) : e.target.value)} /></label>
          })}
          <label>Invested ₹<input type="number" step="0.01" value={i.invested || ''} onChange={e => setI({ ...i, invested: Number(e.target.value) })} required /></label>
          <label>Current value ₹<input type="number" step="0.01" value={i.current || ''} onChange={e => setI({ ...i, current: Number(e.target.value) })} required /></label>
          <label>Date<DateInput  value={i.date} onChange={e => setI({ ...i, date: e.target.value })} /></label>
          <label>Status<select value={i.status ?? 'active'} onChange={e => setI({ ...i, status: e.target.value as Status })}><option value="active">Active</option><option value="closed">Closed</option></select></label>
          <label>Note<input value={i.note ?? ''} onChange={e => setI({ ...i, note: e.target.value })} /></label>
          <div className="row"><button>Save</button></div>
        </form>
      </FormCard>
      <Card title="All investments" actions={<div className="row">
        <select value={status} onChange={e => setStatus(e.target.value)}><option value="">All status</option><option value="active">Active</option><option value="closed">Closed</option></select>
        <select value={kind} onChange={e => setKind(e.target.value)}><option value="">All kinds</option>{KINDS.map(k => <option key={k}>{k}</option>)}</select></div>}>
        <div className="scroll"><table>
          <thead><tr><th>Name</th><th>Instrument</th><th>Person</th><th>Date</th><th>Status</th><th className="num">Invested</th><th className="num">Current</th><th /></tr></thead>
          <tbody>{list.map(x => (
            <tr key={x.id}><td>{x.name}{x.extras && Object.values(x.extras).some(Boolean) && <div className="muted">{Object.entries(x.extras).filter(([, val]) => val).map(([k, val]) => `${cat.get(k)?.label ?? k}: ${val}`).join(' · ')}</div>}{summary(x) && <div className="muted">{summary(x)}</div>}</td><td>{x.instrument}</td><td>{nameOf.user(members, x.userId)}</td><td>{x.date}</td><td>{x.status ?? 'active'}{x.closedAmount ? ` (${inr(x.closedAmount)})` : ''}</td>
              <td className="num">{inr(x.invested)}</td><td className="num">{inr(x.current)}</td>
              <td className="row">{x.accountId && <Link className="link" to={`/accounts/${x.accountId}`}>View details ↗</Link>}{(x.status ?? 'active') === 'active' ? <button className="link" onClick={() => closeIt(x)}>Close / sell</button> : <button className="link" onClick={() => upsert('investments', { ...x, status: 'active', closedDate: '', closedAmount: 0 })}>Reopen</button>}
                <button className="link" onClick={() => { setI(x); setFormOpen(true) }}>Edit</button>
                {isAdmin() && <button className="link" onClick={() => window.confirm('Delete?') && remove('investments', x.id)}>Delete</button>}</td></tr>))}</tbody>
        </table></div>
      </Card>
    </>
  )
}
