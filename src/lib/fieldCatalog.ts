import { upsert, useStore } from './store'

export interface CatField { key: string; label: string; type: 'text' | 'number' | 'date'; group: string; custom?: boolean }

/** Standard keys: choose from these instead of typing free-form names, so values stay consistent and searchable. */
export const STANDARD_FIELDS: CatField[] = [
  { key: 'heldFor', label: 'In the name of / for whom', type: 'text', group: 'Ownership' },
  { key: 'nominee', label: 'Nominee', type: 'text', group: 'Ownership' },
  { key: 'jointHolder', label: 'Joint holder', type: 'text', group: 'Ownership' },
  { key: 'purpose', label: 'Event / purpose', type: 'text', group: 'Goal' },
  { key: 'goalDate', label: 'Goal date', type: 'date', group: 'Goal' },
  { key: 'folio', label: 'Folio / client ID', type: 'text', group: 'Reference' },
  { key: 'policyNo', label: 'Policy / certificate no.', type: 'text', group: 'Reference' },
  { key: 'refNo', label: 'Reference no.', type: 'text', group: 'Reference' },
  { key: 'broker', label: 'Broker / agent', type: 'text', group: 'Reference' },
  { key: 'contact', label: 'Contact person / phone', type: 'text', group: 'Reference' },
  { key: 'lockIn', label: 'Lock-in until', type: 'date', group: 'Terms' },
  { key: 'taxSection', label: 'Tax section (80C…)', type: 'text', group: 'Terms' },
  { key: 'sumAssured', label: 'Sum assured', type: 'number', group: 'Terms' },
  { key: 'exitLoad', label: 'Exit load / penalty %', type: 'number', group: 'Terms' },
]

/** The catalog lives in the database (settings item "family", key fieldCatalog); STANDARD_FIELDS is only the seed. */
export function useFieldCatalog() {
  const s = useStore()
  const fam = s.data.settings.find(x => x.id === 'family') ?? { id: 'family' }
  const f = fam as { fieldCatalog?: CatField[]; customFields?: CatField[] }
  const seeded = !!f.fieldCatalog
  const base: CatField[] = f.fieldCatalog ?? [...STANDARD_FIELDS, ...(f.customFields ?? [])]
  const all: CatField[] = base.map(x => ({ ...x, custom: !STANDARD_FIELDS.some(st => st.key === x.key) }))
  const write = (next: CatField[]) => upsert('settings', { ...fam, fieldCatalog: next, updatedAt: new Date().toISOString() })
  const add = (label: string, type: CatField['type'], group = 'Custom'): string => {
    const l = label.trim(); if (!l) return ''
    const ex = all.find(x => x.label.toLowerCase() === l.toLowerCase()); if (ex) return ex.key
    const key = 'x_' + l.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
    write([...base, { key, label: l, type, group }]); return key
  }
  const removeCustom = (key: string) => write(base.filter(x => x.key !== key))
  const update = (key: string, patch: Partial<CatField>) => write(base.map(x => x.key === key ? { ...x, ...patch } : x))
  const seed = (extra: Record<string, unknown> = {}) => upsert('settings', { ...fam, ...extra, fieldCatalog: base, updatedAt: new Date().toISOString() })
  return { all, custom: all.filter(x => x.custom), add, removeCustom, update, seed, seeded, get: (k: string) => all.find(x => x.key === k) }
}
