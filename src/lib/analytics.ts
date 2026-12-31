import type { Data, Txn } from './types'
import { isFlow, premiumDates } from './utils'

const pad = (n: number) => String(n).padStart(2, '0')

/** Indian financial year starts 1 April. */
export const fyOf = (date: string) => { const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)); return m >= 4 ? y : y - 1 }
export const fyRange = (fy: number) => ({ from: `${fy}-04-01`, to: `${fy + 1}-03-31` })
export const fyLabel = (fy: number) => `FY ${fy}-${String(fy + 1).slice(2)}`

export interface Period { id: string; label: string; from: string; to: string; prev?: { from: string; to: string } }

export function periods(txns: Txn[], today: string): Period[] {
  const fys = new Set<number>([fyOf(today)])
  txns.forEach(t => fys.add(fyOf(t.date)))
  const list: Period[] = [...fys].sort((a, b) => b - a).map(fy => ({ id: `fy${fy}`, label: fyLabel(fy), ...fyRange(fy), prev: fyRange(fy - 1) }))
  const d = new Date(today + 'T00:00:00Z')
  const back = (n: number) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() - n); return x.toISOString().slice(0, 10) }
  const month = today.slice(0, 7)
  return [
    { id: 'm', label: 'This month', from: `${month}-01`, to: `${month}-31`, prev: { from: back(1).slice(0, 7) + '-01', to: back(1).slice(0, 7) + '-31' } },
    { id: 'l12', label: 'Last 12 months', from: back(12), to: today, prev: { from: back(24), to: back(12) } },
    ...list,
    { id: 'all', label: 'All time', from: '0000-01-01', to: '9999-12-31' },
  ]
}

export interface MonthRow { month: string; label: string; income: number; spend: number; emi: number; invest: number; net: number; cum: number }
export interface Summary {
  income: number; spend: number; emi: number; invest: number; saved: number; rate: number; count: number
  months: MonthRow[]; expCats: { name: string; value: number }[]; incCats: { name: string; value: number }[]
  weekday: { day: string; value: number }[]; top: Txn[]; avgDaily: number; deficitMonths: number
}

const isIncome = (t: Txn) => t.direction === 'in' && t.type === 'income'
const isSpend = (t: Txn) => t.direction === 'out' && (t.type === 'expense' || t.type === 'bill')
const isEmi = (t: Txn) => t.direction === 'out' && t.type === 'emi'
const isInvest = (t: Txn) => t.direction === 'out' && t.type === 'investment'

export function summarize(all: Txn[], from: string, to: string): Summary {
  const txs = all.filter(t => isFlow(t) && t.date >= from && t.date <= to)
  const mm = new Map<string, MonthRow>()
  const exp = new Map<string, number>(), inc = new Map<string, number>()
  const wd = [0, 0, 0, 0, 0, 0, 0]
  let income = 0, spend = 0, emi = 0, invest = 0
  const get = (m: string) => { let r = mm.get(m); if (!r) { r = { month: m, label: new Date(m + '-01T00:00:00').toLocaleString('en-IN', { month: 'short', year: '2-digit' }), income: 0, spend: 0, emi: 0, invest: 0, net: 0, cum: 0 }; mm.set(m, r) } return r }
  txs.forEach(t => {
    const r = get(t.date.slice(0, 7))
    if (isIncome(t)) { income += t.amount; r.income += t.amount; inc.set(t.category || 'Other', (inc.get(t.category || 'Other') ?? 0) + t.amount) }
    else if (isSpend(t)) { spend += t.amount; r.spend += t.amount; exp.set(t.category || 'Other', (exp.get(t.category || 'Other') ?? 0) + t.amount); wd[(new Date(t.date + 'T00:00:00').getDay() + 6) % 7] += t.amount }
    else if (isEmi(t)) { emi += t.amount; r.emi += t.amount }
    else if (isInvest(t)) { invest += t.amount; r.invest += t.amount }
  })
  // fill the gaps so the trend line has no holes
  const keys = [...mm.keys()].sort()
  if (keys.length > 1) {
    let [y, m] = keys[0].split('-').map(Number)
    const [ey, em] = keys[keys.length - 1].split('-').map(Number)
    while (y < ey || (y === ey && m <= em)) { get(`${y}-${pad(m)}`); m++; if (m > 12) { m = 1; y++ } }
  }
  let cum = 0
  const months = [...mm.values()].sort((a, b) => a.month.localeCompare(b.month)).map(r => { r.net = r.income - r.spend - r.emi - r.invest; cum += r.income - r.spend - r.emi; r.cum = cum; return r })
  const arr = (m: Map<string, number>) => [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  const saved = income - spend - emi
  const days = Math.max(1, new Set(txs.map(t => t.date)).size)
  return {
    income, spend, emi, invest, saved, rate: income > 0 ? saved / income : 0, count: txs.length, months,
    expCats: arr(exp), incCats: arr(inc),
    weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => ({ day, value: wd[i] })),
    top: txs.filter(isSpend).sort((a, b) => b.amount - a.amount).slice(0, 5),
    avgDaily: spend / days, deficitMonths: months.filter(r => r.income - r.spend - r.emi < 0).length,
  }
}

export interface Insight { icon: string; tone: 'good' | 'warn' | 'bad' | 'info'; text: string }
const fmt = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN')

export function insights(s: Summary, prev?: Summary): Insight[] {
  const out: Insight[] = []
  if (!s.count) return [{ icon: '🗒️', tone: 'info', text: 'No transactions in this period yet — add some in the Passbook to see insights.' }]
  if (s.income > 0) {
    const r = Math.round(s.rate * 100)
    out.push(r >= 30 ? { icon: '🏆', tone: 'good', text: `Excellent: you kept ${r}% of income after spends and EMIs.` }
      : r >= 10 ? { icon: '👍', tone: 'good', text: `You kept ${r}% of income. Aim for 20–30% for a comfortable cushion.` }
        : r >= 0 ? { icon: '⚠️', tone: 'warn', text: `Only ${r}% of income was left over — spending is close to earnings.` }
          : { icon: '🚨', tone: 'bad', text: `Spending and EMIs exceeded income by ${fmt(-s.saved)} in this period.` })
    const burden = s.emi / s.income
    if (burden > 0.4) out.push({ icon: '🏦', tone: 'bad', text: `EMIs take ${Math.round(burden * 100)}% of income. Above 40% is risky — consider prepaying the costliest loan.` })
    else if (burden > 0.2) out.push({ icon: '🏦', tone: 'warn', text: `EMIs take ${Math.round(burden * 100)}% of income. Keep it under 30–40%.` })
    else if (s.emi > 0) out.push({ icon: '🏦', tone: 'good', text: `EMIs are only ${Math.round(burden * 100)}% of income — healthy.` })
  }
  if (s.expCats[0] && s.spend > 0) out.push({ icon: '🍰', tone: 'info', text: `${s.expCats[0].name} is the biggest spend: ${fmt(s.expCats[0].value)} (${Math.round(s.expCats[0].value / s.spend * 100)}% of all spends).` })
  const worst = [...s.months].sort((a, b) => b.spend - a.spend)[0]
  if (worst && s.months.length > 1) out.push({ icon: '📈', tone: 'info', text: `Highest spending month: ${worst.label} at ${fmt(worst.spend)}.` })
  if (s.deficitMonths > 0 && s.months.length > 1) out.push({ icon: '📉', tone: 'warn', text: `${s.deficitMonths} of ${s.months.length} months spent more than they earned.` })
  const topDay = [...s.weekday].sort((a, b) => b.value - a.value)[0]
  if (topDay && topDay.value > 0) out.push({ icon: '📅', tone: 'info', text: `You spend most on ${topDay.day}s.` })
  if (s.invest > 0 && s.income > 0) out.push({ icon: '🌱', tone: 'good', text: `${fmt(s.invest)} went into investments (${Math.round(s.invest / s.income * 100)}% of income).` })
  else if (s.income > 0) out.push({ icon: '🌱', tone: 'warn', text: 'Nothing was invested in this period — even a small SIP builds wealth.' })
  if (prev && prev.spend > 0 && s.spend > 0) {
    const d = (s.spend - prev.spend) / prev.spend
    if (Math.abs(d) >= 0.05) out.push({ icon: d > 0 ? '⬆️' : '⬇️', tone: d > 0 ? 'warn' : 'good', text: `Spending is ${Math.abs(Math.round(d * 100))}% ${d > 0 ? 'higher' : 'lower'} than the previous period.` })
  }
  return out
}

/** 0–100 financial-health score: savings rate, EMI burden and months in deficit. */
export function healthScore(s: Summary) {
  if (!s.count || s.income <= 0) return { score: 0, parts: [] as { label: string; got: number; max: number }[] }
  const save = Math.max(0, Math.min(1, s.rate / 0.3)) * 40
  const emi = (1 - Math.max(0, Math.min(1, (s.emi / s.income - 0.2) / 0.3))) * 30
  const def = (1 - (s.months.length ? s.deficitMonths / s.months.length : 0)) * 30
  const parts = [{ label: 'Savings rate', got: Math.round(save), max: 40 }, { label: 'EMI burden', got: Math.round(emi), max: 30 }, { label: 'Months in surplus', got: Math.round(def), max: 30 }]
  return { score: Math.round(save + emi + def), parts }
}

/* ----------------------------- Income-tax worksheet ----------------------------- */

export type TaxSection = '80C' | '80D' | '24b' | '80TTA' | '80CCD1B'
export const CAPS: Record<TaxSection, number> = { '80C': 150000, '80D': 25000, '24b': 200000, '80TTA': 10000, '80CCD1B': 50000 }
export interface Line { id: string; label: string; amount: number; section?: TaxSection; on: boolean; note?: string }

export interface TaxReport {
  fy: number; income: Line[]; gross: number; deductions: Line[]
}

const SAVINGS_80C = /ppf|elss|nsc|ssy|sukanya|tax.?sav|lic|ulip/i
const HOME = /home|house|housing/i

export function taxReport(d: Data, uid: string, fy: number): TaxReport {
  const { from, to } = fyRange(fy)
  const mine = (id: string) => !uid || id === uid
  const tx = d.txns.filter(t => isFlow(t) && t.date >= from && t.date <= to && mine(t.userId))
  const accType = new Map(d.accounts.map(a => [a.id, a.type]))
  const sum = (f: (t: Txn) => boolean) => tx.filter(f).reduce((s, t) => s + t.amount, 0)
  const inCat = (...c: string[]) => (t: Txn) => t.direction === 'in' && t.type === 'income' && c.includes(t.category)
  const known = ['Salary', 'Daily wages', 'Bonus', 'Business', 'Rent received', 'Interest', 'Dividend', 'Gift', 'Refund']

  const salary = sum(inCat('Salary', 'Daily wages', 'Bonus', 'Business'))
  const rent = sum(inCat('Rent received'))
  const savInt = sum(t => inCat('Interest')(t) && ['savings', 'current'].includes(accType.get(t.accountId) ?? ''))
  const otherInt = sum(inCat('Interest')) - savInt
  const dividend = sum(inCat('Dividend'))
  const other = sum(t => t.direction === 'in' && t.type === 'income' && !known.includes(t.category))
  const exempt = sum(inCat('Gift', 'Refund'))

  let depInt = 0
  d.deposits.filter(x => mine(x.userId)).forEach(x => {
    (x.payouts ?? []).forEach(p => { if (p.paid && p.paid >= from && p.paid <= to) depInt += p.interest })
    if (x.closedDate && x.closedDate >= from && x.closedDate <= to && !x.monthly && x.closedAmount != null && x.closedAmount > x.principal) depInt += x.closedAmount - x.principal
  })

  const income: Line[] = [
    { id: 'salary', label: 'Salary, wages & business', amount: salary, on: true },
    { id: 'rent', label: 'Rent received (after 30% standard deduction)', amount: Math.round(rent * 0.7), on: true, note: `Gross ${fmt(rent)}` },
    { id: 'savint', label: 'Savings-account interest', amount: savInt, on: true },
    { id: 'othint', label: 'Other interest', amount: otherInt, on: true },
    { id: 'depint', label: 'FD / bond interest from deposit records', amount: depInt, on: true, note: 'Untick if you also entered it as "Interest" income' },
    { id: 'div', label: 'Dividends', amount: dividend, on: true },
    { id: 'other', label: 'Other income', amount: other, on: true },
    { id: 'exempt', label: 'Gifts & refunds (usually not taxable)', amount: exempt, on: false },
  ]
  // Salary slips: the passbook holds only the take-home, so add back what was withheld (or the whole gross when no credit was logged)
  const slips = d.salary.filter(x => mine(x.userId) && x.month + '-28' >= from && x.month + '-01' <= to)
  const slipGross = slips.reduce((a, x) => a + (x.txnId ? x.gross - x.net : x.gross), 0)
  if (slipGross > 0) income.splice(1, 0, { id: 'slips', label: 'Salary withheld at source (from salary slips)', amount: Math.round(slipGross), on: true, note: 'EPF, NPS, tax and other cuts that never reached your account' })
  const incomeF = income.filter(l => l.amount > 0)

  const ded: Line[] = []
  const ins = sum(t => t.direction === 'out' && t.category === 'Insurance')
  if (ins) ded.push({ id: 'ins', label: 'Insurance premiums paid', amount: ins, section: '80C', on: true, note: 'Only life insurance counts under 80C' })
  const pol = d.deposits.filter(x => mine(x.userId) && x.kind === 'Policy' && x.premium).reduce((s, x) => s + premiumDates(x, from, to).length * (x.premium ?? 0), 0)
  if (pol) ded.push({ id: 'pol', label: 'Policy premiums (from records)', amount: pol, section: '80C', on: true, note: 'Untick if already counted above' })
  const inv = d.investments.filter(x => mine(x.userId) && x.date >= from && x.date <= to && SAVINGS_80C.test(`${x.instrument} ${x.name}`)).reduce((s, x) => s + x.invested, 0)
  if (inv) ded.push({ id: 'inv', label: 'PPF / ELSS / tax-saving investments', amount: inv, section: '80C', on: true })
  const ppf = d.deposits.filter(x => mine(x.userId) && x.kind === 'PPF' && x.startDate >= from && x.startDate <= to).reduce((s, x) => s + x.principal, 0)
  if (ppf) ded.push({ id: 'ppf', label: 'PPF deposits', amount: ppf, section: '80C', on: true })
  const fees = sum(t => t.direction === 'out' && t.category === 'School fees')
  if (fees) ded.push({ id: 'fees', label: 'Children tuition fees', amount: fees, section: '80C', on: true, note: 'Tuition only, up to 2 children' })
  const health = sum(t => t.direction === 'out' && t.category === 'Health')
  if (health) ded.push({ id: 'health', label: 'Health spends / mediclaim', amount: health, section: '80D', on: false, note: 'Premiums qualify; plain medical bills mostly do not' })
  d.accounts.filter(a => a.type === 'loan' && mine(a.userId)).forEach(a => {
    let p = 0, i = 0
    d.txns.filter(t => t.accountId === a.id && !t.reversedBy && !t.reversalOf && t.date >= from && t.date <= to && t.direction === 'in').forEach(t => { if (t.emiSplit) { p += t.emiSplit.principal; i += t.emiSplit.interest } })
    const home = HOME.test(a.name)
    if (p) ded.push({ id: `lp${a.id}`, label: `${a.name}: principal repaid`, amount: Math.round(p), section: '80C', on: home, note: home ? 'Home loan' : 'Only home loans qualify' })
    if (i) ded.push({ id: `li${a.id}`, label: `${a.name}: interest paid`, amount: Math.round(i), section: '24b', on: home, note: home ? 'Home loan' : 'Only home loans qualify' })
  })
  const epf = slips.reduce((a, x) => a + x.epfEmp, 0), nps = slips.reduce((a, x) => a + x.npsEmp, 0)
  if (epf) ded.push({ id: 'epf', label: 'EPF (your share, from salary slips)', amount: Math.round(epf), section: '80C', on: true })
  if (nps) ded.push({ id: 'nps', label: 'NPS (your share, from salary slips)', amount: Math.round(nps), section: '80CCD1B', on: true, note: 'Extra ₹50,000 over 80C, old regime only' })
  if (savInt) ded.push({ id: 'tta', label: 'Savings interest (80TTA)', amount: savInt, section: '80TTA', on: true })

  const gross = incomeF.filter(l => l.on).reduce((s, l) => s + l.amount, 0)
  return { fy, income: incomeF, gross, deductions: ded }
}

const fmtN = fmt

function slabTax(taxable: number, slabs: [number, number][]) {
  let tax = 0, lo = 0
  const rows: { from: number; to: number; rate: number; tax: number }[] = []
  for (const [hi, rate] of slabs) {
    const part = Math.max(0, Math.min(taxable, hi) - lo)
    if (part > 0) rows.push({ from: lo, to: Math.min(taxable, hi), rate, tax: part * rate })
    tax += part * rate; lo = hi
  }
  return { tax, rows }
}

export interface RegimeTax { taxable: number; slabTax: number; rebate: number; cess: number; total: number; rows: { from: number; to: number; rate: number; tax: number }[]; stdDed: number; deductions: number }

/** Estimates only. New regime follows the Budget 2025 slabs (nil up to ₹4L, 87A rebate to ₹12L); old regime uses the classic slabs. */
export function estimateTax(gross: number, deductions: number, regime: 'new' | 'old'): RegimeTax {
  const INF = Infinity
  const slabs: [number, number][] = regime === 'new'
    ? [[400000, 0], [800000, .05], [1200000, .1], [1600000, .15], [2000000, .2], [2400000, .25], [INF, .3]]
    : [[250000, 0], [500000, .05], [1000000, .2], [INF, .3]]
  const stdDed = gross > 0 ? (regime === 'new' ? 75000 : 50000) : 0
  const ded = regime === 'old' ? deductions : 0
  const taxable = Math.max(0, Math.round((gross - stdDed - ded) / 10) * 10)
  const { tax, rows } = slabTax(taxable, slabs)
  const rebate = regime === 'new' ? (taxable <= 1200000 ? tax : 0) : (taxable <= 500000 ? Math.min(tax, 12500) : 0)
  const after = tax - rebate
  const cess = after * 0.04
  return { taxable, slabTax: tax, rebate, cess, total: Math.round(after + cess), rows, stdDed, deductions: ded }
}

export const cappedDeductions = (lines: Line[], on: Record<string, boolean>) => {
  const per: Record<TaxSection, number> = { '80C': 0, '80D': 0, '24b': 0, '80TTA': 0, '80CCD1B': 0 }
  lines.forEach(l => { if (l.section && (on[l.id] ?? l.on)) per[l.section] += l.amount })
  const used = { '80C': Math.min(per['80C'], CAPS['80C']), '80D': Math.min(per['80D'], CAPS['80D']), '24b': Math.min(per['24b'], CAPS['24b']), '80TTA': Math.min(per['80TTA'], CAPS['80TTA']), '80CCD1B': Math.min(per['80CCD1B'], CAPS['80CCD1B']) }
  return { raw: per, used, total: used['80C'] + used['80D'] + used['24b'] + used['80TTA'] + used['80CCD1B'] }
}
export { fmtN as money }
