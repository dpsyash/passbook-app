import { useState } from 'react'
import { Card } from '../components/ui'
import { ackIncoming, Change, Coll, Conflict, diffData, resolveConflict, revertChange, setItem, useStore, getState } from '../lib/store'
import { inr } from '../lib/utils'

type Any = Record<string, unknown>
const label = (c: string, x: Any | null | undefined): string => {
  if (!x) return '(deleted)'
  const amt = typeof x.amount === 'number' ? ` ${inr(x.amount)}` : ''
  switch (c) {
    case 'txns': return `${x.date} · ${x.direction === 'in' ? 'IN' : 'OUT'}${amt} · ${x.category || x.type}${x.note ? ` · ${x.note}` : ''}`
    case 'emis': return `${x.title} · ${inr(Number(x.monthly))}/period · paid ${x.paid}/${x.tenure}`
    case 'recurring': return `${x.title} · ${(x.revisions as { amount: number }[]).slice(-1)[0]?.amount ?? ''} · ${x.freq}`
    case 'deposits': return `${x.kind} ${x.name} · ${inr(Number(x.principal || x.monthly))}`
    case 'investments': return `${x.name} · ${inr(Number(x.invested ?? x.amount ?? 0))}`
    default: return String(x.name ?? x.title ?? x.id)
  }
}
const fields = (a: Any, b: Any) => Object.keys({ ...a, ...b }).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
const tone = { added: 'good', changed: 'warn', removed: 'bad' } as const

const show = (v: unknown) => (v === undefined ? '–' : typeof v === 'object' ? JSON.stringify(v) : String(v))

/** Field-by-field view: old value in red, new value in green. onRevert puts one field back to its old value. */
function FieldDiff({ c, onRevert }: { c: Change; onRevert?: (k: string) => void }) {
  const item = c.item as Any, before = (c.before ?? {}) as Any
  if (c.kind !== 'changed') {
    const cls = c.kind === 'added' ? 'gd-add' : 'gd-del', sign = c.kind === 'added' ? '+' : '−'
    return <div className="gdiff">{Object.entries(item).filter(([k, v]) => k !== 'id' && v !== '' && v != null).map(([k, v]) => (
      <div key={k} className={`gd-line ${cls}`}><span className="gd-sign">{sign}</span><span className="gd-key">{k}</span><span className="gd-val">{show(v)}</span></div>))}</div>
  }
  return (
    <div className="gdiff">
      {fields(before, item).map(k => (
        <div key={k} className="gd-group">
          <div className="gd-head"><span className="gd-key">{k}</span>{onRevert && <button className="link" onClick={() => onRevert(k)}>Revert</button>}</div>
          <div className="gd-line gd-del"><span className="gd-sign">−</span><span className="gd-val">{show(before[k])}</span></div>
          <div className="gd-line gd-add"><span className="gd-sign">+</span><span className="gd-val">{show(item[k])}</span></div>
        </div>))}
    </div>
  )
}
const revertField = (c: Change, k: string) => {
  const next = { ...(c.item as Any) }, b = (c.before ?? {}) as Any
  if (k in b) next[k] = b[k]; else delete next[k]
  setItem(c.coll, c.id, next)
}

function Row({ c, action, onRevert }: { c: Change; action?: React.ReactNode; onRevert?: (k: string) => void }) {
  const diff = c.kind === 'changed' ? fields(c.before as Any, c.item as Any) : []
  return (
    <tr>
      <td><span className={`chip ${tone[c.kind]}`}>{c.kind}</span></td><td>{c.coll}</td>
      <td>{label(c.coll, c.item as Any)}{diff.length > 0 || c.kind !== 'changed' ? <FieldDiff c={c} onRevert={onRevert} /> : null}</td>
      <td>{action}</td>
    </tr>
  )
}

function Editor({ coll, id, initial, onClose, title }: { coll: Coll; id: string; initial: unknown; onClose: () => void; title: string }) {
  const [text, setText] = useState(JSON.stringify(initial, null, 2))
  const [err, setErr] = useState('')
  function save() {
    try {
      const v = JSON.parse(text)
      if (!v || typeof v !== 'object' || v.id !== id) throw new Error('Keep the "id" field unchanged.')
      setItem(coll, id, v); onClose()
    } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="panel" style={{ margin: '.5rem 0' }}>
      <b>{title}</b>
      <textarea style={{ width: '100%', minHeight: 220, fontFamily: 'monospace' }} value={text} onChange={e => setText(e.target.value)} />
      {err && <p className="bad">{err}</p>}
      <div className="row"><button onClick={save}>Save edit</button><button className="ghost" onClick={onClose}>Cancel</button></div>
    </div>
  )
}

/** Field-by-field merge: pick mine or theirs for every field that differs. */
function Merge({ c, onClose }: { c: Conflict; onClose: () => void }) {
  const mine = (c.mine ?? {}) as Any, theirs = (c.theirs ?? {}) as Any
  const keys = fields(mine, theirs)
  const [pick, setPick] = useState<Record<string, 'mine' | 'theirs'>>(Object.fromEntries(keys.map(k => [k, 'mine'])))
  function apply() {
    const out: Any = { ...theirs }
    keys.forEach(k => { const src = pick[k] === 'mine' ? mine : theirs; if (k in src) out[k] = src[k]; else delete out[k] })
    setItem(c.coll, c.id, out); onClose()
  }
  return (
    <div className="panel" style={{ margin: '.5rem 0' }}>
      <table><thead><tr><th>Field</th><th>Mine</th><th>Theirs</th></tr></thead><tbody>
        {keys.map(k => (
          <tr key={k}><td>{k}</td>
            {(['mine', 'theirs'] as const).map(w => (
              <td key={w} className={w === 'mine' ? 'df-new' : 'df-theirs'}><label className="inline"><input type="radio" checked={pick[k] === w} onChange={() => setPick({ ...pick, [k]: w })} />{JSON.stringify((w === 'mine' ? mine : theirs)[k]) ?? '–'}</label></td>))}
          </tr>))}
      </tbody></table>
      <div className="row"><button onClick={apply}>Apply merge</button><button className="ghost" onClick={onClose}>Cancel</button></div>
    </div>
  )
}

export default function Changes() {
  const [open, setOpen] = useState<string>('')
  const s = useStore()
  const st = getState()
  const pending = diffData(st.base, st.data).filter(c => c.coll !== 'activity')
  const incoming = (s.incoming?.changes ?? []).filter(c => c.coll !== 'activity')
  return (
    <>
      <Card title={`Conflicts (${s.conflicts.length})`}>
        {s.conflicts.length === 0 ? <p className="muted">No conflicts. If someone changes the same item you changed, both versions show up here after a Refresh.</p> : (
          <table><thead><tr><th>Item</th><th>Mine</th><th>Theirs</th><th></th></tr></thead><tbody>
            {s.conflicts.map(c => (
              <tr key={c.coll + c.id}>
                <td>{c.coll}</td><td>{label(c.coll, c.mine as Any)}</td><td>{label(c.coll, c.theirs as Any)}</td>
                <td className="row">
                  <button onClick={() => resolveConflict(c, 'mine')}>Accept mine</button>
                  <button className="ghost" onClick={() => resolveConflict(c, 'theirs')}>Accept theirs</button>
                  {!!c.mine && !!c.theirs && <button className="ghost" onClick={() => setOpen('m' + c.coll + c.id)}>Merge fields</button>}
                  <button className="ghost" onClick={() => setOpen('e' + c.coll + c.id)}>Edit</button>
                </td>
              </tr>))}
          </tbody></table>)}
        {s.conflicts.map(c => open === 'm' + c.coll + c.id ? <Merge key={'m' + c.id} c={c} onClose={() => setOpen('')} />
          : open === 'e' + c.coll + c.id ? <Editor key={'e' + c.id} coll={c.coll} id={c.id} initial={c.mine ?? c.theirs} title="Edit the final version" onClose={() => setOpen('')} /> : null)}
        <p className="muted">Until you choose, your version is kept. Press Update afterwards to save it.</p>
      </Card>
      <Card title={`Waiting to be saved (${pending.length})`}>
        {pending.length === 0 ? (Object.keys(st.dirty).length > 0
          ? <p className="muted">Marked as unsaved: <b>{Object.keys(st.dirty).join(', ')}</b>. These edits were made before change tracking existed (or were undone), so they can't be itemised. Press <b>Update</b> to save them, or <b>Refresh</b> then Update to re-sync.</p>
          : <p className="muted">Everything on this device is saved.</p>) : (
          <table><thead><tr><th></th><th>Where</th><th>Item</th><th></th></tr></thead><tbody>
            {pending.map(c => <Row key={c.coll + c.id} c={c} onRevert={k => revertField(c, k)} action={<span className="row">{c.kind !== 'removed' && <button className="link" onClick={() => setOpen('p' + c.coll + c.id)}>Edit</button>}<button className="link" onClick={() => window.confirm('Reject (undo) this change?') && revertChange(c)}>Reject</button></span>} />)}
          </tbody></table>)}
        {pending.map(c => open === 'p' + c.coll + c.id ? <Editor key={'p' + c.id} coll={c.coll} id={c.id} initial={c.item} title="Edit this change" onClose={() => setOpen('')} /> : null)}
      </Card>
      <Card title={`Brought in by the last Refresh${s.incoming ? ` — ${new Date(s.incoming.at).toLocaleString()}` : ''} (${incoming.length})`}>
        {incoming.length === 0 ? <p className="muted">Nothing new from other people since the last refresh.</p> : (
          <table><thead><tr><th></th><th>Where</th><th>Item</th><th></th></tr></thead><tbody>
            {incoming.slice(0, 200).map(c => <Row key={c.coll + c.id + c.kind} c={c} onRevert={k => { revertField(c, k) }} action={
              <span className="row">
                <button className="link" onClick={() => ackIncoming(c.coll, c.id)}>Accept</button>
                {c.kind !== 'removed' && <button className="link" onClick={() => setOpen('i' + c.coll + c.id)}>Edit</button>}
                <button className="link" onClick={() => { if (!window.confirm('Reject: put back the previous version (this becomes a change to save)?')) return; setItem(c.coll, c.id, c.kind === 'added' ? null : c.kind === 'changed' ? c.before : c.item); ackIncoming(c.coll, c.id) }}>Reject</button>
              </span>} />)}
          </tbody></table>)}
        {incoming.map(c => open === 'i' + c.coll + c.id ? <Editor key={'i' + c.id} coll={c.coll} id={c.id} initial={c.item} title="Edit this incoming item" onClose={() => { setOpen(''); ackIncoming(c.coll, c.id) }} /> : null)}
        <p className="muted">Shows what other family members added, changed or removed.</p>
      </Card>
    </>
  )
}
