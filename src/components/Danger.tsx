import { ReactNode, useState } from 'react'
import { Card } from './ui'

export function DangerZone({ children, title = '⚠ Danger zone' }: { children: ReactNode; title?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Card title={title} actions={<button className="ghost" onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Show'}</button>}>
      {open ? <div style={{ display: 'grid', gap: '1rem' }}>{children}</div>
        : <p className="muted">Delete, remove, move and switch actions are hidden here to avoid accidents.</p>}
    </Card>
  )
}

// Two-step: click to reveal, then type the word to enable the final button.
export function DangerAction({ label, desc, word = 'CONFIRM', onConfirm, prompt }: {
  label: string; desc?: string; word?: string; onConfirm: (input: string) => void; prompt?: string
}) {
  const [open, setOpen] = useState(false)
  const [txt, setTxt] = useState('')
  const [extra, setExtra] = useState('')
  const close = () => { setOpen(false); setTxt(''); setExtra('') }
  return (
    <div style={{ borderTop: '1px solid var(--border, #ddd)', paddingTop: '.75rem' }}>
      {desc && <p className="muted" style={{ marginTop: 0 }}>{desc}</p>}
      {!open ? <button className="ghost bad" onClick={() => setOpen(true)}>{label}…</button> : (
        <div className="row">
          {prompt && <input placeholder={prompt} value={extra} onChange={e => setExtra(e.target.value)} />}
          <input placeholder={`Type "${word}" to confirm`} value={txt} onChange={e => setTxt(e.target.value)} style={{ width: 200 }} />
          <button className="ghost bad" disabled={txt !== word || (!!prompt && !extra.trim())} onClick={() => { onConfirm(extra.trim()); close() }}>{label}</button>
          <button className="ghost" onClick={close}>Cancel</button>
        </div>)}
    </div>
  )
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  return (
    <div>
      <div className="muted" style={{ fontSize: '.85rem' }}>{label}</div>
      <div className="row" style={{ alignItems: 'center', gap: '.5rem' }}>
        <code style={{ wordBreak: 'break-all' }}>{value || '—'}</code>
        <button type="button" className="ghost" title="Copy" aria-label={`Copy ${label}`} onClick={() => { navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1200) }}>{done ? '✓' : '📋'}</button>
      </div>
    </div>
  )
}
