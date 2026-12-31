import { newId } from '../lib/store'
import { FieldDef } from '../lib/types'

export const FIELD_TYPES: { v: FieldDef['type']; label: string }[] = [
  { v: 'text', label: 'Text' }, { v: 'number', label: 'Number' }, { v: 'money', label: 'Amount ₹' }, { v: 'date', label: 'Date' },
  { v: 'select', label: 'Choice list' }, { v: 'checkbox', label: 'Yes / No' }, { v: 'account', label: 'Account link' },
]

/** Edit a list of fields: name, type, choices, required, order. `roles` adds the quantity / price roles used for auto-calculating values. */
export default function FieldEditor({ fields, onChange, roles }: { fields: FieldDef[]; onChange: (f: FieldDef[]) => void; roles?: boolean }) {
  const set = (id: string, patch: Partial<FieldDef>) => onChange(fields.map(f => f.id === id ? { ...f, ...patch } : f))
  const move = (i: number, d: number) => {
    const fs = [...fields]; const j = i + d
    if (j < 0 || j >= fs.length) return
    ;[fs[i], fs[j]] = [fs[j], fs[i]]
    onChange(fs)
  }
  return (
    <div>
      {fields.map((f, i) => (
        <div key={f.id} className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          <input placeholder="Field name" style={{ width: 170 }} value={f.label} onChange={e => set(f.id, { label: e.target.value })} />
          <select value={f.type} onChange={e => set(f.id, { type: e.target.value as FieldDef['type'] })}>{FIELD_TYPES.map(t => <option key={t.v} value={t.v}>{t.label}</option>)}</select>
          {f.type === 'select' && <input placeholder="Options, comma separated" style={{ width: 220 }} value={(f.options ?? []).join(', ')} onChange={e => set(f.id, { options: e.target.value.split(',') })} />}
          {roles && <select value={f.role ?? ''} onChange={e => set(f.id, { role: (e.target.value || undefined) as FieldDef['role'] })}>
            <option value="">Plain field</option><option value="qty">Quantity / units</option><option value="buy">Buy price</option><option value="now">Current price</option></select>}
          <label className="inline"><input type="checkbox" checked={!!f.required} onChange={e => set(f.id, { required: e.target.checked })} />Required</label>
          <button type="button" className="link" onClick={() => move(i, -1)}>↑</button>
          <button type="button" className="link" onClick={() => move(i, 1)}>↓</button>
          <button type="button" className="link" onClick={() => onChange(fields.filter(z => z.id !== f.id))}>Remove</button>
        </div>))}
      <button type="button" className="ghost" style={{ marginTop: 8 }} onClick={() => onChange([...fields, { id: newId(), label: '', type: 'text' }])}>+ Add field</button>
    </div>
  )
}
