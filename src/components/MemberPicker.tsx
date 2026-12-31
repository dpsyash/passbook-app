import { useEffect, useRef, useState } from 'react'

/** Dropdown multi-select for choosing which members to show; scales to long lists with search. value null = everyone. */
export default function MemberPicker({ people, value, onChange, noun = 'members', icon = '👥' }: { noun?: string; icon?: string; people: { uid: string; name: string }[]; value: string[] | null; onChange: (v: string[] | null) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [open])
  const sel = value ?? people.map(p => p.uid)
  const label = value === null || sel.length === people.length ? `All ${noun} (${people.length})` : sel.length === 0 ? `No ${noun}` : sel.length <= 2 ? people.filter(p => sel.includes(p.uid)).map(p => p.name).join(', ') : `${sel.length} of ${people.length} ${noun}`
  const list = people.filter(p => p.name.toLowerCase().includes(q.toLowerCase()))
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
      <button type="button" className="ghost" onClick={() => setOpen(!open)}>{icon} {label} ▾</button>
      {open && <div style={{ position: 'absolute', zIndex: 30, top: '110%', left: 0, minWidth: 240, maxWidth: '90vw', background: 'var(--surface2, var(--bg))', border: '1px solid var(--line)', borderRadius: 12, padding: 8, boxShadow: '0 12px 30px #0006' }}>
        <input autoFocus placeholder={`Search ${noun}…`} value={q} onChange={e => setQ(e.target.value)} style={{ width: '100%', marginBottom: 6 }} />
        <div className="row" style={{ gap: 6, marginBottom: 6 }}><button type="button" className="ghost" onClick={() => onChange(null)}>All</button><button type="button" className="ghost" onClick={() => onChange([])}>None</button></div>
        <div style={{ maxHeight: 240, overflow: 'auto' }}>
          {list.map(p => <label key={p.uid} className="inline" style={{ display: 'flex', gap: 8, padding: '6px 4px', alignItems: 'center' }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={sel.includes(p.uid)} onChange={e => onChange(e.target.checked ? [...sel, p.uid] : sel.filter(x => x !== p.uid))} />{p.name}</label>)}
          {!list.length && <p className="muted small">No match.</p>}
        </div>
      </div>}
    </div>
  )
}
