import { describe, expect, it } from 'vitest'
import { deriveValues } from './invTypes'
import { addMonths, dueAt, emiFor, monthsToClear, premiumDates } from './utils'

describe('finance helpers', () => {
  it('rolls months at month end', () => expect(addMonths('2026-01-31', 1)).toBe('2026-02-28'))
  it('computes monthly dues from the bill date', () => {
    const e = { startDate: '2026-01-05', dueDay: 5, paid: 0, freq: 'monthly' }
    expect(dueAt(e, 0)).toBe('2026-01-05')
    expect(dueAt(e, 2)).toBe('2026-03-05')
    expect(dueAt({ ...e, freq: 'weekly' }, 2)).toBe('2026-01-19')
  })
  it('EMI and months-to-clear are consistent', () => {
    const emi = emiFor(100000, 12, 12)
    expect(monthsToClear(100000, 12, Math.ceil(emi))).toBe(12)
    expect(monthsToClear(100000, 12, 500)).toBe(Infinity)
  })
  it('lists yearly premium dates inside the window', () => {
    const d = { startDate: '2024-03-10', maturityDate: '2030-03-10', premium: 1000, premiumFreq: 'yearly' as const }
    expect(premiumDates(d, '2026-01-01', '2027-12-31')).toEqual(['2026-03-10', '2027-03-10'])
  })
  it('derives invested and current value from qty × price fields', () => {
    const fields = [{ id: 'q', label: 'Qty', type: 'number' as const, role: 'qty' as const }, { id: 'b', label: 'Buy', type: 'money' as const, role: 'buy' as const }, { id: 'n', label: 'Now', type: 'money' as const, role: 'now' as const }]
    expect(deriveValues(fields, { q: 10, b: 100, n: 120 })).toEqual({ invested: 1000, current: 1200 })
  })
})
