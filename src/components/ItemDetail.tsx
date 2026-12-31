import { useEffect, useState } from 'react'
import { dueOf, amountOn, occAmount, occDate } from './Recurring'
import { useCategories } from '../lib/categories'
import { editTxn, newId, remove, reverseTxn, upsert, upsertTxn, useStore, isAdmin } from '../lib/store'
import type { CalEvent, Emi, Recurring, Txn } from '../lib/types'
import { DateInput } from './ui'
import { accLabel, addDays, dueAt, inr, nextDueOf, today } from '../lib/utils'

export type DetailRef = { t: 'emi' | 'rec' | 'card' | 'txn' | 'event'; id: string; date?: string }

interface Props {
  d: DetailRef
  back: () => void
  editEvent: (e: CalEvent) => void
  payEmi: (id: string) => void
  payRec: (id: string, k: number, post: boolean) => void
  payCard: (id: string) => void
}

const FREQ: Recurring['freq'][] = ['weekly', 'monthly', 'quarterly', 'halfyearly', 'yearly']

type Edit = { amount: number; date: string; note: string; scope: 'one' | 'future' }

/** Corrects a posted entry without touching any other one: category/note edit in place; amount/date post a corrected entry then reverse the old one. */
function correct(t: Txn, v: { amount: number; date: string; category: string; note: string }) {
  if (v.amount === t.amount && v.date === t.date) { upsertTxn({ ...t, category: v.category, note: v.note }); return }
  if (!upsertTxn({ ...t, id: `${t.id}-c${Date.now().toString(36)}`, amount: v.amount, date: v.date, category: v.category, note: v.note, reversedBy: undefined, reversalOf: undefined })) return
  reverseTxn(t.id, 'Corrected from calendar')
}

function HistoryRow({ t }: { t: Txn }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState({ amount: t.amount, date: t.date, category: t.category, note: t.note })
  const locked = !!t.reversedBy || !!t.reversalOf || t.tags.includes('adjustment')
  return (
    <>
      <tr className={t.reversedBy ? 'muted' : ''}>
        <td>{t.date}</td><td>{t.note || t.category}</td>
        <td className={`num ${t.direction === 'in' ? 'good' : ''}`}>{t.direction === 'in' ? '+' : '−'}{inr(t.amount)}</td>
        <td>{t.reversedBy ? <span className="chip bad">reversed</span> : t.reversalOf ? <span className="chip">reversal</span> : !locked && <>
          <button onClick={() => setOpen(!open)}>{open ? 'Close' : 'Edit'}</button>
          <button className="del" onClick={() => { const r = window.prompt('Reason for reversing this entry?'); if (r) reverseTxn(t.id, r) }}>Reverse</button></>}</td>
      </tr>
      {open && <tr><td colSpan={4}><div className="grid-form">
        <label>Amount<input type="number" min="0" step="0.01" value={v.amount} onChange={e => setV({ ...v, amount: Number(e.target.value) })} /></label>
        <label>Date<DateInput  value={v.date} onChange={e => setV({ ...v, date: e.target.value })} /></label>
        <label>Category<input value={v.category} list="cat-list" onChange={e => setV({ ...v, category: e.target.value })} /></label>
        <label>Note<input value={v.note} onChange={e => setV({ ...v, note: e.target.value })} /></label>
      </div>
      <p className="muted" style={{ margin: '.4rem 0' }}>Only this entry changes. A new amount or date posts a corrected entry and reverses this one; other entries are untouched.</p>
      <button onClick={() => { correct(t, v); setOpen(false) }}>Save this entry</button></td></tr>}
    </>
  )
}

function History({ rows }: { rows: Txn[] }) {
  const [more, setMore] = useState(false)
  const list = [...rows].sort((a, b) => b.date.localeCompare(a.date))
  const shown = more ? list : list.slice(0, 8)
  return (
    <section>
      <h4>History <small className="muted">({list.length})</small></h4>
      {list.length === 0 ? <p className="muted">Nothing posted yet.</p> : <div className="scroll"><table><tbody>{shown.map(t => <HistoryRow key={t.id} t={t} />)}</tbody></table></div>}
      {list.length > 8 && <button className="ghost" onClick={() => setMore(!more)}>{more ? 'Show less' : `Show all ${list.length}`}</button>}
    </section>
  )
}

interface UpRow { key: string; date: string; amount: number; note?: string; changed?: boolean; action?: JSX.Element; scopes?: boolean; dateEditable?: boolean; apply?: (v: Edit) => void; reset?: () => void }

function UpcomingRow({ r }: { r: UpRow }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState<Edit>({ amount: r.amount, date: r.date, note: '', scope: 'one' })
  return (
    <>
      <tr>
        <td>{r.date}</td><td className="muted">{r.note}{r.changed ? ' ✎ edited' : ''}</td><td className="num">{r.amount ? inr(r.amount) : '—'}</td>
        <td>{r.action}{r.apply && <button onClick={() => { setV({ amount: r.amount, date: r.date, note: '', scope: 'one' }); setOpen(!open) }}>{open ? 'Close' : 'Edit'}</button>}</td>
      </tr>
      {open && r.apply && <tr><td colSpan={4}><div className="grid-form">
        <label>Amount<input type="number" min="0" step="0.01" value={v.amount} onChange={e => setV({ ...v, amount: Number(e.target.value) })} /></label>
        {r.dateEditable && <label>Date<DateInput  value={v.date} onChange={e => setV({ ...v, date: e.target.value })} /></label>}
        <label>Note (e.g. bonus)<input value={v.note} onChange={e => setV({ ...v, note: e.target.value })} /></label>
        {r.scopes && <label>Apply to<select value={v.scope} onChange={e => setV({ ...v, scope: e.target.value as Edit['scope'] })}>
          <option value="one">Only this one (e.g. bonus)</option><option value="future">This and all future (e.g. increment)</option></select></label>}
      </div>
      <p className="muted" style={{ margin: '.4rem 0' }}>Earlier entries and other months are never changed.</p>
      <div className="row"><button onClick={() => { r.apply!(v); setOpen(false) }}>Save</button>{r.reset && r.changed && <button className="ghost" onClick={() => { r.reset!(); setOpen(false) }}>Reset to normal</button>}</div></td></tr>}
    </>
  )
}

function Upcoming({ rows }: { rows: UpRow[] }) {
  return (
    <section>
      <h4>Upcoming</h4>
      {rows.length === 0 ? <p className="muted">Nothing scheduled.</p> : <div className="scroll"><table><tbody>{rows.map(r => <UpcomingRow key={r.key} r={r} />)}</tbody></table></div>}
    </section>
  )
}

export default function ItemDetail({ d, back, editEvent, payEmi, payRec, payCard }: Props) {
  const { data } = useStore()
  const cats = useCategories()
  const acc = (id?: string) => { const a = data.accounts.find(x => x.id === id); return a ? accLabel(a, data.banks) : '—' }
  const accounts = data.accounts.filter(a => !a.closedOn && a.type !== 'credit_card' && a.type !== 'loan')

  const rec = d.t === 'rec' ? data.recurring.find(x => x.id === d.id) : undefined
  const emi = d.t === 'emi' ? data.emis.find(x => x.id === d.id) : undefined
  const ev = d.t === 'event' ? data.events.find(x => x.id === d.id) : undefined
  const tx = d.t === 'txn' ? data.txns.find(x => x.id === d.id) : undefined
  const card = d.t === 'card' ? data.accounts.find(x => x.id === d.id) : undefined

  const [r, setR] = useState<Recurring | null>(rec ?? null)
  const [amt, setAmt] = useState(rec ? amountOn(rec, today()) : 0)
  const [e, setE] = useState<Emi | null>(emi ?? null)
  const [t, setT] = useState<Txn | null>(tx ?? null)
  const [edt, setEdt] = useState<CalEvent | null>(ev ?? null)
  useEffect(() => { setR(rec ?? null); setAmt(rec ? amountOn(rec, today()) : 0) }, [rec?.id, rec?.posted])
  useEffect(() => { setE(emi ?? null) }, [emi?.id, emi?.paid])
  useEffect(() => { setT(tx ?? null) }, [tx?.id])
  useEffect(() => { setEdt(ev ?? null) }, [ev?.id, ev?.paidOn?.length])

  const title = rec?.title ?? emi?.title ?? ev?.title ?? tx?.note ?? tx?.category ?? card?.name ?? 'Item'
  const gone = !rec && !emi && !ev && !tx && !card

  const recRows = (rec: Recurring, max: number): UpRow[] => {
    const upcoming: UpRow[] = []
    for (let k = rec.posted, n = 0; n < max && k < rec.posted + 600; k++) {
      const base = dueOf(rec, k)
      if (rec.endDate && base > rec.endDate) break
      const o = rec.overrides?.[k], kk = k
      upcoming.push({ key: `r${k}`, date: occDate(rec, k), amount: occAmount(rec, k), note: [n === 0 ? 'Next' : '', o?.note].filter(Boolean).join(' · '), changed: !!o, scopes: true, dateEditable: true,
        action: n === 0 ? <><button onClick={() => payRec(rec.id, kk, true)}>{rec.direction === 'in' ? '✓ Received' : '✓ Paid'}</button><button onClick={() => payRec(rec.id, kk, false)}>Skip</button></> : undefined,
        apply: v => {
          const ov = { ...(rec.overrides ?? {}) }
          const cur = { ...(ov[kk] ?? {}) } as { amount?: number; date?: string; note?: string }
          if (v.note) cur.note = v.note
          if (v.date !== base) cur.date = v.date; else delete cur.date
          let revisions = rec.revisions
          if (v.scope === 'future') {
            delete cur.amount
            revisions = [...rec.revisions.filter(x => x.from !== base), { from: base, amount: v.amount, note: v.note || 'Changed from calendar' }].sort((a, b) => a.from.localeCompare(b.from))
          } else if (v.amount !== amountOn(rec, base)) cur.amount = v.amount; else delete cur.amount
          if (Object.keys(cur).length) ov[kk] = cur; else delete ov[kk]
          upsert('recurring', { ...rec, revisions, overrides: ov })
        },
        reset: () => { const ov = { ...(rec.overrides ?? {}) }; delete ov[kk]; upsert('recurring', { ...rec, overrides: ov }) } })
      n++
    }
    return upcoming
  }
  const emiRows = (emi: Emi): { history: Txn[]; upcoming: UpRow[] } => {
    const upcoming: UpRow[] = []
    let history: Txn[] = []
    history = data.txns.filter(x => x.type === 'emi' && x.category === emi.title && (x.id.startsWith(`emi-${emi.id}-`) || x.accountId === emi.accountId))
    for (let k = emi.paid, n = 0; k < emi.tenure && n < 12; k++, n++) {
      const due = k === emi.paid ? nextDueOf(emi) : dueAt(emi, k)
      upcoming.push({ key: `e${k}`, date: due, amount: emi.monthly, note: `${k + 1}/${emi.tenure}`, dateEditable: k === emi.paid,
        action: n === 0 ? <><button onClick={() => payEmi(emi.id)}>✓ Paid</button><button onClick={() => upsert('emis', { ...emi, snooze: addDays(today(), 3) })}>Snooze 3d</button></> : undefined,
        apply: v => upsert('emis', { ...emi, monthly: v.amount, nextDue: k === emi.paid && v.date !== due ? v.date : emi.nextDue }) })
    }
    return { history, upcoming }
  }
  let history: Txn[] = []
  let upcoming: UpRow[] = []
  if (rec) {
    history = data.txns.filter(x => x.id.startsWith(`rec-${rec.id}-`))
    upcoming = recRows(rec, 12)
  } else if (emi) {
    ({ history, upcoming } = emiRows(emi))
  } else if (ev) {
    history = data.txns.filter(x => x.tags.includes('calendar') && x.note === ev.title)
    const rep = ev.repeat ?? 'none'
    const step = (date: string, n: number) => { const x = new Date(date + 'T00:00:00'); if (rep === 'monthly') x.setMonth(x.getMonth() + n); else x.setFullYear(x.getFullYear() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
    const dates = rep === 'none' ? [ev.date] : Array.from({ length: 12 }, (_, n) => step(ev.date, n))
    upcoming = dates.filter(x => x >= today() && !ev.paidOn?.includes(x)).map(x => ({ key: x, date: x, amount: ev.overrides?.[x]?.amount ?? ev.amount ?? 0, note: [ev.time, ev.overrides?.[x]?.note].filter(Boolean).join(' · '), changed: !!ev.overrides?.[x],
      apply: (v: Edit) => upsert('events', { ...ev, overrides: { ...(ev.overrides ?? {}), [x]: { amount: v.amount, ...(v.note ? { note: v.note } : {}) } } }),
      reset: () => { const o = { ...(ev.overrides ?? {}) }; delete o[x]; upsert('events', { ...ev, overrides: o }) } }))
  } else if (tx) {
    const cut = tx.id.startsWith('rec-') ? tx.id.lastIndexOf('-') : -1
    const parent = cut > 0 ? data.recurring.find(x => x.id === tx.id.slice(4, cut)) : undefined
    if (parent) {
      history = data.txns.filter(x => x.id.startsWith(`rec-${parent.id}-`))
      upcoming = recRows(parent, 6)
    } else if (tx.type === 'emi' && data.emis.some(m => m.id === tx.id.split('-')[1] || (m.title === tx.category && m.accountId === tx.accountId))) {
      const m = data.emis.find(m => m.id === tx.id.split('-')[1]) ?? data.emis.find(m => m.title === tx.category && m.accountId === tx.accountId)!;
      ({ history, upcoming } = emiRows(m))
    } else history = data.txns.filter(x => x.id !== tx.id && x.category === tx.category && x.accountId === tx.accountId).slice(-30)
  } else if (card) {
    history = data.txns.filter(x => x.accountId === card.id).slice(-30)
  }

  const saveRec = () => {
    if (!r) return
    const revisions = amt !== amountOn(rec!, today()) ? [...r.revisions, { from: today(), amount: amt, note: 'Edited from calendar' }] : r.revisions
    upsert('recurring', { ...r, revisions })
  }
  const del = (what: string, fn: () => void) => { if (window.confirm(`Delete this ${what}? Entries already posted to the passbook stay.`)) { fn(); back() } }

  return (
    <>
      <div className="modal-head"><div><h3>{title}</h3><small>{rec ? (rec.direction === 'in' ? 'Recurring income' : 'Recurring payment') : emi ? 'EMI / bill' : ev ? 'Event' : card ? 'Credit card' : 'Transaction'}</small></div>
        <button className="ghost" onClick={back} aria-label="Back">←</button></div>
      <div className="modal-body detail">
        {gone && <p className="muted">This item no longer exists.</p>}

        {rec && r && <section><h4>Details</h4>
          <div className="grid-form">
            <label>Name<input value={r.title} onChange={x => setR({ ...r, title: x.target.value })} /></label>
            <label>Amount (from today on)<input type="number" min="0" step="0.01" value={amt || ''} onChange={x => setAmt(Number(x.target.value))} /></label>
            <label>Category<select value={r.category} onChange={x => setR({ ...r, category: x.target.value })}>{[...new Set([...cats.list(r.direction === 'in' ? 'income' : 'expense'), r.category])].map(c => <option key={c}>{c}</option>)}</select></label>
            <label>Repeats<select value={r.freq} onChange={x => setR({ ...r, freq: x.target.value as Recurring['freq'] })}>{FREQ.map(f => <option key={f} value={f}>{f}</option>)}</select></label>
            <label>{r.direction === 'in' ? 'Received in' : 'Paid from'}<select value={r.accountId} onChange={x => setR({ ...r, accountId: x.target.value })}>{accounts.map(a => <option key={a.id} value={a.id}>{accLabel(a, data.banks)}</option>)}</select></label>
            <label>Ends on (optional)<DateInput  value={r.endDate ?? ''} onChange={x => setR({ ...r, endDate: x.target.value || undefined })} /></label>
          </div>
          <div className="row"><button onClick={saveRec}>Save changes</button>
            <button className="ghost" onClick={() => upsert('recurring', { ...rec!, active: !rec!.active })}>{rec!.active ? 'Pause' : 'Resume'}</button>
            {isAdmin() && <button className="ghost" onClick={() => del('recurring item', () => remove('recurring', rec!.id))}>Delete</button>}</div></section>}

        {emi && e && <section><h4>Details</h4>
          <div className="grid-form">
            <label>Name<input value={e.title} onChange={x => setE({ ...e, title: x.target.value })} /></label>
            <label>Monthly amount<input type="number" min="0" step="0.01" value={e.monthly || ''} onChange={x => setE({ ...e, monthly: Number(x.target.value) })} /></label>
            <label>Total months<input type="number" min={e.paid || 1} value={e.tenure} onChange={x => setE({ ...e, tenure: Number(x.target.value) })} /></label>
            <label>Next due<DateInput  value={e.nextDue ?? nextDueOf(e)} onChange={x => setE({ ...e, nextDue: x.target.value || undefined })} /></label>
            <label>Status<select value={e.status ?? 'active'} onChange={x => setE({ ...e, status: x.target.value as Emi['status'] })}><option value="active">Active</option><option value="paused">Paused</option><option value="closed">Closed</option></select></label>
            <label>Paid from<select value={e.accountId} onChange={x => setE({ ...e, accountId: x.target.value })}>{accounts.map(a => <option key={a.id} value={a.id}>{accLabel(a, data.banks)}</option>)}</select></label>
          </div>
          <p className="muted" style={{ margin: 0 }}>{e.paid}/{e.tenure} paid · Loan account: {acc(e.loanAccountId)}</p>
          <div className="row"><button onClick={() => upsert('emis', e)}>Save changes</button>
            {isAdmin() && <button className="ghost" onClick={() => del('EMI', () => remove('emis', emi!.id))}>Delete</button>}</div></section>}

        {ev && edt && <section><h4>Details</h4>
          <div className="grid-form">
            <label>Title<input value={edt.title} onChange={x => setEdt({ ...edt, title: x.target.value })} /></label>
            <label>Date<DateInput  value={edt.date} onChange={x => setEdt({ ...edt, date: x.target.value })} /></label>
            <label>Time<input type="time" value={edt.time ?? ''} onChange={x => setEdt({ ...edt, time: x.target.value })} /></label>
            <label>Amount<input type="number" min="0" step="0.01" value={edt.amount ?? ''} onChange={x => setEdt({ ...edt, amount: x.target.value ? Number(x.target.value) : undefined })} /></label>
            <label>Repeat<select value={edt.repeat ?? 'none'} onChange={x => setEdt({ ...edt, repeat: x.target.value as CalEvent['repeat'] })}><option value="none">Does not repeat</option><option value="monthly">Every month</option><option value="yearly">Every year</option></select></label>
            <label>Note<input value={edt.note ?? ''} onChange={x => setEdt({ ...edt, note: x.target.value })} /></label>
          </div>
          <div className="row"><button onClick={() => upsert('events', edt)}>Save changes</button>
            <button className="ghost" onClick={() => editEvent(ev)}>Link to…</button>
            {isAdmin() && <button className="ghost" onClick={() => del('event', () => remove('events', ev.id))}>Delete</button>}</div></section>}

        {tx && t && <section><h4>Details</h4>
          <p style={{ margin: 0 }}>{tx.date} · {acc(tx.accountId)} · <b>{tx.direction === 'in' ? '+' : '−'}{inr(tx.amount)}</b> · {tx.type}</p>
          <div className="grid-form">
            <label>Amount<input type="number" min="0" step="0.01" value={t.amount} onChange={x => setT({ ...t, amount: Number(x.target.value) })} /></label>
            <label>Date<DateInput value={t.date} onChange={x => setT({ ...t, date: x.target.value })} /></label>
            <label>Category<input value={t.category} list="cat-list" onChange={x => setT({ ...t, category: x.target.value })} /></label>
            <label>Note<input value={t.note} onChange={x => setT({ ...t, note: x.target.value })} /></label>
          </div>
          <div className="row"><button disabled={!!tx.reversedBy || !!tx.reversalOf} onClick={() => { if (t.amount !== tx.amount || t.date !== tx.date) editTxn(t); else upsertTxn(t) }}>Save changes</button>
            {!tx.reversedBy && !tx.reversalOf && <button className="ghost" onClick={() => { const why = window.prompt('Reason for reversing this entry?'); if (why) reverseTxn(tx.id, why) }}>Reverse / delete</button>}</div></section>}

        {card && <section><h4>Details</h4>
          <p style={{ margin: 0 }}>Bill due day {card.dueDay ?? '—'} · statement day {card.statementDay ?? '—'}</p>
          <div className="row"><button onClick={() => payCard(card.id)}>💳 Pay bill</button></div></section>}

        {!gone && <Upcoming rows={upcoming} />}
        {!gone && <History rows={history} />}
      </div>
    </>
  )
}
