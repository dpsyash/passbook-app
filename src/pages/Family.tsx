import { SessionsCard } from '../components/SessionsCard'
import { useEffect, useRef, useState } from 'react'
import { CopyField, DangerAction, DangerZone } from '../components/Danger'
import { useNavigate } from 'react-router-dom'
import { buildBackup, downloadBackup, parseBackup, restoreBackup, summarize } from '../lib/backup'
import { Card, DateInput, SyncPanel } from '../components/ui'
import { PinSettings } from '../components/PinLock'
import { isCodeLogin, syncDirectory } from '../lib/memberLogin'
import { makeReset } from '../lib/pin'
import { useAuth } from '../lib/auth'
import { DEFAULT_ASSUMPTIONS, saveAssumptions, useAssumptions } from '../lib/assumptions'
import { getState, newId, refresh, remove, upsert, useStore, wipeData } from '../lib/store'
import { FamilyPicker } from './Auth'
import { Member, Person, RELATIONS } from '../lib/types'
import type { FamilyChoice } from '../lib/auth'
import { db } from '../lib/firebase'
import { deleteDoc, doc, updateDoc } from 'firebase/firestore/lite'

type FTab = 'family' | 'add' | 'history' | 'sessions' | 'storage' | 'advanced'
const META: Record<FTab, [string, string]> = { family: ['🏠', 'Family details'], history: ['🕘', 'Logins & history'], sessions: ['📱', 'Active sessions'], add: ['➕', 'Add members'], storage: ['💾', 'Storage & settings'], advanced: ['🧰', 'Advanced options'] }

export default function Family() {
  const asm = useAssumptions()
  const nav = useNavigate()
  const { members, family, data } = useStore()
  const accounts = data.accounts
  const { me, switchFamily, moveMember, renameFamily, deleteFamily } = useAuth()
  const admin = me?.role === 'admin'
  const [tab, setTab] = useState<FTab | null>(null)
  const [showFam, setShowFam] = useState(false)
  const [sessWho, setSessWho] = useState('')
  // Keep the public "login by family name" list in step with the members (admin included).
  useEffect(() => {
    if (!admin || !family?.name || !me?.familyKey) return
    const sig = JSON.stringify(members.filter(x => !x.managed).map(x => [x.name, x.email.endsWith('@members.passbook.invalid') ? x.email : '']))
    const k = `passbook:dirsig:${me.familyKey}:${family.name}`
    if (localStorage.getItem(k) === sig) return
    syncDirectory(me.familyKey, family.name, members).then(() => localStorage.setItem(k, sig)).catch(() => undefined)
  }, [admin, family?.name, members, me?.familyKey])
  const [name, setName] = useState(family?.name ?? '')
  const [choice, setChoice] = useState<FamilyChoice>({ mode: 'join', key: '' })
  const [msg, setMsg] = useState('')
  const [edit, setEdit] = useState<Person | null>(null)
  const [bk, setBk] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const doBackup = async () => { try { const b = await buildBackup(); downloadBackup(b); setBk(`Backup downloaded — ${summarize(b)}`) } catch (e) { setBk((e as Error).message) } }
  const doRestore = async (f?: File) => {
    if (!f) return
    try {
      const b = parseBackup(await f.text())
      if (b.familyKey !== getState().familyKey && !window.confirm('This backup is from a DIFFERENT family. Restore it into this family anyway?')) return
      if (!window.confirm(`Restore ${summarize(b)} from ${b.exportedAt.slice(0, 10)}?\n\nThis REPLACES the documents in the backup. A safety backup of the current data is downloaded first.`)) return
      downloadBackup(await buildBackup(), 'passbook-before-restore')
      await restoreBackup(b)
      setBk('Restore complete — data reloaded.')
    } catch (e) { setBk((e as Error).message) }
  }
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

  const membersCard = (
    <Card title={`Members (${members.length})`}>
        <div className="members">{members.map(m => (
          <div key={m.uid} className="member" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => nav('/family/' + m.uid)} onKeyDown={e => e.key === 'Enter' && nav('/family/' + m.uid)}>
            <div className={`avatar ${m.details?.gender === 'Female' ? 'f' : m.details?.gender === 'Male' ? 'm' : ''}`}>{initials(m.name)}</div>
            <div className="who">
              <div className="row between"><b style={{ fontSize: '1.1rem' }}>{m.name}{m.uid === me?.uid && <span className="muted"> (you)</span>}</b>
                <span className={`badge role-${m.managed ? 'none' : m.role}`}>{m.managed ? 'no login' : m.role}</span></div>
              <div className="muted">{[m.details?.relation, m.details?.dob ? age(m.details.dob) : ''].filter(Boolean).join(' · ') || '—'}</div>
              <div className="muted" style={{ fontSize: '.85rem', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(isCodeLogin(m) ? 'Family-name login' : m.email) || m.details?.phone || ''}</div>
              <div className="mstats"><span>🏦 {accounts.filter(x => x.userId === m.uid).length} accounts</span><span className="link">Open profile →</span></div>
            </div>
          </div>))}</div>
        <p className="muted" style={{ fontSize: '.8rem' }}>Diagnostics: family key <code>{me?.familyKey}</code> · {members.filter(m => !m.managed).length} logins · {members.filter(m => m.managed).length} no-login · last refresh {getState().lastSync ? new Date(getState().lastSync!).toLocaleTimeString() : 'never'} · {Object.keys(getState().dirty).length} unsynced local change(s)</p>
        <p className="muted">Everyone in a family shares its accounts, transactions, investments and reports. Role and membership changes save immediately; personal details save with Update.</p>
      </Card>
  )

  return (
    <>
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
            <label>Date of birth<DateInput  value={edit.dob ?? ''} onChange={e => setEdit({ ...edit, dob: e.target.value })} /></label>
            <label>Phone<input value={edit.phone ?? ''} onChange={e => setEdit({ ...edit, phone: e.target.value })} /></label>
            <label>Notes<input value={edit.note ?? ''} onChange={e => setEdit({ ...edit, note: e.target.value })} /></label>
            <div className="row"><button>Save details</button></div>
          </form>
        </Card>
      )}

      {tab !== null && <div className="set-head"><button className="set-backbtn" aria-label="Back to family settings" onClick={() => setTab(null)}>←</button><span className="set-ico">{META[tab][0]}</span><b>{META[tab][1]}</b></div>}
      {tab === null && <>
        {membersCard}
        <div className="set-list">
          {([['family', '🏠', 'Family details', 'Name, family key, your user key', true], ['add', '➕', 'Add members', 'Invite link, members without a login', true], ['history', '🕘', 'Logins & history', 'Who signed in, what was updated', true], ['sessions', '📱', 'Active sessions', 'Every signed-in device; end any session', admin], ['storage', '💾', 'Storage & settings', 'Backup, restore, sync info', admin], ['advanced', '🧰', 'Advanced options', 'Erase data, switch or delete family', admin]] as [FTab, string, string, string, boolean][])
            .filter(r => r[4]).map(([k, icon, label, sub]) => <button key={k} className="set-row" onClick={() => (k === 'history' ? nav('/history') : setTab(k))}><span className="set-ico">{icon}</span><span className="set-t"><b>{label}</b><small>{sub}</small></span><span className="set-go">›</span></button>)}
        </div>
      </>}
      {tab === 'family' && <>
      <Card title="Family" actions={admin && <button className="ghost" onClick={() => setShowFam(v => !v)}>{showFam ? 'Done' : '✎ Rename'}</button>}>
        <div className="keys">
          <div><div className="muted klabel">Family</div><b>{family?.name}</b></div>
          <CopyField label="Family key (share to join)" value={me?.familyKey ?? ''} />
          <CopyField label="Your user key" value={me?.userKey ?? ''} />
        </div>
        {admin && showFam && <div className="row" style={{ marginTop: '.75rem' }}>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Family name" />
          <button disabled={!name.trim() || name === family?.name} onClick={() => run(async () => { const old = family?.name; await renameFamily(name.trim()); await refresh(true); await syncDirectory(me!.familyKey, name.trim(), members, old) }, 'Family renamed')}>Save name</button>
        </div>}
        {msg && <p className="muted">{msg}</p>}
      </Card>
      </>}
      {tab === 'add' && <>
      <Card title="Add members">
        <div className="grid-form">
          <CopyField label="Invite link (they still need the admin signup password)" value={invite} />
        </div>
        <div className="row" style={{ marginTop: '1rem' }}>
          <button onClick={() => setEdit({ id: newId(), name: '' })}>＋ Add member without login</button>
        </div>
        <p className="muted">Members without a login can own accounts, investments and EMIs but can't sign in.</p>
      </Card>

{membersCard}
      </>}
      {tab === 'sessions' && admin && <>
        <div className="set-group"><div className="set-line"><span className="set-lt"><b>Member</b><small>Pick whose devices to show</small></span>
          <select value={sessWho || me?.uid} onChange={e => setSessWho(e.target.value)}>{members.filter(x => !x.managed).map(x => <option key={x.uid} value={x.uid}>{x.name}{x.uid === me?.uid ? ' (me)' : ''}</option>)}</select></div></div>
        {members.filter(x => !x.managed && x.uid === (sessWho || me?.uid)).map(x => <SessionsCard key={x.uid} uid={x.uid} name={x.name} mine={x.uid === me?.uid} />)}
      </>}

      {tab === 'storage' && <>
      {admin && <Card title="Backup & restore">
        <p className="muted" style={{ marginTop: 0 }}>Download every document (accounts, transactions, EMIs, investments, settings, history) as one JSON file. Keep it somewhere safe — it is not encrypted.</p>
        <div className="row">
          <button onClick={doBackup}>⬇ Download full backup</button>
          <button className="ghost" onClick={() => fileRef.current?.click()}>⬆ Restore from file</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={e => { doRestore(e.target.files?.[0]); e.target.value = '' }} />
        </div>
        {bk && <p className="muted">{bk}</p>}
      </Card>}

      </>}
      {tab === 'advanced' && <>
      <Card title="☁ Save & sync"><SyncPanel /></Card>
      <Card title="📐 Assumptions">
        <p className="muted" style={{ marginTop: 0 }}>Used for projections and real-return reports. Defaults are typical Indian rates{admin ? '.' : ' — only an admin can change them.'}</p>
        <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
          {([['inflation', 'Inflation'], ['EPF', 'EPF rate'], ['NPS', 'NPS return'], ['PPF', 'PPF rate']] as const).map(([k, l]) =>
            <label key={k}>{l} % / yr<input type="number" step="0.05" min="0" max="30" style={{ width: 100 }} disabled={!admin} value={asm[k]} onChange={e => saveAssumptions({ [k]: Number(e.target.value) })} /></label>)}
        </div>
        <button className="ghost" style={{ marginTop: 8 }} disabled={!admin} onClick={() => saveAssumptions(null)}>↺ Reset to defaults ({DEFAULT_ASSUMPTIONS.inflation}% / {DEFAULT_ASSUMPTIONS.EPF}% / {DEFAULT_ASSUMPTIONS.NPS}% / {DEFAULT_ASSUMPTIONS.PPF}%)</button>
      </Card>
      {admin && <DangerZone always>
        <DangerAction strict label="Erase all transactions" word="ERASE ALL TRANSACTIONS" desc="Permanently deletes every transaction for everyone, on every device. Accounts are kept. Export CSVs first."
          onConfirm={() => run(async () => { if (!(await wipeData('transactions'))) throw new Error('Erase failed — see the error banner') }, 'All transactions erased; accounts kept')} />
        <DangerAction strict label="Erase everything financial" word="ERASE ALL FINANCE" desc="Deletes accounts, banks, EMIs, FD/RD and investments. Members are kept."
          onConfirm={() => run(async () => { if (!(await wipeData('finance'))) throw new Error('Erase failed — see the error banner') }, 'Everything financial erased; members kept')} />
        <DangerAction strict label="Delete family" word="DELETE FAMILY" desc="Deletes this family and ALL its data. Cannot be undone."
          onConfirm={() => run(deleteFamily, 'Family deleted')} />
        <div style={{ borderTop: '1px solid var(--border, #ddd)', paddingTop: '.75rem' }}>
          <p className="muted" style={{ marginTop: 0 }}>Switch my family — your account stays the same; only the family you belong to changes. Data stays with the old family.</p>
          <div className="grid-form"><FamilyPicker value={choice} onChange={setChoice} /></div>
        </div>
        <DangerAction strict label="Switch family" word="SWITCH FAMILY" onConfirm={() => run(() => switchFamily(choice), 'Switched family')} />
      </DangerZone>}
      </>}
    </>
  )
}
