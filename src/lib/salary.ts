import type { Investment, SalarySlip } from './types'

type Parts = Pick<SalarySlip, 'basic' | 'hra' | 'allowances' | 'bonus' | 'epfEmp' | 'epfEr' | 'npsEmp' | 'npsEr' | 'pt' | 'tds' | 'otherDed' | 'custom'>
const sumKind = (x: Parts, k: 'earn' | 'cut' | 'employer') => (x.custom ?? []).filter(c => c.kind === k).reduce((a, c) => a + (Number(c.amount) || 0), 0)

/** gross/net/ctc of a slip, including its custom lines (extra payouts, extra cuts, extra employer-paid items). */
export const totals = (x: Parts) => {
  const gross = x.basic + x.hra + x.allowances + x.bonus + sumKind(x, 'earn')
  const cuts = x.epfEmp + x.npsEmp + x.pt + x.tds + x.otherDed + sumKind(x, 'cut')
  return { gross, net: gross - cuts, ctc: gross + x.epfEr + x.npsEr + sumKind(x, 'employer'), cuts, earn: sumKind(x, 'earn'), cut: sumKind(x, 'cut'), employer: sumKind(x, 'employer') }
}
export const ctcOf = (x: SalarySlip) => totals(x).ctc

/** Day a salary usually lands: 31 (meaning month end) when the last credit was on its month's last day. */
export const creditDay = (d?: string) => { if (!d) return 28; const [y, m, dd] = d.split('-').map(Number); return dd >= new Date(y, m, 0).getDate() ? 31 : dd }

export const RETIRE_RATE = { EPF: 8.25, NPS: 10 } as const

/** Balance now of EPF / NPS estimated from slips alone (0 start, monthly interest, average of last 3 slips for gaps). */
export function estimateRetire(slips: SalarySlip[], kind: 'EPF' | 'NPS', cur: string, rate: number = RETIRE_RATE[kind]) {
  const emp = kind === 'EPF' ? 'epfEmp' : 'npsEmp', er = kind === 'EPF' ? 'epfEr' : 'npsEr'
  const sl = [...slips].sort((a, b) => a.month.localeCompare(b.month))
  if (!sl.some(x => x[emp] + x[er] > 0)) return null
  const recent = sl.slice(-3)
  const avgE = recent.reduce((a, x) => a + x[emp], 0) / recent.length
  const avgR = recent.reduce((a, x) => a + x[er], 0) / recent.length
  const next = (m: string) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}` }
  let m = sl[0].month, bal = 0, put = 0
  for (let first = true; m <= cur; m = next(m), first = false) {
    const x = sl.find(v => v.month === m)
    const e = x ? x[emp] : avgE, r = x ? x[er] : avgR
    bal += (first ? 0 : bal * rate / 1200) + e + r
    put += e + r
  }
  return { current: Math.round(bal), invested: Math.round(put) }
}

/** EPF / NPS investments that exist only as an estimate from salary slips (no balance has been entered). */
export function autoRetire(slips: SalarySlip[], existing: Investment[], nameOf: (uid: string) => string, cur: string, today: string): Investment[] {
  const out: Investment[] = []
  for (const uid of [...new Set(slips.map(x => x.userId))]) {
    for (const kind of ['EPF', 'NPS'] as const) {
      if (existing.some(i => i.userId === uid && i.instrument === kind)) continue
      const e = estimateRetire(slips.filter(x => x.userId === uid), kind, cur)
      if (e) out.push({ id: `auto-${kind}-${uid}`, userId: uid, name: `${kind} – ${nameOf(uid)} (from salary slips)`, instrument: kind, invested: e.invested, current: e.current, date: today, auto: true })
    }
  }
  return out
}
