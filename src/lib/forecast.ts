import type { Data } from './types'
import { addDays, addMonths, balances, dueAt, isFlow, nextDueOf, premiumDates, today } from './utils'
import { creditDay } from './salary'
import { dueOf } from '../components/Recurring'

export interface FEvent { date: string; title: string; kind: string; amount: number; accountId?: string; to: string }

/** Every known future money movement (+ in / − out) until `days` ahead. Overdue items land on today. */
export function schedule(data: Data, days = 90): FEvent[] {
  const t = today(), end = addDays(t, days), out: FEvent[] = []
  const put = (date: string, title: string, kind: string, amount: number, accountId: string | undefined, to: string) => {
    if (!amount || date > end) return
    out.push({ date: date < t ? t : date, title, kind, amount, accountId, to })
  }
  const ei = (data.settings.find(x => x.id === 'family') as { expectedIncome?: { amount: number; day: number } } | undefined)?.expectedIncome
  if (ei?.amount) {
    const day = String(Math.min(28, Math.max(1, ei.day || 1))).padStart(2, '0')
    let dt = t.slice(0, 8) + day; if (dt < t) dt = addMonths(dt, 1)
    for (; dt <= end; dt = addMonths(dt, 1)) put(dt, 'Expected income', 'Income', ei.amount, undefined, '/insights')
  }
  if (!ei?.amount) {
    const latest = new Map<string, (typeof data.salary)[number]>()
    ;[...data.salary].sort((a, b) => b.month.localeCompare(a.month)).forEach(x => { if (!latest.has(x.userId)) latest.set(x.userId, x) })
    latest.forEach(x => {
      const day = String(creditDay(data.txns.find(tx => tx.id === x.txnId)?.date))
      const at = (ym: string) => { const [yy, mm] = ym.split('-').map(Number); return `${ym}-${String(Math.min(Number(day), new Date(yy, mm, 0).getDate())).padStart(2, '0')}` }
      let ym = t.slice(0, 7); if (at(ym) < t) ym = addMonths(ym + '-01', 1).slice(0, 7)
      for (; at(ym) <= end; ym = addMonths(ym + '-01', 1).slice(0, 7)) if (!data.salary.some(y => y.userId === x.userId && y.month === ym)) put(at(ym), `Salary${x.employer ? ' · ' + x.employer : ''}`, 'Income', x.net, x.accountId, '/family/' + x.userId)
    })
  }
  data.emis.filter(e => (e.status ?? 'active') === 'active').forEach(e => {
    for (let k = e.paid; k < e.tenure; k++) {
      const d = k === e.paid ? nextDueOf(e) : dueAt(e, k)
      if (d > end) break
      put(d, e.title, 'EMI / bill', -e.monthly, e.accountId, '/bills')
    }
  })
  data.recurring.filter(r => r.active).forEach(r => {
    const first = dueOf(r, r.posted), amt = r.revisions[r.revisions.length - 1]?.amount ?? 0
    const s = { startDate: first, dueDay: Number(first.slice(8, 10)), billDate: first, freq: r.freq, every: r.every, paid: 0 }
    for (let k = 0; k < 400; k++) {
      const d = dueAt(s, k); if (d > end || (r.endDate && d > r.endDate)) break
      put(d, r.title, 'Recurring', r.direction === 'in' ? amt : -amt, r.accountId, '/bills')
    }
  })
  data.deposits.filter(d => (d.status ?? 'active') === 'active').forEach(d => {
    const acc = d.payoutAccountId ?? d.accountId
    const pend = (d.payouts ?? []).filter(p => !p.paid)
    pend.forEach(p => put(p.date, d.name, `${d.kind} payout`, p.interest + p.principal, acc, '/deposits'))
    if (!(d.payouts ?? []).length) put(d.maturityDate, d.name, `${d.kind} maturity`, d.maturityAmount, acc, '/wealth')
    if (d.kind === 'RD' && d.maturityDate >= t) {
      let dt = t.slice(0, 8) + d.startDate.slice(8, 10); if (dt < t) dt = addMonths(dt, 1)
      for (; dt <= end && dt <= d.maturityDate; dt = addMonths(dt, 1)) put(dt, d.name, 'RD instalment', -d.monthly, d.accountId, '/wealth')
    }
    premiumDates(d, t, end).forEach(dt => put(dt, d.name, 'Policy premium', -(d.premium ?? 0), d.accountId, '/deposits'))
  })
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

const liquid = (data: Data) => data.accounts.filter(a => !a.closedOn && !a.balHidden && (a.type === 'savings' || a.type === 'current'))

export interface LowBalance { accountId: string; name: string; date: string; short: number; trigger: string }

/** Savings / current accounts whose projected balance goes below zero, with the first item that causes it. */
export function lowBalances(data: Data, days = 30): LowBalance[] {
  const bal = balances(data.accounts, data.txns), ev = schedule(data, days), res: LowBalance[] = []
  liquid(data).forEach(a => {
    let b = bal.get(a.id) ?? 0
    for (const e of ev.filter(x => x.accountId === a.id)) {
      b += e.amount
      if (b < -0.005) { res.push({ accountId: a.id, name: a.name, date: e.date, short: -b, trigger: e.title }); break }
    }
  })
  return res
}

/** Daily projected total balance of savings + current accounts. */
export function forecast(data: Data, days = 90) {
  const bal = balances(data.accounts, data.txns), ids = new Set(liquid(data).map(a => a.id))
  let b = [...bal].filter(([id]) => ids.has(id)).reduce((s, [, v]) => s + v, 0)
  const start = b, ev = schedule(data, days).filter(e => !e.accountId || ids.has(e.accountId))
  const pts: { date: string; balance: number }[] = []
  for (let i = 0; i <= days; i++) {
    const d = addDays(today(), i)
    ev.filter(e => e.date === d).forEach(e => { b += e.amount })
    pts.push({ date: d, balance: Math.round(b) })
  }
  return { start, pts, events: ev }
}

export const monthStats = (data: Data, ym: string) => {
  const tx = data.txns.filter(t => isFlow(t) && t.date.startsWith(ym))
  const sum = (f: (t: (typeof tx)[number]) => boolean) => tx.filter(f).reduce((s, t) => s + t.amount, 0)
  return { income: sum(t => t.direction === 'in'), spend: sum(t => t.direction === 'out'), tx }
}
