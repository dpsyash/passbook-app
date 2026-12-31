import { describe, expect, it } from 'vitest'
import { itemsOnly, perm } from './access'
import type { Account } from './types'

const acc = (p: Partial<Account>): Account => ({ id: 'a', userId: 'owner', bankId: 'b', name: 'Savings', type: 'savings', last4: '', opening: 0, ...p })

describe('linked-items-only access', () => {
  it('lets others see the account but marks it items-only', () => {
    const a = acc({ access: 'items' })
    expect(perm(a, 'other', 'member')).toBe('view')
    expect(itemsOnly(a, 'other', 'member')).toBe(true)
  })
  it('never limits the owner or an admin', () => {
    const a = acc({ access: 'items' })
    expect(itemsOnly(a, 'owner', 'member')).toBe(false)
    expect(itemsOnly(a, 'x', 'admin')).toBe(false)
  })
  it('per-person setting overrides the default', () => {
    const a = acc({ access: 'items', shared: { pal: 'view' } })
    expect(itemsOnly(a, 'pal', 'member')).toBe(false)
  })
})
