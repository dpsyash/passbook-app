import type { SalarySlip } from './types'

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
