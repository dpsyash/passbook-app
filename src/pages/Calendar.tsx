import { FormEvent, useEffect, useMemo, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { Card, SplitBar, Stat, DateInput } from '../components/ui'
import ItemDetail, { type DetailRef } from '../components/ItemDetail'
import { dueOf, occAmount, occDate, postRecurringOcc } from '../components/Recurring'
import { useCategories, type CatGroup } from '../lib/categories'
import { useAuth } from '../lib/auth'
import { newId, useAccess, postEmi, postTransfer, remove, upsert, upsertTxn, useStore, isAdmin } from '../lib/store'
import type { CalEvent, Emi, Recurring, SalarySlip } from '../lib/types'
import { creditDay } from '../lib/salary'
import { loanLedger, accLabel, addDays, dueAt, inr, isFlow, nextDueOf, premiumDates, today } from '../lib/utils'

type Kind = 'income' | 'spend' | 'emi' | 'due' | 'event'
interface NewItem { kind: 'bill' | 'income' | 'emi' | 'entry' | 'event'; flow: CatGroup; title: string; amount: number; category: string; freq: Recurring['freq']; date: string; accountId: string; tenure: number }
interface Item { sal?: { slip: SalarySlip; ym: string }; lines?: [string, string][]; split?: { p: number; i: number; est?: boolean }; key: string; date: string; kind: Kind; title: string; amount: number; to?: string; sub?: string; ev?: CalEvent; done?: boolean; pay?: { d: string; p: string }; src?: { t: 'emi' | 'rec' | 'card' | 'txn'; id: string; k: number } }

const LINK_TO: Record<NonNullable<CalEvent['link']>['kind'], string> = { emi: '/bills', recurring: '/bills', account: '/accounts', deposit: '/wealth', txn: '/passbook' }
const KIND_ICON: Record<Kind, string> = { income: '⬇', spend: '⬆', emi: '📅', due: '⏳', event: '🔔' }
const KIND_NAME: Record<Kind, string> = { income: 'Income', spend: 'Spend', emi: 'EMI paid', due: 'Due / pending', event: 'Event' }
const pad = (n: number) => String(n).padStart(2, '0')
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate()

/** Dates a (possibly repeating) event falls on within the month. */
function occurrences(e: CalEvent, y: number, m: number): string[] {
  const ym = `${y}-${pad(m)}`
  if (!e.repeat || e.repeat === 'none') return e.date.slice(0, 7) === ym ? [e.date] : []
  if (e.date > `${ym}-31`) return []
  if (e.repeat === 'yearly' && Number(e.date.slice(5, 7)) !== m) return []
  return [`${ym}-${pad(Math.min(Number(e.date.slice(8, 10)), daysIn(y, m)))}`]
}

export default function Calendar() {
  const { data, members, banks } = useStoreWithBanks()
  const { me } = useAuth()
  const now = new Date()
  const [y, setY] = useState(now.getFullYear())
  const [m, setM] = useState(now.getMonth() + 1)
  const [sel, setSel] = useState(today())
  const blank = (date: string): CalEvent => ({ id: newId(), userId: me?.uid ?? '', title: '', date, repeat: 'none' })
  const [ev, setEv] = useState<CalEvent | null>(null)
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState(false)
  const [dir, setDir] = useState(0)
  const [py, setPy] = useState(now.getFullYear())

  const ym = `${y}-${pad(m)}`, first = `${ym}-01`, last = `${ym}-${pad(daysIn(y, m))}`
  const move = (d: number) => { setDir(d); const t = new Date(y, m - 1 + d, 1); setY(t.getFullYear()); setM(t.getMonth() + 1) }

  const items = useMemo(() => {
    const out: Item[] = []
    const acc = (id: string) => data.accounts.find(a => a.id === id)?.name ?? ''
    data.txns.filter(t => isFlow(t) && t.date >= first && t.date <= last).forEach(t => out.push({
      key: 't' + t.id, date: t.date, amount: t.amount, to: '/passbook', title: t.note || t.category || t.type, sub: `${acc(t.accountId)} · ${t.type}`, src: { t: 'txn', id: t.id, k: 0 },
      kind: t.direction === 'in' ? 'income' : t.type === 'emi' ? 'emi' : 'spend',
    }))
    const ledgerOf = new Map<string, { p: number; i: number; emi: number }>()
    data.accounts.filter(a => a.type === 'loan').forEach(l => loanLedger(data, l, l.rate ?? data.emis.find(e => e.loanAccountId === l.id)?.rate ?? 0).forEach(r => ledgerOf.set(r.id, r)))
    // EMIs and part-payments recorded on the loan side only (back-filled history, or paid outside the app) are transfers, so they are not in the flow list above
    data.txns.filter(t => t.date >= first && t.date <= last && !t.reversedBy && !t.reversalOf && (t.id.startsWith('emih-') || (t.id.startsWith('emip-') && !t.transferId))).forEach(t => out.push({
      key: 'l' + t.id, date: t.date, kind: 'emi', amount: ledgerOf.get(t.id)?.emi ?? (t.emiSplit ? t.emiSplit.principal + t.emiSplit.interest : t.amount), to: '/accounts/' + t.accountId, title: t.category || 'EMI',
      sub: `${acc(t.accountId)} · ${t.id.startsWith('emip-') ? 'part-payment' : 'EMI paid'}`,
      split: t.emiSplit && !t.id.startsWith('emip-') ? { p: ledgerOf.get(t.id)?.p ?? t.emiSplit.principal, i: ledgerOf.get(t.id)?.i ?? t.emiSplit.interest } : undefined, src: { t: 'txn', id: t.id, k: 0 },
    }))
    const estSplit = (x: Emi) => {
      if (!x.loanAccountId || !x.rate) return undefined
      const la = data.accounts.find(a => a.id === x.loanAccountId); if (!la || la.balHidden) return undefined
      const out = Math.abs(la.opening + data.txns.filter(t => t.accountId === la.id).reduce((s2, t) => s2 + (t.direction === 'in' ? t.amount : -t.amount), 0))
      const i = Math.min(x.monthly, Math.round(out * x.rate / 1200))
      return { p: x.monthly - i, i, est: true }
    }
    data.emis.filter(x => (x.status ?? 'active') === 'active').forEach(x => {
      for (let k = x.paid; k < x.tenure && k < x.paid + 600; k++) {
        const d = k === x.paid ? nextDueOf(x) : dueAt(x, k)
        if (d > last) break
        if (d >= first) out.push({ key: `e${x.id}${k}`, date: d, kind: 'due', title: x.title, amount: x.monthly, to: '/bills', sub: `EMI / bill · ${k + 1}/${x.tenure}`, src: { t: 'emi', id: x.id, k }, split: estSplit(x) })
      }
    })
    data.recurring.filter(r => r.active).forEach(r => {
      for (let k = r.posted; k < r.posted + 600; k++) {
        const base = dueOf(r, k), d = occDate(r, k)
        if (base > last || (r.endDate && base > r.endDate)) break
        if (d >= first && d <= last) out.push({ key: `r${r.id}${k}`, date: d, kind: r.direction === 'in' ? 'income' : 'due', title: r.title, amount: occAmount(r, k), to: '/bills', sub: r.direction === 'in' ? 'Recurring income (expected)' : 'Recurring payment', src: { t: 'rec', id: r.id, k } })
      }
    })
    const nowYm = new Date().toISOString().slice(0, 7)
    const latestSlip = new Map<string, (typeof data.salary)[number]>()
    ;[...data.salary].sort((a, b) => b.month.localeCompare(a.month)).forEach(x => { if (!latestSlip.has(x.userId)) latestSlip.set(x.userId, x) })
    latestSlip.forEach(x => {
      if (ym < nowYm || data.salary.some(y => y.userId === x.userId && y.month === ym)) return
      const day = String(creditDay(data.txns.find(t => t.id === x.txnId)?.date))
      const acc = data.accounts.find(a => a.id === x.accountId)
      const lines: [string, string][] = [['Gross pay', inr(x.gross)], ['EPF (you)', inr(x.epfEmp)], ['NPS (you)', inr(x.npsEmp)], ['Income tax (TDS)', inr(x.tds)], ['Prof. tax & other', inr(x.pt + x.otherDed)], ...(x.custom ?? []).map(c => [`${c.kind === 'cut' ? '−' : c.kind === 'employer' ? '🏢' : '+'} ${c.label}`, inr(c.amount)] as [string, string])].filter(l => !/₹0(\.00)?$/.test(l[1])) as [string, string][]
      lines.push(['Credited to', acc ? acc.name : 'not set'], ['From slip', x.month])
      out.push({ sal: { slip: x, ym }, lines, key: `sal${x.userId}`, date: `${ym}-${pad(Math.min(Number(day), daysIn(y, m)))}`, kind: 'income', title: `Salary${x.employer ? ' · ' + x.employer : ''}`, amount: x.net, to: '/family/' + x.userId, sub: 'Expected salary (from latest slip)' })
    })
    data.accounts.filter(a => a.type === 'credit_card' && a.dueDay && !a.closedOn).forEach(a => {
      const d = `${ym}-${pad(Math.min(28, a.dueDay!))}`
      out.push({ key: 'c' + a.id, date: d, kind: 'due', title: `${a.name} card bill`, amount: 0, to: '/accounts/' + a.id, sub: 'Credit card due date', src: { t: 'card', id: a.id, k: 0 } })
    })
    data.deposits.filter(d => (d.status ?? 'active') === 'active' && d.maturityDate >= first && d.maturityDate <= last)
      .forEach(d => out.push({ key: 'd' + d.id, date: d.maturityDate, kind: 'event', title: `${d.kind} maturity: ${d.name}`, amount: d.maturityAmount, to: '/wealth', sub: 'Deposit' }))
    data.deposits.filter(d => (d.status ?? 'active') === 'active').forEach(d => {
      ;(d.payouts ?? []).filter(p => !p.paid && p.date >= first && p.date <= last).forEach(p => out.push({ key: `p${d.id}${p.id}`, date: p.date, kind: 'income', title: `${d.kind} payout: ${d.name}`, amount: p.interest + p.principal, pay: { d: d.id, p: p.id }, to: '/deposits', sub: p.paid ? 'Payout received' : `Payout (interest ${inr(p.interest)}${p.principal ? ' + principal ' + inr(p.principal) : ''})`, done: !!p.paid }))
      premiumDates(d, first, last).forEach(dt => out.push({ key: `m${d.id}${dt}`, date: dt, kind: 'due', title: `Premium: ${d.name}`, amount: d.premium ?? 0, to: '/deposits', sub: 'Policy premium' }))
    })
    data.events.forEach(e => occurrences(e, y, m).forEach(date => out.push({
      key: `v${e.id}${date}`, date, kind: 'event', title: e.title, amount: e.overrides?.[date]?.amount ?? e.amount ?? 0, ev: e, done: !!e.paidOn?.includes(date) || (!!e.done && (!e.repeat || e.repeat === 'none')),
      to: e.link ? LINK_TO[e.link.kind] : undefined, sub: e.link ? `Linked ${e.link.kind}` : e.note,
    })))
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title))
  }, [data, y, m, first, last, ym])

  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const isSeries = (i: Item) => (i.src?.t === 'emi' || i.src?.t === 'rec' || (!!i.ev && !!i.ev.repeat && i.ev.repeat !== 'none'))
  const movable = (i: Item) => !!i.pay || (i.src?.t === 'emi' && i.src.k === data.emis.find(x => x.id === i.src!.id)?.paid) || i.src?.t === 'rec' || !!i.ev
  const [ask, setAsk] = useState<{ i: Item; date: string } | null>(null)
  const dayDiff = (a: string, b: string) => Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 864e5)
  function moveTo(i: Item, date: string, all: boolean) {
    const delta = dayDiff(i.date, date)
    if (!delta) return
    if (i.pay) { const d = data.deposits.find(x => x.id === i.pay!.d); if (d) upsert('deposits', { ...d, payouts: (d.payouts ?? []).map(p => p.id === i.pay!.p ? { ...p, date } : p) }) }
    else if (i.src?.t === 'emi') {
      const x = data.emis.find(e => e.id === i.src!.id)
      if (x) upsert('emis', all ? { ...x, nextDue: date, billDate: addDays(x.billDate ?? dueAt({ ...x, nextDue: undefined, billDate: undefined }, 0), delta) } : { ...x, nextDue: date })
    } else if (i.src?.t === 'rec') {
      const r = data.recurring.find(x => x.id === i.src!.id)
      if (r) upsert('recurring', all ? { ...r, startDate: addDays(r.startDate, delta) } : { ...r, overrides: { ...(r.overrides ?? {}), [i.src.k]: { ...(r.overrides?.[i.src.k] ?? {}), date } } })
    } else if (i.ev) upsert('events', { ...i.ev, date: addDays(i.ev.date, delta) })
    setSel(date); setAsk(null)
  }
  const drop = (i: Item, date: string) => { if (date === i.date) return; if (isSeries(i)) setAsk({ i, date }); else moveTo(i, date, false) }
  const sum = (f: (i: Item) => boolean) => items.filter(f).reduce((s, i) => s + i.amount, 0)
  const income = sum(i => i.kind === 'income'), spend = sum(i => i.kind === 'spend'), emiPaid = sum(i => i.kind === 'emi')
  const interestIn = data.txns.filter(t => t.date >= first && t.date <= last && t.direction === 'in' && t.category === 'Interest' && !t.reversedBy && !t.reversalOf).reduce((s, t) => s + t.amount, 0)
  const payoutsDue = data.deposits.filter(d => (d.status ?? 'active') === 'active').flatMap(d => d.payouts ?? []).filter(p => !p.paid && p.date >= first && p.date <= last).reduce((s, p) => s + p.interest + p.principal, 0)
  const pendingItems = items.filter(i => i.kind === 'due' || (i.ev && !i.done && i.amount > 0))
  const pending = pendingItems.reduce((s, i) => s + i.amount, 0)

  const byDay = new Map<string, Item[]>()
  items.forEach(i => byDay.set(i.date, [...(byDay.get(i.date) ?? []), i]))
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const cells = Array.from({ length: Math.ceil((lead + daysIn(y, m)) / 7) * 7 }, (_, k) => k - lead + 1)
  const dayItems = byDay.get(sel) ?? []

  const linkChoices: Record<string, { id: string; label: string }[]> = {
    emi: data.emis.map(x => ({ id: x.id, label: x.title })),
    recurring: data.recurring.map(x => ({ id: x.id, label: x.title })),
    account: data.accounts.map(a => ({ id: a.id, label: accLabel(a, banks) })),
    deposit: data.deposits.map(d => ({ id: d.id, label: `${d.kind}: ${d.name}` })),
    txn: data.txns.filter(isFlow).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 100).map(t => ({ id: t.id, label: `${t.date} · ${t.note || t.category} · ${inr(t.amount)}` })),
  }

  function save(e: FormEvent) {
    e.preventDefault()
    if (!ev || !ev.title.trim() || !ev.date) return
    const clean: CalEvent = { ...ev, title: ev.title.trim(), amount: ev.amount && ev.amount > 0 ? ev.amount : undefined, time: ev.time || undefined, note: ev.note || undefined, link: ev.link?.id ? ev.link : undefined }
    upsert('events', clean)
    setSel(clean.date)
    if (clean.date.slice(0, 7) !== ym && !clean.repeat) { setY(Number(clean.date.slice(0, 4))); setM(Number(clean.date.slice(5, 7))) }
    setEv(null)
  }
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setEv(null) } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [open])
  const salaryReceived = (x: SalarySlip, mon: string, date: string) => {
    if (!isAdmin() && x.userId !== me?.uid) return
    if (!x.accountId) { window.alert('This salary has no credit account. Open the member page → Income & wages, edit the slip and pick one.'); return }
    if (!window.confirm(`Mark ${mon} salary of ${inr(x.net)} as received on ${date}?`)) return
    const id = newId()
    if (!upsertTxn({ id, accountId: x.accountId, userId: x.userId, date, amount: Math.round(x.net), direction: 'in', type: 'income', category: 'Salary', note: `Salary ${mon}${x.employer ? ' · ' + x.employer : ''}`, tags: ['salary'] })) return
    upsert('salary', { ...x, id: newId(), month: mon, txnId: id, custom: (x.custom ?? []).map(c => ({ ...c, id: newId() })) })
  }
  const payEmi = (id: string) => {
    const x = data.emis.find(e => e.id === id); if (!x) return
    if ((x.accountId || x.loanAccountId) && !postEmi(x, x.paid + 1, today(), false)) return
    upsert('emis', { ...x, paid: x.paid + 1, nextDue: undefined, snooze: undefined, status: x.paid + 1 >= x.tenure ? 'closed' : x.status })
  }
  const snoozeEmi = (id: string, n: number) => { const x = data.emis.find(e => e.id === id); if (x) upsert('emis', { ...x, snooze: addDays(today(), n) }) }
  const payRec = (id: string, k: number, post: boolean) => {
    const r = data.recurring.find(e => e.id === id); if (!r) return
    const due = occDate(r, k)
    if (post && r.accountId && !postRecurringOcc(r, k, due)) return
    upsert('recurring', { ...r, posted: k + 1 })
  }
  const [pc, setPc] = useState<{ id: string; from: string; amount: number; date?: string } | null>(null)
  const markEv = (e: CalEvent, date: string, on: boolean) => {
    const rest = (e.paidOn ?? []).filter(d => d !== date)
    upsert('events', { ...e, done: false, paidOn: on ? [...rest, date] : rest })
  }
  const payCard = () => {
    if (!pc || !pc.from || pc.amount <= 0) { alert('Pick the account to pay from and an amount.'); return }
    if (pc.date) {
      const e = data.events.find(x => x.id === pc.id), a = data.accounts.find(x => x.id === pc.from)
      if (!e || !a) return
      if (!upsertTxn({ id: newId(), accountId: a.id, userId: a.userId, date: today(), amount: pc.amount, direction: 'out', type: 'expense', category: 'Bills', note: e.title, tags: ['calendar'] })) return
      markEv(e, pc.date, true); setPc(null); return
    }
    const a = data.accounts.find(x => x.id === pc.id)
    if (a && postTransfer(pc.from, a.id, pc.amount, today(), `Card bill: ${a.name}`)) setPc(null)
  }
  const [det, setDet] = useState<DetailRef | null>(null)
  const can = useAccess()
  const cats = useCategories()
  const [nw, setNw] = useState<NewItem | null>(null)
  const startNew = (date: string) => { setSel(date); setOpen(true); setEv(null); setNw({ kind: 'bill', flow: 'expense', title: '', amount: 0, category: 'Rent', freq: 'monthly', date, accountId: '', tenure: 12 }) }
  function saveNew(e: FormEvent) {
    e.preventDefault()
    if (!nw) return
    const uid = me?.uid ?? ''
    if (nw.kind === 'event') { setEv({ ...blank(nw.date), title: nw.title, amount: nw.amount || undefined }); setNw(null); return }
    if (!nw.accountId) { alert('Pick the account this is paid from / received in.'); return }
    if (nw.kind === 'entry') {
      const inc = nw.flow === 'income'
      if (!upsertTxn({ id: newId(), accountId: nw.accountId, userId: uid, date: nw.date, amount: nw.amount, direction: inc ? 'in' : 'out', type: inc ? 'income' : nw.flow === 'saving' ? 'investment' : 'expense', category: nw.category, note: nw.title, tags: ['calendar'] })) return
    } else if (nw.kind === 'emi') {
      const x: Emi = { id: newId(), userId: uid, accountId: nw.accountId, title: nw.title, principal: nw.amount * nw.tenure, rate: 0, tenure: nw.tenure, monthly: nw.amount, dueDay: Number(nw.date.slice(8)), billDate: nw.date, freq: 'monthly', startDate: nw.date, paid: 0 }
      upsert('emis', x)
    } else {
      const inc = nw.kind === 'income'
      const r: Recurring = { id: newId(), userId: uid, accountId: nw.accountId, title: nw.title, category: nw.category, direction: inc ? 'in' : 'out', type: inc ? 'income' : 'expense', freq: nw.freq, startDate: nw.date, active: true, posted: 0, revisions: [{ from: nw.date, amount: nw.amount }] }
      upsert('recurring', r)
    }
    setNw(null); setSel(nw.date); setY(Number(nw.date.slice(0, 4))); setM(Number(nw.date.slice(5, 7)))
  }
  const openDay = (date: string) => { setSel(date); setEv(null); setOpen(true) }
  const close = () => { setOpen(false); setEv(null); setNw(null); setDet(null) }

  const who = (id: string) => members.find(x => x.uid === id)?.name ?? ''
  const monthName = new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long' })
  const selLabel = new Date(sel + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <>
      <div className="calbar">
        <div className="calnav">
          <button className="ghost" aria-label="Previous month" onClick={() => move(-1)}>‹</button>
          <div className="calpick">
            <button type="button" className="calttl" aria-expanded={pick} onClick={() => { setPy(y); setPick(p => !p) }}>{monthName} {y} <span>▾</span></button>
            {pick && <><div className="calpick-bg" onClick={() => setPick(false)} /><div className="calpop">
              <div className="calpop-y"><button className="ghost" onClick={() => setPy(py - 1)} aria-label="Previous year">‹</button><b>{py}</b><button className="ghost" onClick={() => setPy(py + 1)} aria-label="Next year">›</button></div>
              <div className="calpop-m">{Array.from({ length: 12 }, (_, i) => <button key={i} type="button" className={py === y && i + 1 === m ? 'on' : 'ghost'}
                onClick={() => { setDir(py * 12 + i > y * 12 + m - 1 ? 1 : -1); setY(py); setM(i + 1); setPick(false) }}>{new Date(2000, i, 1).toLocaleString('en-IN', { month: 'short' })}</button>)}</div>
              <label className="calpop-d">Jump to date<input type="date" value={sel} onChange={e => { const v = e.target.value; if (!v) return; setDir(v > sel ? 1 : -1); setSel(v); setY(Number(v.slice(0, 4))); setM(Number(v.slice(5, 7))); setPick(false); openDay(v) }} /></label>
              <button type="button" className="ghost" onClick={() => { setDir(0); setY(now.getFullYear()); setM(now.getMonth() + 1); setSel(today()); setPick(false) }}>Today</button>
            </div></>}
          </div>
          <button className="ghost" aria-label="Next month" onClick={() => move(1)}>›</button>
          <button className="ghost" onClick={() => { setY(now.getFullYear()); setM(now.getMonth() + 1); setSel(today()) }}>Today</button>
        </div>
        <button onClick={() => startNew(sel.slice(0, 7) === ym ? sel : first)}>＋ Add</button>
      </div>

      <div className="stats">
        <Stat label="Income" value={inr(income)} tone="good" />
        <Stat label="Spend" value={inr(spend)} tone="bad" />
        <Stat label="EMIs paid" value={inr(emiPaid)} />
        <Stat label="Interest received" value={inr(interestIn)} tone="good" />
        {payoutsDue > 0 && <Stat label="Payouts expected" value={inr(payoutsDue)} tone="good" />}
        <Stat label={`Pending (${pendingItems.length})`} value={inr(pending)} tone={pending > 0 ? 'bad' : undefined} />
        <Stat label="Net" value={inr(income - spend - emiPaid)} tone={income - spend - emiPaid >= 0 ? 'good' : 'bad'} />
      </div>

      <Card>
        <div key={ym} className={`calgrid ${dir > 0 ? 'sl-next' : dir < 0 ? 'sl-prev' : ''}`}>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <div key={d} className="calhead">{d}</div>)}
          {cells.map((d, k) => {
            if (d < 1 || d > daysIn(y, m)) {
              const t = new Date(y, m - 1 + (d < 1 ? -1 : 1), 1)
              const day = d < 1 ? daysIn(t.getFullYear(), t.getMonth() + 1) + d : d - daysIn(y, m)
              const go = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(day)}`
              return <button key={k} type="button" className="calcell off" onClick={() => { setY(t.getFullYear()); setM(t.getMonth() + 1); setSel(go) }}><span className="dn">{day}</span></button>
            }
            const date = `${ym}-${pad(d)}`, list = byDay.get(date) ?? []
            return (
              <div key={k} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDay(date) } }} className={`calcell ${k % 7 > 4 ? 'weekend' : ''} ${date === sel && open ? 'sel' : ''} ${date === today() ? 'today' : ''} ${over === date ? 'dropover' : ''}`}
                onDragOver={e => { if (drag) { e.preventDefault(); setOver(date) } }} onDragLeave={() => setOver(o => (o === date ? null : o))}
                onDrop={e => { e.preventDefault(); const it = items.find(x => x.key === (e.dataTransfer.getData('text/plain') || drag)); setDrag(null); setOver(null); if (it) drop(it, date) }} onClick={() => openDay(date)}>
                <span className="dn">{d}</span>
                {list.slice(0, 3).map(i => <span key={i.key} className={`evchip ${i.kind} ${i.done ? 'done' : ''}`} title={movable(i) ? `${i.title} — drag to another day to reschedule` : i.title}
                  draggable={movable(i) && !i.done} onDragStart={e => { setDrag(i.key); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', i.key) }} onDragEnd={() => { setDrag(null); setOver(null) }}>{i.title}</span>)}
                {list.length > 3 && <span className="more">+{list.length - 3} more</span>}
                {list.length > 0 && <span className="evbars">{list.slice(0, 3).map(i => <b key={i.key} className={`${i.kind} ${i.done ? 'done' : ''}`} />)}{list.length > 3 && <em>+{list.length - 3}</em>}</span>}
              </div>)
          })}
        </div>
        <div className="agenda">
          <h3>This month</h3>
          {[...items].sort((x, y) => x.date.localeCompare(y.date)).map(i => <button key={i.key} type="button" className={`ag-row ${i.kind} ${i.done ? 'done' : ''}`} onClick={() => openDay(i.date)}>
            <span className="ag-date"><b>{Number(i.date.slice(8, 10))}</b><small>{new Date(i.date + 'T00:00').toLocaleDateString([], { weekday: 'short' })}</small></span>
            <span className="ag-title">{i.title}<small>{KIND_NAME[i.kind]}{i.done ? ' · done' : ''}</small></span>
            {i.amount > 0 && <span className="ag-amt">{inr(i.amount)}</span>}
          </button>)}
          {!items.length && <p className="muted">Nothing scheduled this month.</p>}
        </div>
        {ask && <div className="card" role="dialog" style={{ position: 'fixed', left: '50%', bottom: '1.2rem', transform: 'translateX(-50%)', zIndex: 200, padding: '.8rem 1rem', boxShadow: '0 8px 30px rgba(0,0,0,.35)', maxWidth: '92vw' }}>
          <b>Move “{ask.i.title}” from {ask.i.date} to {ask.date}?</b>
          <div className="row" style={{ marginTop: '.4rem' }}>
            {!ask.i.ev && <button onClick={() => moveTo(ask.i, ask.date, false)}>Only this one</button>}
            <button onClick={() => moveTo(ask.i, ask.date, true)}>{ask.i.ev ? 'Whole series' : 'This and all future'}</button>
            <button className="ghost" onClick={() => setAsk(null)}>Cancel</button>
          </div>
        </div>}
        <div className="callegend">{(Object.keys(KIND_NAME) as Kind[]).map(kd => <span key={kd} style={{ ['--c' as string]: `var(--c-${kd})` }}>{KIND_NAME[kd]}</span>)}</div>
      </Card>

      <Card title={`Bills pending in ${monthName} (${pendingItems.length})`}>
        {pendingItems.length === 0 ? <p className="muted">Nothing pending this month.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Date</th><th>Item</th><th>Details</th><th className="num">Amount</th></tr></thead>
            <tbody>{pendingItems.map(i => (
              <tr key={i.key} className={i.date < today() ? 'bad' : ''} style={{ cursor: 'pointer' }} onClick={() => openDay(i.date)}><td>{i.date}</td><td>{i.title}</td><td className="muted">{i.sub}</td><td className="num">{i.amount ? inr(i.amount) : '—'}</td></tr>))}</tbody>
          </table></div>)}
      </Card>

      {open && (
        <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
          <div className="modal" role="dialog" aria-modal="true">
            {det && !nw && !ev ? (
              <ItemDetail d={det} back={() => setDet(null)} editEvent={e => { setDet(null); setEv({ ...e }) }}
                payEmi={payEmi} payRec={payRec} payCard={id => { setDet(null); setPc({ id, from: '', amount: 0 }) }} />
            ) : nw ? (
              <>
                <div className="modal-head"><h3>Add to calendar</h3><button className="ghost" onClick={() => setNw(null)} aria-label="Back">←</button></div>
                <form onSubmit={saveNew} className="modal-body">
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    {([['entry', '💰 Log now (spend / income / saving)'], ['bill', '🧾 Repeating bill'], ['income', '⬇ Repeating income'], ['emi', '📅 Loan EMI'], ['event', '🔔 Reminder']] as const).map(([k, l]) =>
                      <button type="button" key={k} className={nw.kind === k ? '' : 'ghost'} onClick={() => { const f: CatGroup = k === 'income' ? 'income' : 'expense'; setNw({ ...nw, kind: k, flow: f, category: cats.list(f)[0] }) }}>{l}</button>)}
                  </div>
                  <small className="muted">{nw.kind === 'entry' ? 'Record a daily wage, spend or saving right now (or on the chosen date). It goes straight to the passbook.' : nw.kind === 'bill' ? 'Rent, insurance, subscriptions… repeats and can be marked paid from the calendar.' : nw.kind === 'income' ? 'Salary or any repeating income.' : nw.kind === 'emi' ? 'Monthly instalment with a fixed number of months.' : 'A reminder or one-off bill. You can add an amount and link it afterwards.'}</small>
                  <input required autoFocus placeholder="Name / note (e.g. House rent, Day wages)" value={nw.title} onChange={e => setNw({ ...nw, title: e.target.value })} style={{ width: '100%', fontSize: '1.05rem' }} />
                  <div className="grid-form">
                    <label>{nw.kind === 'event' || nw.kind === 'entry' ? 'Date' : 'First due date'}<DateInput  required value={nw.date} onChange={e => setNw({ ...nw, date: e.target.value })} /></label>
                    <label>{nw.kind === 'emi' ? 'EMI amount' : 'Amount'}<input type="number" min="0" step="0.01" required={nw.kind !== 'event'} value={nw.amount || ''} onChange={e => setNw({ ...nw, amount: Number(e.target.value) })} /></label>
                    {nw.kind === 'entry' && <label>Type<select value={nw.flow} onChange={e => { const f = e.target.value as CatGroup; setNw({ ...nw, flow: f, category: cats.list(f)[0] }) }}>
                      <option value="expense">Spend</option><option value="income">Income / wages</option><option value="saving">Saving / investment</option></select></label>}
                    {(nw.kind === 'bill' || nw.kind === 'income' || nw.kind === 'entry') && <label>Category<select value={nw.category} onChange={e => {
                      if (e.target.value !== '__new') return setNw({ ...nw, category: e.target.value })
                      const n = prompt('New category name'); if (n?.trim()) setNw({ ...nw, category: cats.add(nw.flow, n) })
                    }}>{cats.list(nw.flow).map(c => <option key={c}>{c}</option>)}{!cats.list(nw.flow).includes(nw.category) && <option>{nw.category}</option>}<option value="__new">＋ New category…</option></select></label>}
                    {(nw.kind === 'bill' || nw.kind === 'income') && <>
                      <label>Repeats<select value={nw.freq} onChange={e => setNw({ ...nw, freq: e.target.value as Recurring['freq'] })}>
                        <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="halfyearly">Half-yearly</option><option value="yearly">Yearly</option></select></label></>}
                    {nw.kind === 'emi' && <label>Months<input type="number" min="1" required value={nw.tenure} onChange={e => setNw({ ...nw, tenure: Number(e.target.value) })} /></label>}
                    {nw.kind !== 'event' && <label>{nw.flow === 'income' || nw.kind === 'income' ? 'Received in' : nw.flow === 'saving' ? 'Saved from' : 'Paid from'}<select required value={nw.accountId} onChange={e => setNw({ ...nw, accountId: e.target.value })}>
                      <option value="">Select account…</option>{data.accounts.filter(a => !a.closedOn && a.type !== 'credit_card' && can(a.id) === 'edit').map(a => <option key={a.id} value={a.id}>{accLabel(a, data.banks)}</option>)}</select></label>}
                  </div>
                  <div className="row"><button type="submit">{nw.kind === 'event' ? 'Next →' : 'Save'}</button><button type="button" className="ghost" onClick={() => setNw(null)}>Cancel</button></div>
                </form>
              </>
            ) : ev ? (
              <>
                <div className="modal-head"><h3>{data.events.some(x => x.id === ev.id) ? 'Edit event' : 'New event'}</h3><button className="ghost" onClick={() => setEv(null)} aria-label="Back">←</button></div>
                <form onSubmit={save} className="modal-body">
                  <input required autoFocus placeholder="Event title" value={ev.title} onChange={e => setEv({ ...ev, title: e.target.value })} style={{ width: '100%', fontSize: '1.05rem' }} />
                  <div className="grid-form">
                    <label>Date<DateInput  required value={ev.date} onChange={e => setEv({ ...ev, date: e.target.value })} /></label>
                    <label>Time<input type="time" value={ev.time ?? ''} onChange={e => setEv({ ...ev, time: e.target.value })} /></label>
                    <label>Amount (optional)<input type="number" min="0" step="0.01" value={ev.amount ?? ''} onChange={e => setEv({ ...ev, amount: e.target.value ? Number(e.target.value) : undefined })} /></label>
                    <label>Repeat<select value={ev.repeat ?? 'none'} onChange={e => setEv({ ...ev, repeat: e.target.value as CalEvent['repeat'] })}>
                      <option value="none">Does not repeat</option><option value="monthly">Every month</option><option value="yearly">Every year</option></select></label>
                    <label>Link to<select value={ev.link?.kind ?? ''} onChange={e => setEv({ ...ev, link: e.target.value ? { kind: e.target.value as NonNullable<CalEvent['link']>['kind'], id: '' } : undefined })}>
                      <option value="">Nothing</option><option value="emi">EMI / bill</option><option value="recurring">Recurring payment</option><option value="account">Account / card</option><option value="deposit">FD / RD</option><option value="txn">Transaction (recent)</option></select></label>
                    {ev.link && <label>Which one<select required value={ev.link.id} onChange={e => setEv({ ...ev, link: { ...ev.link!, id: e.target.value } })}>
                      <option value="">Select…</option>{linkChoices[ev.link.kind].map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>}
                  </div>
                  <input placeholder="Note" value={ev.note ?? ''} onChange={e => setEv({ ...ev, note: e.target.value })} style={{ width: '100%' }} />
                  <div className="row"><button type="submit">Save</button><button type="button" className="ghost" onClick={() => setEv(null)}>Cancel</button></div>
                </form>
              </>
            ) : (
              <>
                <div className="modal-head">
                  <div><h3>{selLabel}</h3><small>{dayItems.length} item{dayItems.length === 1 ? '' : 's'}</small></div>
                  <div className="row"><button onClick={() => startNew(sel)}>＋ Add</button><button className="ghost" onClick={close} aria-label="Close">✕</button></div>
                </div>
                <div className="modal-body">
                  {dayItems.length === 0 && <p className="muted" style={{ margin: 0 }}>Nothing on this day. Add an event to get started.</p>}
                  {dayItems.map(i => (
                    <div key={i.key} className={`agenda ${i.kind} ${i.done ? 'doneitem' : ''}`}>
                      <span>{KIND_ICON[i.kind]}</span>
                      <div className="grow" role="button" tabIndex={0} style={{ cursor: 'pointer' }} title="Open full details"
                        onClick={() => { const d: DetailRef | null = i.ev ? { t: 'event', id: i.ev.id } : i.src ? { t: i.src.t, id: i.src.id } : null; if (d) setDet(d) }}><b>{i.title}{i.ev?.time ? ` · ${i.ev.time}` : ''}{i.ev?.repeat && i.ev.repeat !== 'none' ? ' 🔁' : ''}</b>
                        <small>{KIND_NAME[i.kind]}{i.sub ? ` · ${i.sub}` : ''}{i.ev && who(i.ev.userId) ? ` · ${who(i.ev.userId)}` : ''}</small>
                        {i.lines && <div className="small muted" style={{ marginTop: 4, display: 'grid', gridTemplateColumns: 'auto auto', gap: '0 12px', justifyContent: 'start' }}>{i.lines.map(l => [<span key={l[0]}>{l[0]}</span>, <b key={l[0] + 'v'}>{l[1]}</b>])}</div>}
                        {i.split && i.split.i + i.split.p > 0 && <SplitBar principal={i.split.p} interest={i.split.i} est={i.split.est} />}</div>
                      <span className="amt">{i.amount ? inr(i.amount) : ''}</span>
                      <div className="acts">
                        {i.sal && (isAdmin() || i.sal.slip.userId === me?.uid) && <button className="ghost" onClick={() => salaryReceived(i.sal!.slip, i.sal!.ym, i.date > today() ? today() : i.date)}>✓ Received</button>}
                        {i.src?.t === 'emi' && (() => { const x = data.emis.find(e => e.id === i.src!.id); return x && (x.paid !== i.src!.k ? <small className="muted">Pay earlier instalments first</small> : <>
                          <button className="ghost" onClick={() => payEmi(x.id)}>✓ Paid</button>
                          <button className="ghost" onClick={() => snoozeEmi(x.id, 3)}>Snooze 3d</button>
                          <button className="ghost" onClick={() => snoozeEmi(x.id, 7)}>Snooze 7d</button></>) })()}
                        {i.src?.t === 'card' && <button className="ghost" onClick={() => setPc(pc?.id === i.src!.id ? null : { id: i.src!.id, from: '', amount: 0 })}>💳 Pay bill</button>}
                        {i.src?.t === 'rec' && (() => { const r = data.recurring.find(e => e.id === i.src!.id); return r && (r.posted !== i.src!.k ? <small className="muted">Handle earlier dues first</small> : <>
                          <button className="ghost" onClick={() => payRec(r.id, i.src!.k, true)}>{r.direction === 'in' ? '✓ Received' : '✓ Paid'}</button>
                          <button className="ghost" onClick={() => payRec(r.id, i.src!.k, false)}>Skip</button></>) })()}
                        {(i.ev || i.src) && <button className="ghost" onClick={() => setDet(i.ev ? { t: 'event', id: i.ev.id } : { t: i.src!.t, id: i.src!.id })}>Details</button>}
                        {i.to && <NavLink to={i.to}>Open ↗</NavLink>}
                        {i.ev && <>
                          {i.amount > 0 && !i.done && <button className="ghost" onClick={() => setPc(pc?.id === i.ev!.id && pc.date === i.date ? null : { id: i.ev!.id, from: '', amount: i.amount, date: i.date })}>💸 Pay</button>}
                          <button className="ghost" onClick={() => markEv(i.ev!, i.date, !i.done)}>{i.done ? 'Undo' : '✓ Done'}</button>
                          <button className="ghost" onClick={() => setEv({ ...i.ev! })}>Edit</button>
                          {isAdmin() && <button className="ghost" onClick={() => { if (confirm(`Delete "${i.ev!.title}"${i.ev!.repeat && i.ev!.repeat !== 'none' ? ' and all its repeats' : ''}?`)) remove('events', i.ev!.id) }}>Delete</button>}
                        </>}
                      </div>
                    </div>))}
                  {pc && <div className="agenda due" style={{ flexWrap: 'wrap' }}>
                    <select value={pc.from} onChange={e => setPc({ ...pc, from: e.target.value })}><option value="">Pay from…</option>{data.accounts.filter(a => a.type !== 'credit_card' && !a.closedOn).map(a => <option key={a.id} value={a.id}>{accLabel(a, data.banks)}</option>)}</select>
                    <input type="number" placeholder="Amount" value={pc.amount || ''} onChange={e => setPc({ ...pc, amount: Number(e.target.value) })} style={{ width: '7rem' }} />
                    <button onClick={payCard}>Pay</button><button className="ghost" onClick={() => setPc(null)}>Cancel</button>
                  </div>}
                </div>
              </>
            )}
          </div>
        </div>)}
    </>
  )
}

function useStoreWithBanks() {
  const s = useStore()
  return { ...s, banks: s.data.banks }
}
