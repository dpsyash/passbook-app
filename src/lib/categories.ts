import { upsert, useStore } from './store'

export type CatGroup = 'expense' | 'income' | 'saving'

export const DEFAULT_CATS: Record<CatGroup, string[]> = {
  expense: ['Groceries', 'Rent', 'Utilities', 'Insurance', 'Subscription', 'School fees', 'Fuel', 'Transport', 'Food & dining', 'Health', 'Shopping', 'Pocket money', 'Donation', 'Other'],
  income: ['Salary', 'Daily wages', 'Bonus', 'Business', 'Rent received', 'Interest', 'Dividend', 'Refund', 'Gift', 'Other'],
  saving: ['SIP', 'Fixed / recurring deposit', 'Gold', 'Stocks', 'Emergency fund', 'Other'],
}

/** Built-in categories plus the user's own (stored in the settings blob as `categories`, synced by the Update button). */
export function useCategories() {
  const s = useStore()
  const mine = s.data.settings.find(x => x.id === s.uid)
  const custom = (mine?.categories ?? {}) as Partial<Record<CatGroup, string[]>>
  const list = (g: CatGroup) => [...new Set([...DEFAULT_CATS[g], ...(custom[g] ?? [])])]
  const add = (g: CatGroup, name: string) => {
    const n = name.trim()
    if (!n || list(g).some(c => c.toLowerCase() === n.toLowerCase()) || !s.uid || s.role === 'viewer') return n
    upsert('settings', { ...(mine ?? { id: s.uid }), categories: { ...custom, [g]: [...(custom[g] ?? []), n] }, updatedAt: new Date().toISOString() })
    return n
  }
  const remove = (g: CatGroup, name: string) => {
    if (!s.uid || s.role === 'viewer') return
    upsert('settings', { ...(mine ?? { id: s.uid }), categories: { ...custom, [g]: (custom[g] ?? []).filter(c => c !== name) }, updatedAt: new Date().toISOString() })
  }
  const isCustom = (g: CatGroup, name: string) => (custom[g] ?? []).includes(name) && !DEFAULT_CATS[g].includes(name)
  return { list, add, remove, isCustom }
}
