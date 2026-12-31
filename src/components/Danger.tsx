import { ReactNode, useState } from 'react'
import { Card } from './ui'

export function DangerZone({ children, title = '⚠ Danger zone', always }: { children: ReactNode; title?: string; always?: boolean }) {
  const [open, setOpen] = useState(false)
  if (always) return <div style={{ display: 'grid', gap: '1rem' }}>{children}</div>
  return (
    <Card title={title} actions={<button className="ghost" onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Show'}</button>}>
      {open ? <div style={{ display: 'grid', gap: '1rem' }}>{children}</div>
        : <p className="muted">Delete, remove, move and switch actions are hidden here to avoid accidents.</p>}
    </Card>
  )
}

// Two-step: click to reveal, then type the word to enable the final button.
export function DangerAction({ label, desc, word = 'CONFIRM', onConfirm, prompt, strict }: {
  label: string; desc?: string; word?: string; onConfirm: (input: string) => void; prompt?: string; strict?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [txt, setTxt] = useState('')
  const [extra, setExtra] = useState('')
  const [agree, setAgree] = useState('')
  const close = () => { setOpen(false); setTxt(''); setExtra(''); setAgree('') }
  return (
    <div style={{ borderTop: '1px solid var(--border, #ddd)', paddingTop: '.75rem' }}>
      {desc && <p className="muted" style={{ marginTop: 0 }}>{desc}</p>}
      {!open ? <button className="ghost bad" onClick={() => setOpen(true)}>{label}…</button> : (
        <div className="row">
          {prompt && <input placeholder={prompt} value={extra} onChange={e => setExtra(e.target.value)} />}
          {strict && <input placeholder='1. Type "I AGREE"' value={agree} onChange={e => setAgree(e.target.value)} style={{ width: 200 }} />}
          <input placeholder={`${strict ? '2. ' : ''}Type "${word}" to confirm`} value={txt} onChange={e => setTxt(e.target.value)} style={{ width: 200 }} disabled={strict && agree !== 'I AGREE'} />
          <button className="ghost bad" disabled={txt !== word || (!!strict && agree !== 'I AGREE') || (!!prompt && !extra.trim())} onClick={() => { onConfirm(extra.trim()); close() }}>{label}</button>
          <button className="ghost" onClick={close}>Cancel</button>
        </div>)}
    </div>
  )
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="cf">
      <div className="muted klabel">{label}</div>
      <div className="cf-box">
        <span className="cf-val" title={value}>{value || '—'}</span>
        <button type="button" className="cf-btn" title="Copy" aria-label={`Copy ${label}`} onClick={() => { navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1200) }}>{done ? '✓ Copied' : '⧉ Copy'}</button>
      </div>
    </div>
  )
}
