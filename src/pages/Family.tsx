import { useState } from 'react'
import { Card } from '../components/ui'
import { useAuth } from '../lib/auth'
import { newId, refresh, remove, upsert, useStore, wipeData } from '../lib/store'
import { FamilyPicker } from './Auth'
import { Member, Person, RELATIONS } from '../lib/types'
import type { FamilyChoice } from '../lib/auth'
import { db } from '../lib/firebase'
import { deleteDoc, doc, updateDoc } from 'firebase/firestore/lite'

export default function Family() {
  const { members, family } = useStore()
  const { me, switchFamily, moveMember, renameFamily, deleteFamily } = useAuth()
  const admin = me?.role === 'admin'
  const [wipeText, setWipeText] = useState('')
  const [name, setName] = useState(family?.name ?? '')
  const [choice, setChoice] = useState<FamilyChoice>({ mode: 'join', key: '' })
  const [msg, setMsg] = useState('')
  const [edit, setEdit] = useState<Person | null>(null)
  const isNew = !!edit && !members.some(m => m.uid === edit.id)
  const invite = `${location.origin}${location.pathname}#/signup?family=${me?.familyKey ?? ''}`

  const age = (dob?: string) => {
    if (!dob) return ''
    const d = new Date(dob); const n = new Date()
    let a = n.getFullYear() - d.getFullYear()
    if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--
    return Number.isNaN(a) ? '' : `${a} yrs`
  }
  const initials = (n: string) => n.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()
  const editMember = (m: Member) => setEdit({ ...(m.details ?? {}), id: m.uid, name: m.name })
  const savePerson = (e: React.FormEvent) => {
    e.preventDefault()
    if (!edit || !edit.name.trim()) return
    upsert('people', { ...edit, name: edit.name.trim() })
    setEdit(null); setMsg('Saved locally. Press Update to save to the cloud.')
  }

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg('')
    try { await fn(); setMsg(ok) } catch (e) { setMsg((e as Error).message) }
  }

  const setRole = (uid: string, role: 'admin' | 'member' | 'viewer') =>
    run(async () => { await updateDoc(doc(db, 'users', uid), { role }); await refresh(true) }, 'Role updated')
  const removeMember = (uid: string, n: string) => {
    if (!window.confirm(`Remove ${n}? They will lose access to this family's data.`)) return
    return run(async () => { await deleteDoc(doc(db, 'users', uid)); await refresh(true) }, 'Member removed')
  }
  const move = (uid: string, n: string) => {
    const key = window.prompt(`Move ${n} to which family key?`)
    if (key) run(async () => { await moveMember(uid, key); await refresh(true) }, `${n} moved`)
  }

  return (
    <>
      <Card title="Family">
        <div className="grid-form">
          <label>Family name
            <input value={name} disabled={!admin} onChange={e => setName(e.target.value)} />
          </label>
          <label>Family key (share to let others join)
            <input readOnly value={me?.familyKey ?? ''} onFocus={e => e.target.select()} />
          </label>
          <label>Your user key
            <input readOnly value={me?.userKey ?? ''} onFocus={e => e.target.select()} />
          </label>
        </div>
        <div className="row" style={{ marginTop: '.75rem' }}>
          <button className="ghost" onClick={() => navigator.clipboard?.writeText(me?.familyKey ?? '')}>Copy family key</button>
          {admin && <button disabled={!name.trim() || name === family?.name} onClick={() => run(async () => { await renameFamily(name.trim()); await refresh(true) }, 'Family renamed')}>Save name</button>}
          {admin && <button className="ghost" onClick={() => window.confirm('Delete this family and ALL its data? This cannot be undone.') && run(deleteFamily, 'Family deleted')}>Delete family</button>}
        </div>
        {msg && <p className="muted">{msg}</p>}
      </Card>
      {admin && <Card title="⚠ Erase data (admin)">
        <p className="muted">Start fresh when old data looks wrong. This permanently deletes the data for everyone in the family, on every device. It cannot be undone — export CSVs first.</p>
        <div className="row">
          <input placeholder='Type "ERASE" to confirm' value={wipeText} onChange={e => setWipeText(e.target.value)} style={{ width: 200 }} />
          <button className="ghost bad" disabled={wipeText !== 'ERASE'} onClick={() => run(async () => { if (!(await wipeData('transactions'))) throw new Error('Erase failed — see the error banner'); setWipeText('') }, 'All transactions erased; accounts kept')}>Erase all transactions</button>
          <button className="ghost bad" disabled={wipeText !== 'ERASE'} onClick={() => run(async () => { if (!(await wipeData('finance'))) throw new Error('Erase failed — see the error banner'); setWipeText('') }, 'Everything financial erased; members kept')}>Erase everything (accounts, banks, EMIs, FD/RD, investments)</button>
        </div>
      </Card>}

      <Card title="Add members">
        <div className="grid-form">
          <label>Invite someone with a login (they still need the admin signup password)
            <input readOnly value={invite} onFocus={e => e.target.select()} />
          </label>
        </div>
        <div className="row" style={{ marginTop: '.75rem' }}>
          <button className="ghost" onClick={() => { navigator.clipboard?.writeText(invite); setMsg('Invite link copied') }}>Copy invite link</button>
        </div>
        <div className="row" style={{ marginTop: '1rem' }}>
          <button onClick={() => setEdit({ id: newId(), name: '' })}>＋ Add member without login</button>
        </div>
        <p className="muted">Members without a login can own accounts, investments and EMIs but can't sign in.</p>
      </Card>

      {edit && (
        <Card title={isNew ? 'Add member' : `Edit details — ${edit.name}`} actions={<button className="ghost" onClick={() => setEdit(null)}>Cancel</button>}>
          <form className="grid-form" onSubmit={savePerson}>
            <label>Name<input value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} required /></label>
            <label>Relation
              <select value={edit.relation ?? ''} onChange={e => setEdit({ ...edit, relation: e.target.value })}>
                <option value="">Select…</option>{RELATIONS.map(r => <option key={r}>{r}</option>)}
              </select>
            </label>
            <label>Gender
              <select value={edit.gender ?? ''} onChange={e => setEdit({ ...edit, gender: (e.target.value || undefined) as Person['gender'] })}>
                <option value="">Select…</option><option>Male</option><option>Female</option><option>Other</option>
              </select>
            </label>
            <label>Date of birth<input type="date" value={edit.dob ?? ''} onChange={e => setEdit({ ...edit, dob: e.target.value })} /></label>
            <label>Phone<input value={edit.phone ?? ''} onChange={e => setEdit({ ...edit, phone: e.target.value })} /></label>
            <label>Notes<input value={edit.note ?? ''} onChange={e => setEdit({ ...edit, note: e.target.value })} /></label>
            <div className="row"><button>Save details</button></div>
          </form>
        </Card>
      )}

      <Card title={`Members (${members.length})`}>
        <div className="members">{members.map(m => (
          <div key={m.uid} className="member">
            <div className={`avatar ${m.details?.gender === 'Female' ? 'f' : m.details?.gender === 'Male' ? 'm' : ''}`}>{initials(m.name)}</div>
            <div className="who">
              <b>{m.name}{m.uid === me?.uid && <span className="muted"> (you)</span>}</b>
              <div className="chips" style={{ margin: '.25rem 0' }}>
                {m.details?.relation && <span className="chip">{m.details.relation}</span>}
                <span className="chip">{m.managed ? 'no login' : m.role}</span>
              </div>
              <dl>
                {m.details?.gender && <><dt>Gender</dt><dd>{m.details.gender}</dd></>}
                {m.details?.dob && <><dt>Born</dt><dd>{m.details.dob} · {age(m.details.dob)}</dd></>}
                {m.details?.phone && <><dt>Phone</dt><dd>{m.details.phone}</dd></>}
                {m.email && <><dt>Email</dt><dd>{m.email}</dd></>}
                <dt>User key</dt><dd className="muted">{m.userKey}</dd>
                {m.details?.note && <><dt>Notes</dt><dd>{m.details.note}</dd></>}
              </dl>
              <div className="row">
                <button className="link" onClick={() => editMember(m)}>Edit details</button>
                {m.managed && <button className="link" onClick={() => window.confirm(`Remove ${m.name}?`) && remove('people', m.uid)}>Remove</button>}
                {admin && !m.managed && m.uid !== me?.uid && (<>
                  <select value={m.role} onChange={e => setRole(m.uid, e.target.value as 'admin' | 'member' | 'viewer')}>
                    <option value="admin">admin</option><option value="member">member</option><option value="viewer">viewer (read only)</option>
                  </select>
                  <button className="link" onClick={() => move(m.uid, m.name)}>Move…</button>
                  <button className="link" onClick={() => removeMember(m.uid, m.name)}>Remove</button></>)}
              </div>
            </div>
          </div>))}</div>
        <p className="muted">Everyone in a family shares its accounts, transactions, investments and reports. Role and membership changes save immediately; personal details save with Update.</p>
      </Card>

      <Card title="Switch my family">
        <div className="grid-form">
          <FamilyPicker value={choice} onChange={setChoice} />
        </div>
        <div className="row" style={{ marginTop: '.75rem' }}>
          <button onClick={() => window.confirm('Leave this family and switch? Data stays with the old family.') && run(() => switchFamily(choice), 'Switched family')}>Switch</button>
        </div>
        <p className="muted">Your account and user key stay the same; only the family you belong to changes.</p>
      </Card>
    </>
  )
}
