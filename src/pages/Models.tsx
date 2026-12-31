import { FormEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import AccountPicker from '../components/AccountPicker'
import DataTree from '../components/DataTree'
import { STANDARD_FIELDS, useFieldCatalog } from '../lib/fieldCatalog'
import FieldEditor from '../components/FieldEditor'
import { InvType, useInvTypes } from '../lib/invTypes'
import { Card, Stat } from '../components/ui'
import { useAuth } from '../lib/auth'
import { CatGroup, DEFAULT_CATS, useCategories } from '../lib/categories'
import { newId, remove, upsert, useStore } from '../lib/store'
import { FieldDef, Model, Rec } from '../lib/types'
import { accLabel, inr, nameOf } from '../lib/utils'

const GROUPS: [CatGroup, string][] = [['expense', 'Expense'], ['income', 'Income'], ['saving', 'Saving / investment']]
type Panel = 'records' | 'types' | 'cats' | 'inv' | 'fields' | 'tree'

const show = (f: FieldDef, v: Rec['values'][string] | undefined, accLbl: (id: string) => string) => {
  if (v === undefined || v === '') return '—'
  if (f.type === 'money') return inr(Number(v))
  if (f.type === 'checkbox') return v ? 'Yes' : 'No'
  if (f.type === 'account') return accLbl(String(v))
  return String(v)
}

/** Admin-style place to shape the data: own types with custom fields, the records (cards) of those types, and the category lists. */
export default function Models() {
  const { data, members, role } = useStore()
  const { me } = useAuth()
  const cats = useCategories()
  const inv = useInvTypes()
  const fc = useFieldCatalog()
  const [it, setIt] = useState<{ t: InvType; old: string; custom: boolean } | null>(null)
  const [panel, setPanel] = useState<Panel>('records')
  const [mid, setMid] = useState('')
  const [q, setQ] = useState('')
  const [model, setModel] = useState<Model | null>(null)
  const [rec, setRec] = useState<Rec | null>(null)
  const [catIn, setCatIn] = useState<Record<string, string>>({})
  const canEdit = role !== 'viewer'
  const accLbl = (id: string) => { const a = data.accounts.find(x => x.id === id); return a ? accLabel(a, data.banks) : '—' }
  const active = data.models.find(m => m.id === mid) ?? data.models[0]
  const records = data.records.filter(r => (!active || r.modelId === active.id) && (!q || JSON.stringify(r).toLowerCase().includes(q.toLowerCase())))
  const moneyTotal = (m: Model | undefined, list: Rec[]) => m ? m.fields.filter(f => f.type === 'money').map(f => ({ f, t: list.reduce((s, r) => s + (Number(r.values[f.id]) || 0), 0) })) : []

  const newModel = (): Model => ({ id: newId(), name: '', icon: '🧩', fields: [{ id: newId(), label: 'Name', type: 'text', required: true }] })
  const newRec = (m: Model): Rec => ({ id: newId(), modelId: m.id, userId: me?.uid ?? '', name: '', values: {}, createdAt: new Date().toISOString() })

  function saveModel(e: FormEvent) {
    e.preventDefault()
    if (!model) return
    const fields = model.fields.filter(f => f.label.trim()).map(f => ({ ...f, label: f.label.trim(), options: f.type === 'select' ? (f.options ?? []).map(o => o.trim()).filter(Boolean) : undefined }))
    if (!model.name.trim() || !fields.length) { alert('Give the type a name and at least one field.'); return }
    upsert('models', { ...model, name: model.name.trim(), fields, updatedAt: new Date().toISOString() })
    setMid(model.id); setModel(null); setPanel('records')
  }
  function deleteModel(m: Model) {
    const n = data.records.filter(r => r.modelId === m.id).length
    if (!window.confirm(n ? `Delete "${m.name}" and its ${n} record${n > 1 ? 's' : ''}? This cannot be undone after Update.` : `Delete "${m.name}"?`)) return
    data.records.filter(r => r.modelId === m.id).forEach(r => remove('records', r.id))
    remove('models', m.id)
    if (mid === m.id) setMid('')
  }
  function saveRec(e: FormEvent) {
    e.preventDefault()
    if (!rec || !active) return
    const miss = active.fields.find(f => f.required && (rec.values[f.id] === undefined || rec.values[f.id] === ''))
    if (miss) { alert(`${miss.label} is required.`); return }
    const first = active.fields.find(f => f.type === 'text')
    const name = String((first && rec.values[first.id]) || active.name)
    upsert('records', { ...rec, name })
    setRec(null)
  }
  return (
    <>
      <div className="stats">
        <Stat label="Custom types" value={String(data.models.length)} />
        <Stat label="Records" value={String(data.records.length)} />
        <Stat label="Custom categories" value={String(GROUPS.reduce((s, [g]) => s + cats.list(g).filter(c => cats.isCustom(g, c)).length, 0))} />
      </div>
      <div className="tabs">
        <button className={panel === 'records' ? 'on' : 'ghost'} onClick={() => setPanel('records')}>🗂 Records</button>
        <button className={panel === 'types' ? 'on' : 'ghost'} onClick={() => setPanel('types')}>🧩 Types & fields</button>
        <button className={panel === 'cats' ? 'on' : 'ghost'} onClick={() => setPanel('cats')}>🏷 Categories</button>
        <button className={panel === 'inv' ? 'on' : 'ghost'} onClick={() => setPanel('inv')}>📈 Investment types</button>
        <button className={panel === 'fields' ? 'on' : 'ghost'} onClick={() => setPanel('fields')}>🔖 Field catalog</button>
        <button className={panel === 'tree' ? 'on' : 'ghost'} onClick={() => setPanel('tree')}>🌳 Data map</button>
      </div>

      {panel === 'tree' && <Card title="Data map"><DataTree /></Card>}
      {panel === 'fields' && <Card title="Field catalog" actions={canEdit ? <button onClick={() => { const n = window.prompt('New field name'); if (n?.trim()) fc.add(n, window.confirm('Number? (OK = number, Cancel = text)') ? 'number' : 'text') }}>+ New field</button> : undefined}>
        <p className="muted"><button className="ghost" disabled={fc.seeded && inv.seeded} onClick={() => { fc.seed({ invTypes: inv.seedValue() }) }}>💾 Save schema to database</button> {fc.seeded && inv.seeded ? 'Field catalog and investment types are stored in the database.' : 'Writes the built-in field catalog and investment types to the database (synced on Update) so they can be edited and loaded dynamically.'}</p>
        <p className="muted">Standard keys offered in “Add field” on investments and deposits. Add your own once and it appears for everyone.</p>
        <div className="scroll"><table><thead><tr><th>Field</th><th>Group</th><th>Type</th><th>Key</th><th /></tr></thead>
          <tbody>{fc.all.map(f => <tr key={f.key}><td>{f.label}</td><td>{f.group}</td><td>{f.type}</td><td className="muted">{f.key}</td>
            <td>{canEdit && <button className="ghost" onClick={() => window.confirm(`Remove “${f.label}” from the catalog? Saved values stay on records.`) && fc.removeCustom(f.key)}>🗑</button>}</td></tr>)}</tbody></table></div>
        <p className="muted">{STANDARD_FIELDS.length} standard · {fc.custom.length} custom</p>
      </Card>}

      {panel === 'types' && <>
        <Card title="Your types" actions={canEdit ? <button onClick={() => setModel(newModel())}>+ New type</button> : undefined}>
          {!data.models.length && <p className="muted">No custom types yet. Create one (Gold, Land, Insurance, Vehicle, Subscription…) and choose the fields you want.</p>}
          <div className="cards">
            {data.models.map(m => (
              <div className="panel" key={m.id}>
                <b>{m.icon} {m.name}</b> <span className="muted">· {data.records.filter(r => r.modelId === m.id).length} records</span>
                <div className="muted" style={{ margin: '.3rem 0' }}>{m.fields.map(f => f.label).join(' · ')}</div>
                {canEdit && <div className="row"><button className="link" onClick={() => setModel(m)}>Edit fields</button><button className="link" onClick={() => deleteModel(m)}>Delete</button></div>}
              </div>))}
          </div>
        </Card>
        {model && <Card title={data.models.some(m => m.id === model.id) ? `Edit ${model.name || 'type'}` : 'New type'} actions={<button className="ghost" onClick={() => setModel(null)}>Cancel</button>}>
          <form className="grid-form" onSubmit={saveModel}>
            <label>Type name<input required placeholder="e.g. Gold, Land, Insurance" value={model.name} onChange={e => setModel({ ...model, name: e.target.value })} /></label>
            <label>Icon (emoji)<input maxLength={4} value={model.icon} onChange={e => setModel({ ...model, icon: e.target.value })} /></label>
            <div style={{ gridColumn: '1/-1' }}>
              <b>Fields</b>
              <FieldEditor fields={model.fields} onChange={fields => setModel({ ...model, fields })} />
              <p className="muted">The first Text field becomes the card title. Amount fields are totalled on the Records tab. Removing a field hides its values on existing records.</p>
            </div>
            <div className="row"><button>Save type</button></div>
          </form>
        </Card>}
      </>}

      {panel === 'records' && <>
        {!data.models.length
          ? <Card title="Records"><p className="muted">Create a type first in “Types & fields”.</p><button onClick={() => { setPanel('types'); setModel(newModel()) }}>+ New type</button></Card>
          : <>
            <div className="tabs">{data.models.map(m => <button key={m.id} className={active?.id === m.id ? 'on' : 'ghost'} onClick={() => { setMid(m.id); setRec(null) }}>{m.icon} {m.name}</button>)}</div>
            <Card title={`${active?.icon} ${active?.name} (${records.length})`} actions={
              <div className="row"><input placeholder="Search" value={q} onChange={e => setQ(e.target.value)} />{canEdit && active && <button onClick={() => setRec(newRec(active))}>+ Add</button>}</div>}>
              <div className="stats">{moneyTotal(active, records).map(({ f, t }) => <Stat key={f.id} label={`${f.label} total`} value={inr(t)} />)}</div>
              {!records.length && <p className="muted">No records yet.</p>}
              <div className="cards">
                {records.map(r => (
                  <div className="panel" key={r.id}>
                    <b>{r.name}</b> <span className="muted">· {nameOf.user(members, r.userId)}</span>
                    {active?.fields.map(f => <div key={f.id} className="row" style={{ justifyContent: 'space-between' }}><span className="muted">{f.label}</span><span>{show(f, r.values[f.id], accLbl)}</span></div>)}
                    {r.accountId && <div><Link className="link" to={`/accounts/${r.accountId}`}>Linked: {accLbl(r.accountId)} ↗</Link></div>}
                    {r.note && <div className="muted">{r.note}</div>}
                    {canEdit && <div className="row"><button className="link" onClick={() => setRec(r)}>Edit</button><button className="link" onClick={() => window.confirm('Delete this record?') && remove('records', r.id)}>Delete</button></div>}
                  </div>))}
              </div>
            </Card>
            {rec && active && <Card title={data.records.some(r => r.id === rec.id) ? `Edit ${active.name}` : `Add ${active.name}`} actions={<button className="ghost" onClick={() => setRec(null)}>Cancel</button>}>
              <form className="grid-form" onSubmit={saveRec}>
                <label>Person<select value={rec.userId} onChange={e => setRec({ ...rec, userId: e.target.value, accountId: undefined })}>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></label>
                {active.fields.map(f => {
                  const v = rec.values[f.id]
                  const put = (x: string | number | boolean) => setRec({ ...rec, values: { ...rec.values, [f.id]: x } })
                  const lab = <>{f.label}{f.required ? ' *' : ''}</>
                  if (f.type === 'checkbox') return <label key={f.id} className="inline"><input type="checkbox" checked={!!v} onChange={e => put(e.target.checked)} />{lab}</label>
                  if (f.type === 'select') return <label key={f.id}>{lab}<select value={String(v ?? '')} onChange={e => put(e.target.value)}><option value="">—</option>{(f.options ?? []).map(o => <option key={o}>{o}</option>)}</select></label>
                  if (f.type === 'account') return <AccountPicker key={f.id} owner={rec.userId} label={f.label} accounts={data.accounts} value={String(v ?? '')} allowNone="None" onChange={id => put(id)} />
                  const num = f.type === 'number' || f.type === 'money'
                  return <label key={f.id}>{lab}<input type={num ? 'number' : f.type === 'date' ? 'date' : 'text'} step={num ? 'any' : undefined} value={String(v ?? '')} onChange={e => put(num && e.target.value !== '' ? Number(e.target.value) : e.target.value)} /></label>
                })}
                <AccountPicker owner={rec.userId} label="Link to account / ledger (optional)" accounts={data.accounts} value={rec.accountId ?? ''} allowNone="None" onChange={id => setRec({ ...rec, accountId: id || undefined })} />
                <label>Note<input value={rec.note ?? ''} onChange={e => setRec({ ...rec, note: e.target.value })} /></label>
                <div className="row"><button>Save</button></div>
              </form>
            </Card>}
          </>}
      </>}

      {panel === 'inv' && <>
        <Card title="Investment types (MF, Stock, Bond…)" actions={canEdit ? <button onClick={() => setIt({ t: { name: '', fields: [{ id: newId(), label: 'Notes', type: 'text' }] }, old: '', custom: true })}>+ New type</button> : undefined}>
          <p className="muted">Choosing a type on the Investments page loads these fields. Mark fields as Quantity / Buy price / Current price and invested and current value are calculated for you.</p>
          <div className="cards">
            {inv.types.map(t => (
              <div className="panel" key={t.name}>
                <b>{t.name}</b> <span className="muted">{t.custom ? '· yours' : t.edited ? '· edited' : '· built-in'}</span>
                <div className="muted" style={{ margin: '.3rem 0' }}>{t.fields.length ? t.fields.map(f => f.label).join(' · ') : 'No extra fields'}</div>
                {canEdit && <div className="row"><button className="link" onClick={() => setIt({ t: { name: t.name, fields: t.fields }, old: t.name, custom: t.custom })}>Edit fields</button>
                  {t.edited && <button className="link" onClick={() => inv.reset(t.name)}>Reset to default</button>}
                  {t.custom && <button className="link" onClick={() => window.confirm(`Remove type "${t.name}"? Existing investments keep their data.`) && inv.removeCustom(t.name)}>Delete</button>}</div>}
              </div>))}
          </div>
        </Card>
        {it && <Card title={it.old ? `Edit ${it.old}` : 'New investment type'} actions={<button className="ghost" onClick={() => setIt(null)}>Cancel</button>}>
          <form className="grid-form" onSubmit={e => {
            e.preventDefault()
            const name = it.t.name.trim()
            const fields = it.t.fields.filter(f => f.label.trim()).map(f => ({ ...f, label: f.label.trim(), options: f.type === 'select' ? (f.options ?? []).map(o => o.trim()).filter(Boolean) : undefined }))
            if (!name) return
            if (!it.old && inv.types.some(x => x.name.toLowerCase() === name.toLowerCase())) { alert('A type with this name exists.'); return }
            inv.save({ name, fields }, it.custom, it.old || undefined); setIt(null)
          }}>
            <label>Type name<input required disabled={!it.custom} value={it.t.name} onChange={e => setIt({ ...it, t: { ...it.t, name: e.target.value } })} /></label>
            <div style={{ gridColumn: '1/-1' }}><b>Fields</b><FieldEditor roles fields={it.t.fields} onChange={fields => setIt({ ...it, t: { ...it.t, fields } })} /></div>
            <div className="row"><button>Save type</button></div>
          </form>
        </Card>}
      </>}

      {panel === 'cats' && GROUPS.map(([g, title]) => (
        <Card key={g} title={`${title} categories`}>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {cats.list(g).map(c => cats.isCustom(g, c)
              ? <span key={c} className="chip">{c} {canEdit && <button className="link" title="Remove" onClick={() => cats.remove(g, c)}>✕</button>}</span>
              : <span key={c} className="chip muted" title="Built-in">{c}</span>)}
          </div>
          {canEdit && <form className="row" style={{ marginTop: 8 }} onSubmit={e => { e.preventDefault(); const n = (catIn[g] ?? '').trim(); if (n) { cats.add(g, n); setCatIn({ ...catIn, [g]: '' }) } }}>
            <input placeholder={`New ${title.toLowerCase()} category`} value={catIn[g] ?? ''} onChange={e => setCatIn({ ...catIn, [g]: e.target.value })} /><button>Add</button>
          </form>}
          <p className="muted">Built-in: {DEFAULT_CATS[g].length}. Custom ones are yours and sync with the next Update.</p>
        </Card>))}
    </>
  )
}
