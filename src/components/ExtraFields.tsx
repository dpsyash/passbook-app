import { useState } from 'react'
import { useFieldCatalog } from '../lib/fieldCatalog'

/** Pick-a-field-then-enter-a-value editor. Only the fields the user adds are shown, so forms stay short. */
export default function ExtraFields({ value, onChange }: { value?: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  const cat = useFieldCatalog()
  const [pick, setPick] = useState('')
  const v = value ?? {}
  const used = Object.keys(v)
  const avail = cat.all.filter(f => !used.includes(f.key))
  const groups = [...new Set(avail.map(f => f.group))]
  const choose = (k: string) => {
    if (k === '__new') {
      const n = window.prompt('New field name (e.g. Branch code, Vehicle reg no.)'); if (!n?.trim()) return
      const t = window.confirm('Is it a number? (OK = number, Cancel = text)') ? 'number' : 'text'
      const key = cat.add(n, t); if (key) onChange({ ...v, [key]: '' }); return
    }
    if (k) onChange({ ...v, [k]: '' })
    setPick('')
  }
  return (
    <div style={{ gridColumn: '1 / -1' }}>
      <div className="grid-form" style={{ margin: 0 }}>
        {used.map(k => { const f = cat.get(k); return (
          <label key={k}>{f?.label ?? k}
            <span style={{ display: 'flex', gap: '.3rem' }}>
              <input type={f?.type ?? 'text'} value={v[k]} onChange={e => onChange({ ...v, [k]: e.target.value })} />
              <button type="button" className="ghost" title="Remove field" onClick={() => { const n = { ...v }; delete n[k]; onChange(n) }}>✕</button>
            </span>
          </label>) })}
      </div>
      <label>＋ Add field
        <select value={pick} onChange={e => choose(e.target.value)}>
          <option value="">Choose a field…</option>
          {groups.map(g => <optgroup key={g} label={g}>{avail.filter(f => f.group === g).map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup>)}
          <option value="__new">➕ New field…</option>
        </select>
      </label>
    </div>
  )
}
