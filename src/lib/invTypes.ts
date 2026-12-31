import { newId, upsert, useStore } from './store'
import { FieldDef } from './types'

export interface InvType { name: string; fields: FieldDef[] }
const f = (id: string, label: string, type: FieldDef['type'], extra: Partial<FieldDef> = {}): FieldDef => ({ id, label, type, ...extra })

/** Built-in instrument types with the fields each one needs. Users can edit these or add their own (stored in the shared settings). */
export const PRESET_TYPES: InvType[] = [
  { name: 'Mutual fund', fields: [f('house', 'Fund house', 'text'), f('folio', 'Folio no.', 'text'), f('plan', 'Plan', 'select', { options: ['Direct', 'Regular'] }), f('option', 'Option', 'select', { options: ['Growth', 'IDCW'] }), f('units', 'Units', 'number', { role: 'qty' }), f('nav', 'Avg NAV ₹', 'money', { role: 'buy' }), f('navnow', 'Current NAV ₹', 'money', { role: 'now' })] },
  { name: 'SIP', fields: [f('house', 'Fund house', 'text'), f('folio', 'Folio no.', 'text'), f('sip', 'SIP amount ₹', 'money'), f('day', 'SIP date (day of month)', 'number'), f('units', 'Units', 'number', { role: 'qty' }), f('nav', 'Avg NAV ₹', 'money', { role: 'buy' }), f('navnow', 'Current NAV ₹', 'money', { role: 'now' })] },
  { name: 'Stock', fields: [f('symbol', 'Symbol', 'text'), f('exchange', 'Exchange', 'select', { options: ['NSE', 'BSE', 'US', 'Other'] }), f('qty', 'Quantity', 'number', { role: 'qty' }), f('avg', 'Avg buy price ₹', 'money', { role: 'buy' }), f('cmp', 'Current price ₹', 'money', { role: 'now' }), f('demat', 'Demat / broker', 'text')] },
  { name: 'Bond', fields: [f('issuer', 'Issuer', 'text'), f('isin', 'ISIN', 'text'), f('face', 'Face value ₹', 'money'), f('units', 'Units', 'number'), f('coupon', 'Coupon % p.a.', 'number'), f('freq', 'Payout frequency', 'select', { options: ['Monthly', 'Quarterly', 'Half-yearly', 'Yearly', 'At maturity'] }), f('maturity', 'Maturity date', 'date'), f('rating', 'Rating', 'text')] },
  { name: 'Gold', fields: [f('form', 'Form', 'select', { options: ['Physical', 'Sovereign Gold Bond', 'Gold ETF', 'Digital'] }), f('grams', 'Grams', 'number', { role: 'qty' }), f('buyg', 'Buy rate ₹/g', 'money', { role: 'buy' }), f('nowg', 'Current rate ₹/g', 'money', { role: 'now' }), f('purity', 'Purity (karat)', 'text'), f('maturity', 'Maturity date', 'date')] },
  { name: 'NPS', fields: [f('pran', 'PRAN', 'text'), f('tier', 'Tier', 'select', { options: ['Tier I', 'Tier II'] }), f('scheme', 'Scheme / fund manager', 'text'), f('contrib', 'Monthly contribution ₹', 'money')] },
  { name: 'EPF', fields: [f('uan', 'UAN', 'text'), f('member', 'EPF member ID', 'text'), f('employer', 'Employer', 'text'), f('contrib', 'Monthly contribution ₹ (you)', 'money'), f('rate', 'Interest rate % p.a.', 'number')] },
  { name: 'PPF', fields: [f('acc', 'PPF account no.', 'text'), f('maturity', 'Maturity date', 'date'), f('contrib', 'Yearly contribution ₹', 'money')] },
  { name: 'Real estate', fields: [f('kind', 'Property type', 'select', { options: ['Flat', 'House', 'Plot', 'Land', 'Commercial'] }), f('location', 'Location', 'text'), f('area', 'Area (sq ft)', 'number'), f('reg', 'Registration no.', 'text')] },
  { name: 'Crypto', fields: [f('coin', 'Coin', 'text'), f('qty', 'Quantity', 'number', { role: 'qty' }), f('avg', 'Avg buy price ₹', 'money', { role: 'buy' }), f('cmp', 'Current price ₹', 'money', { role: 'now' }), f('exchange', 'Exchange / wallet', 'text')] },
  { name: 'Other', fields: [] },
]

interface Saved { name: string; fields: FieldDef[]; custom?: boolean }

/** Presets (with the family's edits applied) plus the family's own types. */
export function useInvTypes() {
  const s = useStore()
  const fam = s.data.settings.find(x => x.id === 'family') ?? { id: 'family' }
  const saved = ((fam as { invTypes?: Saved[] }).invTypes ?? [])
  const types: (InvType & { custom: boolean; edited: boolean })[] = [
    ...PRESET_TYPES.map(p => { const o = saved.find(x => x.name === p.name && !x.custom); return { name: p.name, fields: o?.fields ?? p.fields, custom: false, edited: !!o } }),
    ...saved.filter(x => x.custom).map(x => ({ name: x.name, fields: x.fields, custom: true, edited: false })),
  ]
  const write = (next: Saved[]) => upsert('settings', { ...fam, invTypes: next, updatedAt: new Date().toISOString() })
  const save = (t: InvType, custom: boolean, oldName?: string) => write([...saved.filter(x => x.name !== (oldName ?? t.name) || !!x.custom !== custom), { name: t.name, fields: t.fields, custom }])
  const reset = (name: string) => write(saved.filter(x => x.custom || x.name !== name))
  const removeCustom = (name: string) => write(saved.filter(x => !(x.custom && x.name === name)))
  const addCustom = (name: string): string => {
    const n = name.trim()
    if (!n || types.some(t => t.name.toLowerCase() === n.toLowerCase())) return n
    write([...saved, { name: n, custom: true, fields: [{ id: newId(), label: 'Notes', type: 'text' }] }])
    return n
  }
  /** Store every preset in the database so the schema is fully DB-driven and editable. */
  const seedValue = () => ([...PRESET_TYPES.map(p => saved.find(x => x.name === p.name && !x.custom) ?? { name: p.name, fields: p.fields, custom: false }), ...saved.filter(x => x.custom)])
  const seeded = PRESET_TYPES.every(p => saved.some(x => x.name === p.name && !x.custom))
  return { seedValue, seeded, types, save, reset, removeCustom, addCustom }
}

/** Invested / current value derived from the Quantity, Buy price and Current price fields, when the type has them. */
export function deriveValues(fields: FieldDef[], d: Record<string, string | number | boolean> | undefined) {
  const get = (r: FieldDef['role']) => { const fl = fields.find(x => x.role === r); return fl ? Number(d?.[fl.id]) || 0 : 0 }
  const q = get('qty'), b = get('buy'), n = get('now')
  return { invested: q && b ? Math.round(q * b * 100) / 100 : undefined, current: q && n ? Math.round(q * n * 100) / 100 : undefined }
}
