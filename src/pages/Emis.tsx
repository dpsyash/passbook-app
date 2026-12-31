import { Link } from 'react-router-dom'
import { FormEvent, useState } from 'react'
import AccountPicker, { loansOnly, payable } from '../components/AccountPicker'
import { Card, DateInput, FormCard } from '../components/ui'
import { useAuth } from '../lib/auth'
import { newId, postEmi, withRevision, remove, upsert, useStore, isAdmin } from '../lib/store'
import { Emi } from '../lib/types'
import { accLabel, addMonths, emiFor, dueAt, FREQS, daysUntil, inr, nameOf, nextDueOf, today } from '../lib/utils'


/** Posts every EMI instalment that fell due (for EMIs with auto-post on). Ids are deterministic, so re-running never duplicates. */
export function autoPostEmis(emis: Emi[]) {
  const t0 = today()
  emis.filter(x => x.auto && x.accountId && (x.status ?? 'active') === 'active').forEach(x => {
    let paid = x.paid
    for (let k = paid + 1; k <= x.tenure; k++) {
      const due = k === x.paid + 1 && x.nextDue ? x.nextDue : dueAt(x, k - 1)
      if (due > t0) break
      if (!postEmi(x, k, due, true)) break
      paid = k
    }
    if (paid !== x.paid) upsert('emis', { ...x, paid, nextDue: undefined, snooze: undefined })
  })
}

export default function Emis() {
  const { data, members } = useStore()
  const { me } = useAuth()
  const blank = (): Emi => ({ id: newId(), userId: me?.uid ?? '', accountId: '', title: '', principal: 0, rate: 0, tenure: 12, monthly: 0, dueDay: 5, billDate: today(), freq: 'monthly', startDate: today(), paid: 0 })
  const [e, setE] = useState<Emi>(blank())
  const [show, setShow] = useState('')
  const [who, setWho] = useState('')
  const list = data.emis.filter(x => (!who || x.userId === who) && (!show || (show === 'due' ? (x.status ?? 'active') === 'active' && x.paid < x.tenure && daysUntil(nextDueOf(x)) <= 7 : (x.status ?? 'active') === show)))
    .sort((a, b) => nextDueOf(a).localeCompare(nextDueOf(b)))
  const [manual, setManual] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const upd = (patch: Partial<Emi>) => setE(prev => {
    const n = { ...prev, ...patch }
    return manual && !('principal' in patch || 'rate' in patch || 'tenure' in patch) ? n : { ...n, monthly: Math.round(emiFor(n.principal, n.rate, n.tenure)) }
  })
  const total = e.monthly * e.tenure

  function save(ev: FormEvent) {
    ev.preventDefault()
    const next = { ...e, monthly: e.monthly || Math.round(emiFor(e.principal, e.rate, e.tenure)) }
    const old = data.emis.find(x => x.id === e.id)
    upsert('emis', !old ? (next.loanAccountId ? withRevision(null, next, 'opening', next.startDate) : next)
      : old.monthly !== next.monthly || old.tenure !== next.tenure ? withRevision(old, next, 'review', today(), { note: 'Edited on EMIs tab' }) : next)
    setE(blank()); setFormOpen(false)
  }

  function markPaid(x: Emi) {
    if ((x.accountId || x.loanAccountId) && !postEmi(x, x.paid + 1, today(), false)) return
    upsert('emis', { ...x, paid: x.paid + 1, nextDue: undefined, snooze: undefined, status: x.paid + 1 >= x.tenure ? 'closed' : x.status })
  }

  return (
    <>
      <Card title="EMIs & recurring bills" actions={
        <div className="row">
          <select value={show} onChange={ev => setShow(ev.target.value)}>
            <option value="">All</option><option value="active">Active</option><option value="paused">Paused</option><option value="closed">Closed</option><option value="due">Due ≤ 7 days / overdue</option>
          </select>
          <select value={who} onChange={ev => setWho(ev.target.value)}><option value="">Everyone</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
        </div>}>
        {list.length === 0 ? <p className="muted">Nothing matches.</p> : <div className="emis">{list.map(x => {
          const st = x.status ?? 'active'
          const due = nextDueOf(x), d = daysUntil(due)
          const snoozed = !!x.snooze && x.snooze > today()
          const pct = Math.round((x.paid / Math.max(1, x.tenure)) * 100)
          const tone = st !== 'active' ? 'muted' : d < 0 ? 'bad' : d <= 3 ? 'warn' : 'good'
          return (
            <div key={x.id} className={`emi ${tone}`}>
              <div className="row between">
                <b>{x.title}</b>
                <span className="chip">{st}</span>
              </div>
              <div className="muted">{nameOf.user(members, x.userId)} · {inr(x.monthly)}/{({ weekly: 'wk', quarterly: 'qtr', halfyearly: '6mo', yearly: 'yr', custom: `${x.every ?? 30}d` } as Record<string, string>)[x.freq ?? ''] ?? 'mo'}{x.auto ? ' · auto-post' : ''}</div>
              <div className="bar"><i style={{ width: pct + '%' }} /></div>
              <div className="muted">{x.paid}/{x.tenure} paid · outstanding {inr(Math.max(0, x.tenure - x.paid) * x.monthly)}</div>
              {x.rate > 0 && x.paid < x.tenure && (() => {
                let bal = x.principal
                for (let k = 0; k < x.paid; k++) bal -= Math.max(0, x.monthly - bal * x.rate / 1200)
                bal = Math.max(0, bal)
                const i = Math.min(x.monthly, bal * x.rate / 1200)
                return <div className="muted">Next instalment: interest <b className="c-int">{inr(Math.round(i))}</b> + principal <b className="c-prin">{inr(Math.round(Math.min(bal, x.monthly - i)))}</b> · principal left ≈ <b className="c-owe">{inr(Math.round(bal))}</b></div>
              })()}
              {(() => {
                let due = 0
                while (due < x.tenure && dueAt(x, due) <= today()) due++
                const left = Math.max(0, x.tenure - due), behind = due - x.paid
                return <div className="muted">Started {x.startDate} · by calendar {due}/{x.tenure} due, {left} remaining · ends {dueAt(x, x.tenure - 1)}{behind > 0 ? <b className="bad"> · {behind} not marked paid</b> : ''}</div>
              })()}
              {st === 'active' && x.paid < x.tenure && (
                <p className={tone} style={{ margin: '.4rem 0' }}>
                  Next due <b>{due}</b> — {d < 0 ? `${-d} days overdue` : d === 0 ? 'today' : `in ${d} days`}{snoozed ? ` · reminder snoozed until ${x.snooze}` : ''}
                </p>)}
              <div className="row">
                <button disabled={x.paid >= x.tenure || st === 'closed'} onClick={() => markPaid(x)}>✓ Paid{x.accountId ? ' + log' : ''}</button>
                <select value="" title="Shift next bill date by months" onChange={ev => ev.target.value && upsert('emis', { ...x, nextDue: addMonths(due, Number(ev.target.value)) })}>
                  <option value="">↔ Shift months</option>{[-1, 1, 2, 3, 6].map(n => <option key={n} value={n}>{n > 0 ? '+' : ''}{n} mo</option>)}
                </select>
                <select value="" title="Remind me later" onChange={ev => ev.target.value && upsert('emis', { ...x, snooze: new Date(Date.now() + Number(ev.target.value) * 864e5).toISOString().slice(0, 10) })}>
                  <option value="">⏰ Remind later</option><option value="1">Tomorrow</option><option value="3">In 3 days</option><option value="7">In a week</option>
                </select>
                <DateInput  title="Change next due date" value={due} onChange={ev => ev.target.value && upsert('emis', { ...x, nextDue: ev.target.value, snooze: undefined })} />
                <select value={st} title="Status" onChange={ev => upsert('emis', { ...x, status: ev.target.value as Emi['status'] })}>
                  <option value="active">Active</option><option value="paused">Paused</option><option value="closed">Closed</option>
                </select>
                {(x.loanAccountId || x.accountId) && <Link className="link" to={`/accounts/${x.loanAccountId || x.accountId}${x.loanAccountId ? '?tab=loan' : ''}`}>View details ↗</Link>}
                <button className="link" onClick={() => { setE(x); setFormOpen(true) }}>Edit</button>
                {isAdmin() && <button className="link" onClick={() => window.confirm('Delete?') && remove('emis', x.id)}>Delete</button>}
              </div>
            </div>)
        })}</div>}
      </Card>
      <FormCard open={formOpen} addLabel="＋ Add EMI / bill" onAdd={() => { setE(blank()); setFormOpen(true) }} onClose={() => { setE(blank()); setFormOpen(false) }} title={data.emis.some(x => x.id === e.id) ? 'Edit EMI / bill' : 'Add EMI / bill'}>
        <form className="grid-form" onSubmit={save}>
          <label>Title<input value={e.title} onChange={ev => setE({ ...e, title: ev.target.value })} required placeholder="Home loan, Electricity…" /></label>
          <label>Person
            <select value={e.userId} onChange={ev => setE({ ...e, userId: ev.target.value })}>
              {members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}
            </select>
          </label>
          <AccountPicker label="Loan account (optional)" accounts={data.accounts.filter(loansOnly)} value={e.loanAccountId ?? ''} allowNone="— none / not a bank loan —" onChange={id => setE({ ...e, loanAccountId: id || undefined })} />
          <AccountPicker label="Pay from" accounts={data.accounts.filter(payable)} value={e.accountId} allowNone="— none —" onChange={id => setE({ ...e, accountId: id })} />
          <label>Principal ₹<input type="number" value={e.principal || ''} onChange={ev => { setManual(false); upd({ principal: Number(ev.target.value) }) }} /></label>
          <label>Rate % p.a.<input type="number" step="0.01" value={e.rate} onChange={ev => { setManual(false); upd({ rate: Number(ev.target.value) }) }} /></label>
          <label>Tenure (instalments)<input type="number" min="1" value={e.tenure} onChange={ev => { setManual(false); upd({ tenure: Number(ev.target.value) }) }} /></label>
          <label>Monthly ₹ (auto-calculated)<input type="number" value={e.monthly || ''} onChange={ev => { setManual(true); setE({ ...e, monthly: Number(ev.target.value) }) }} /></label>
          <label>Bill date (first)<DateInput  value={e.billDate ?? ''} onChange={ev => setE({ ...e, billDate: ev.target.value, dueDay: Number(ev.target.value.slice(8, 10)) || e.dueDay })} /></label>
          <label>Repeats<select value={e.freq ?? 'monthly'} onChange={ev => setE({ ...e, freq: ev.target.value as Emi['freq'] })}>{FREQS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {e.freq === 'custom' && <label>Every (days)<input type="number" min="1" value={e.every ?? 30} onChange={ev => setE({ ...e, every: Number(ev.target.value) })} /></label>}
          <p className="muted" style={{ gridColumn: '1/-1', margin: 0 }}>EMI = P·r·(1+r)^n / ((1+r)^n − 1), r = rate/12. Total payable {inr(total)} · interest {inr(Math.max(0, total - e.principal))} · last instalment {addMonths(e.startDate, Math.max(0, e.tenure - 1))}.</p>
          <label className="inline"><input type="checkbox" checked={!!e.auto} onChange={ev => setE({ ...e, auto: ev.target.checked })} />Auto-post on each bill date (needs an account)</label>
          <label>Paid so far<input type="number" min="0" value={e.paid} onChange={ev => setE({ ...e, paid: Number(ev.target.value) })} /></label>
          <div className="row"><button>Save</button></div>
        </form>
      </FormCard>
    </>
  )
}
