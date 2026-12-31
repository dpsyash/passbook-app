import type { Account, Bank, Data, Member, Txn } from './types'

export const inr = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(n)

export interface Filters {
  from: string; to: string; userId: string; bankId: string; accountId: string
  type: string; category: string; direction: string; min: string; max: string; text: string
}
export const noFilters: Filters = {
  from: '', to: '', userId: '', bankId: '', accountId: '', type: '', category: '',
  direction: '', min: '', max: '', text: '',
}

export function applyFilters(txns: Txn[], f: Filters, accounts: Account[]) {
  const acc = new Map(accounts.map(a => [a.id, a]))
  const q = f.text.trim().toLowerCase()
  return txns.filter(t => {
    if (f.from && t.date < f.from) return false
    if (f.to && t.date > f.to) return false
    if (f.userId && t.userId !== f.userId) return false
    if (f.accountId && t.accountId !== f.accountId) return false
    if (f.bankId && acc.get(t.accountId)?.bankId !== f.bankId) return false
    if (f.type && t.type !== f.type) return false
    if (f.category && t.category !== f.category) return false
    if (f.direction && t.direction !== f.direction) return false
    if (f.min && t.amount < Number(f.min)) return false
    if (f.max && t.amount > Number(f.max)) return false
    if (q && !`${t.note} ${t.category} ${t.tags.join(' ')}`.toLowerCase().includes(q)) return false
    return true
  })
}

/** Newest first: when it happened, then when it was entered, then last edit. */
export const byTxnDate = (a: Txn, b: Txn) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
export const byTxnDateAsc = (a: Txn, b: Txn) => -byTxnDate(a, b) || a.id.localeCompare(b.id)
export const stamp = (iso?: string) => iso ? iso.slice(0, 16).replace('T', ' ') : ''
/** Real income/spending only: excludes reversed pairs, balance adjustments and own-account transfers (they still count in balances). */
export const isFlow = (t: Txn) => !t.reversedBy && !t.reversalOf && t.type !== 'adjustment' && t.type !== 'transfer'
export const signed = (t: Txn) => (t.direction === 'in' ? t.amount : -t.amount)

export function balances(accounts: Account[], txns: Txn[]) {
  const m = new Map(accounts.map(a => [a.id, a.opening]))
  txns.forEach(t => m.set(t.accountId, (m.get(t.accountId) ?? 0) + signed(t)))
  accounts.forEach(a => { if (a.balHidden) m.set(a.id, 0) })
  return m
}

export const nameOf = {
  user: (ms: Member[], id: string) => ms.find(m => m.uid === id)?.name ?? '—',
  bank: (bs: Bank[], id: string) => bs.find(b => b.id === id)?.name ?? '—',
  account: (as: Account[], id: string) => as.find(a => a.id === id)?.name ?? '—',
}

export function downloadCsv(file: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
  const blob = new Blob([rows.map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = file
  a.click()
  URL.revokeObjectURL(a.href)
}

export const today = () => new Date().toISOString().slice(0, 10)

export function addMonths(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z')
  const day = d.getUTCDate()
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return d.toISOString().slice(0, 10)
}
export function monthsDiff(a: string, b: string) {
  const x = new Date(a), y = new Date(b)
  let m = (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth()
  if (y.getDate() < x.getDate()) m--
  return Math.max(0, m)
}
// Indian banks compound FD/RD interest quarterly
export const fdMaturity = (p: number, rate: number, months: number) => Math.round(p * Math.pow(1 + rate / 400, (4 * months) / 12))
export function rdMaturity(monthly: number, rate: number, months: number) {
  let s = 0
  for (let i = 0; i < months; i++) s += monthly * Math.pow(1 + rate / 400, (4 * (months - i)) / 12)
  return Math.round(s)
}

export const FREQS = [['weekly', 'Weekly'], ['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['halfyearly', 'Half-yearly'], ['yearly', 'Yearly'], ['custom', 'Custom (every N days)']] as const
type Sched = { startDate: string; dueDay: number; billDate?: string; freq?: string; every?: number; paid: number; nextDue?: string }
export function addDays(date: string, n: number) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
/** Due date of the k-th instalment (0-based) from the bill date and recurrence. */
export function dueAt(e: Sched, k: number) {
  let base = e.billDate
  if (!base) {
    const day = String(Math.min(Math.max(e.dueDay, 1), 28)).padStart(2, '0')
    const first = `${e.startDate.slice(0, 7)}-${day}`
    base = first < e.startDate ? addMonths(first, 1) : first
  }
  switch (e.freq) {
    case 'weekly': return addDays(base, 7 * k)
    case 'quarterly': return addMonths(base, 3 * k)
    case 'halfyearly': return addMonths(base, 6 * k)
    case 'yearly': return addMonths(base, 12 * k)
    case 'custom': return addDays(base, Math.max(1, e.every || 30) * k)
    default: return addMonths(base, k)
  }
}
export function nextDueOf(e: Sched) { return e.nextDue || dueAt(e, e.paid) }
export const daysUntil = (iso: string) => Math.round((new Date(iso + 'T00:00:00').getTime() - new Date(today() + 'T00:00:00').getTime()) / 864e5)

export const accLabel = (a: { name: string; type: string; last4?: string; bankId: string }, banks: { id: string; name: string }[]) =>
  `${banks.find(b => b.id === a.bankId)?.name ?? '—'} · ${a.name} · ${a.type}${a.last4 ? ` · ••${a.last4}` : ''}`

/** Monthly instalment for principal p at annual rate r% over n months. */
export const emiFor = (p: number, r: number, n: number) => {
  const m = r / 1200
  return n > 0 ? (m === 0 ? p / n : (p * m * (1 + m) ** n) / ((1 + m) ** n - 1)) : 0
}
/** Months needed to clear principal p paying emi each month at annual rate r% (Infinity if the EMI can't cover the interest). */
export const monthsToClear = (p: number, r: number, emi: number) => {
  if (p <= 0) return 0
  const m = r / 1200
  if (m === 0) return Math.ceil(p / emi)
  if (emi <= p * m) return Infinity
  return Math.ceil(Math.log(emi / (emi - p * m)) / Math.log(1 + m))
}
/** Interest charged for one month on an outstanding principal. */
export const monthInterest = (outstanding: number, r: number) => Math.round(outstanding * r / 1200 * 100) / 100

export const PREMIUM_MONTHS = { monthly: 1, quarterly: 3, halfyearly: 6, yearly: 12 } as const
/** Premium due dates of a policy within [from, to], never beyond its maturity. */
export function premiumDates(d: { startDate: string; maturityDate: string; premium?: number; premiumFreq?: keyof typeof PREMIUM_MONTHS; status?: string }, from: string, to: string): string[] {
  if (d.premium == null || !(d.premium > 0) || (d.status ?? 'active') !== 'active') return []
  const step = PREMIUM_MONTHS[d.premiumFreq ?? 'yearly']
  const out: string[] = []
  for (let k = 0; k < 1200; k++) {
    const dt = addMonths(d.startDate, k * step)
    if (dt > to || dt > d.maturityDate) break
    if (dt >= from) out.push(dt)
  }
  return out
}

const isSav = (a: Account) => (a.type === 'savings' || a.type === 'current') && !a.closedOn
/** Loans that the account is paying for (EMI source), whichever bank the loan is with. */
export const loansPaidFrom = (d: Data, sid: string) =>
  d.accounts.filter(l => l.type === 'loan' && (l.linked?.includes(sid) || d.emis.some(e => e.loanAccountId === l.id && e.accountId === sid)))
/** The loan's home: the owner's savings/current account at the loan's own bank (not the one the EMI is paid from). */
export const loanParent = (d: Data, l: Account) => {
  const c = d.accounts.filter(s => isSav(s) && s.id !== l.id && s.bankId === l.bankId && s.userId === l.userId)
  return c.find(s => l.linked?.includes(s.id) || d.emis.some(e => e.loanAccountId === l.id && e.accountId === s.id)) ?? c[0]
}
/** Loans with this bank account as their home. */
export const loansUnder = (d: Data, sid: string) => d.accounts.filter(l => l.type === 'loan' && loanParent(d, l)?.id === sid)
export const loanHasParent = (d: Data, l: Account) => l.type === 'loan' && !!loanParent(d, l)

export interface LoanRow { id: string; date: string; emi: number; i: number; p: number; bal: number; pre: boolean }
/** Single source for a loan's history: live ledger entries (by transaction id) replayed in date order from the opening amount. */
export function loanLedger(data: Data, loan: Account, rate: number): LoanRow[] {
  const legs = data.txns.filter(t => t.accountId === loan.id && (t.emiSplit || t.tags?.includes('prepayment')) && !t.reversedBy && !t.reversalOf).sort(byTxnDateAsc)
  let rem = Math.abs(loan.opening)
  return legs.map(t => {
    if (!t.emiSplit) { const p = Math.min(rem, t.amount); rem -= p; return { id: t.id, date: t.date, emi: t.amount, i: 0, p, bal: Math.max(0, rem), pre: true } }
    const paid = t.emiSplit.principal + t.emiSplit.interest
    const i = Math.round(rem * rate / 1200 * 100) / 100, p = Math.min(rem, Math.max(0, paid - i))
    rem -= p
    return { id: t.id, date: t.date, emi: paid, i: paid - p, p, bal: Math.max(0, rem), pre: false }
  })
}
