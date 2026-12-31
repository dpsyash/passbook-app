import Salary from './Salary'
import AccountAccessMatrix from '../components/AccountAccessMatrix'
import PayrollCard from '../components/PayrollCard'
import { useMemo, useState } from 'react'
import { useTheme, useZoom, ZOOM_MAX, ZOOM_MIN } from '../lib/theme'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { deleteDoc, doc, updateDoc } from 'firebase/firestore/lite'
import { Card, DateInput } from '../components/ui'
import { SessionsCard } from '../components/SessionsCard'
import { LoginAccess } from '../components/LoginAccess'
import { SyncPrefsCard } from '../components/SyncPrefsCard'
import { isCodeLogin } from '../lib/memberLogin'
import { DangerAction, DangerZone } from '../components/Danger'
import { PinSettings } from '../components/PinLock'
import { useAuth } from '../lib/auth'
import { db } from '../lib/firebase'
import { makeReset } from '../lib/pin'
import { perm, monitorLevel, Monitors } from '../lib/access'
import { refresh, remove, setMonitors, upsert, useStore } from '../lib/store'
import { RELATIONS, Person } from '../lib/types'
import { balances, inr } from '../lib/utils'

type Tab = 'details' | 'settings' | 'auth' | 'privacy' | 'history' | 'accounts' | 'income' | 'advanced'

const TAB_META: Record<Tab, [string, string]> = { details: ['👤', 'Details'], settings: ['⚙️', 'Settings'], auth: ['🔐', 'Authentication & access'], privacy: ['🔒', 'Privacy'], history: ['🕘', 'Logins & history'], accounts: ['🏦', 'Accounts'], income: ['💼', 'Income & wages'], advanced: ['🧰', 'Advanced options'] }

export default function MemberPage() {
  const { uid = '' } = useParams()
  const nav = useNavigate()
  const auth = useAuth()
  const { me, moveMember } = auth
  const loc = useLocation()
  const fresh = (loc.state as { code?: string } | null)?.code
  const { members, data, family } = useStore()
  const m = members.find(x => x.uid === uid)
  const admin = me?.role === 'admin'
  const mine = uid === me?.uid
  const [f, setF] = useState<Person | null>(null)
  const [msg, setMsg] = useState('')
  const [code, setCode] = useState('')
  const [tab, setTab] = useState<Tab | null>(fresh ? 'auth' : null)
  const [theme, toggleTheme] = useTheme()
  const [zoom, setZoom] = useZoom()
  const mons = ((data.settings.find(x => x.id === 'family') as { monitors?: Monitors } | undefined)?.monitors ?? {}) as Monitors
  const bal = useMemo(() => balances(data.accounts, data.txns), [data])
  if (!m) return <Card title="Member"><p>Member not found.</p><button className="ghost" onClick={() => nav('/family')}>← Family</button></Card>

  const p: Person = f ?? { ...(m.details ?? {}), id: m.uid, name: m.name }
  const accs = data.accounts.filter(a => a.userId === uid && !a.closedOn)
  const txns = data.txns.filter(t => t.userId === uid).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15)
  const acts = data.activity.filter(a => a.uid === uid).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20)
  const run = async (fn: () => Promise<unknown>, ok: string) => { setMsg(''); try { await fn(); setMsg(ok) } catch (e) { setMsg((e as Error).message) } }
  const age = (() => { if (!p.dob) return ''; const d = new Date(p.dob), n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return Number.isNaN(a) ? '' : `${a} yrs` })()

  return <>
    <div className="acc-hero">
      <button className="link" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/family'))}>← Family</button>
      <h2>{m.name}{mine && <small> (you)</small>} <span className="chip">{m.managed ? 'no login' : m.role}</span>{p.relation && <span className="chip">{p.relation}</span>}</h2>
      <div className="muted">{isCodeLogin(m) ? 'Signs in by family name + code' : m.email}{age && ` · ${age}`}{p.phone && ` · ${p.phone}`}</div>
    </div>
    {msg && <p className="muted">{msg}</p>}

    {tab === null ? <div className="set-list">
      {([['details', '👤', 'Details', 'Name, relation, birthday, phone', true], ['settings', '⚙️', 'Settings', 'Theme, text size, save & fetch, PIN lock', mine || admin], ['auth', '🔐', 'Authentication & access', 'Session, role, permissions', true], ['privacy', '🔒', 'Privacy', 'Who can see and monitor', true], ['history', '🕘', 'Logins & history', 'Sign-ins and updates', true], ['accounts', '🏦', 'Accounts', `${accs.length} account${accs.length === 1 ? '' : 's'} and recent transactions`, true], ['income', '💼', 'Income & wages', 'Payroll, reimbursements, EPF, NPS, ITR', true], ['advanced', '🧰', 'Advanced options', 'Move or remove member', admin && !mine]] as [Tab, string, string, string, boolean][])
        .filter(t => t[4]).map(([k, icon, label, sub]) => <button key={k} className="set-row" onClick={() => setTab(k)}>
          <span className="set-ico">{icon}</span><span className="set-t"><b>{label}</b><small>{sub}</small></span><span className="set-go">›</span></button>)}
      {mine && <button className="set-row out" onClick={() => window.confirm('Log out of this device?') && auth.logout()}><span className="set-ico">🚪</span><span className="set-t"><b>Logout</b><small>Sign out of this device</small></span><span className="set-go">›</span></button>}
    </div> : <div className="set-head">
      <button className="set-backbtn" aria-label="Back to profile settings" onClick={() => setTab(null)}>←</button>
      <span className="set-ico">{TAB_META[tab][0]}</span><b>{TAB_META[tab][1]}</b>
    </div>}

    {tab === 'details' && <>
    <Card title="Details">
      <form className="grid-form" onSubmit={e => { e.preventDefault(); if (!p.name.trim()) return; upsert('people', { ...p, name: p.name.trim() }); setF(null); setMsg('Saved locally. Press Update to save to the cloud.') }}>
        <label>Name<input value={p.name} onChange={e => setF({ ...p, name: e.target.value })} required /></label>
        <label>Relation<select value={p.relation ?? ''} onChange={e => setF({ ...p, relation: e.target.value })}><option value="">Select…</option>{RELATIONS.map(r => <option key={r}>{r}</option>)}</select></label>
        <label>Gender<select value={p.gender ?? ''} onChange={e => setF({ ...p, gender: (e.target.value || undefined) as Person['gender'] })}><option value="">Select…</option><option>Male</option><option>Female</option><option>Other</option></select></label>
        <label>Date of birth<DateInput  value={p.dob ?? ''} onChange={e => setF({ ...p, dob: e.target.value })} /></label>
        <label>Phone<input value={p.phone ?? ''} onChange={e => setF({ ...p, phone: e.target.value })} /></label>
        <label>Notes<input value={p.note ?? ''} onChange={e => setF({ ...p, note: e.target.value })} /></label>
        <div className="row"><button>Save details</button></div>
      </form>
    </Card>

    </>}

    {tab === 'settings' && <>
    {mine && <div className="set-group">
      <div className="set-gtitle">🎨 Display</div>
      <div className="set-line"><span className="set-lt"><b>Theme</b><small>Light or dark</small></span><button className="ghost" onClick={toggleTheme}>{theme === 'dark' ? '☀️ Light' : '🌙 Dark'}</button></div>
      <div className="set-line"><span className="set-lt"><b>Text size</b><small>Make everything bigger or smaller</small></span>
        <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
          <button className="ghost" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom(-10)}>A−</button>
          <button className="ghost" onClick={() => setZoom('reset')}>{zoom}%</button>
          <button className="ghost" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom(10)}>A+</button>
        </span></div>
    </div>}
    <SyncPrefsCard uid={uid} name={m.name} mine={mine} canEdit={mine || admin} />
    {mine && <PinSettings />}
    </>}

    {tab === 'auth' && <>

    {((admin && !mine && (m.managed || isCodeLogin(m))) || (mine && m.inv)) && <LoginAccess m={m} familyKey={me?.familyKey ?? ''} familyName={family?.name ?? ''} initialCode={fresh} readOnly={mine} />}

    {!m.managed && (mine || admin) && <SessionsCard uid={uid} name={m.name} mine={mine} />}

    <Card title="🛂 Session, permissions & access">
      <div className="kv">
        <div><span className="muted">Session</span> {m.managed ? 'No login — managed by admin' : mine ? <b>🟢 Signed in here now{auth.user?.metadata.lastSignInTime ? ` (since ${new Date(auth.user.metadata.lastSignInTime).toLocaleString()})` : ''}</b> : m.lastSeen ? <>Last active {new Date(m.lastSeen).toLocaleString()}{Date.now() - m.lastSeen < 15 * 60000 && <b> · 🟢 active recently</b>}</> : 'Not seen yet'}</div>
        <div><span className="muted">Login method</span> {m.managed ? '—' : isCodeLogin(m) ? 'Family name + PIN / one-time code' : `Email (${m.email})`}{m.otpUntil ? (m.otpUntil > Date.now() ? ' · one-time code pending' : ' · one-time code expired') : ''}</div>
        <div><span className="muted">Role</span> <b>{m.managed ? 'none' : m.role}</b> — {m.managed ? 'cannot sign in' : m.role === 'admin' ? 'full access: all accounts, all members, deletes, family settings' : m.role === 'viewer' ? 'read-only: can view what is shared, cannot edit or delete' : 'edits own accounts and anything shared as “edit”; cannot delete or manage members'}</div>
        <div><span className="muted">Can monitor</span> {Object.entries(mons).filter(([, g]) => g[uid]).map(([subj, g]) => `${members.find(x => x.uid === subj)?.name ?? subj} (${g[uid].level}${g[uid].chain ? ', chain' : ''})`).join(', ') || 'nobody'}</div>
        <div><span className="muted">Monitored by</span> {Object.entries(mons[uid] ?? {}).map(([w, g]) => `${members.find(x => x.uid === w)?.name ?? w} (${g.level})`).join(', ') || 'nobody'}</div>
      </div>
      {m.managed ? null : <table className="tbl"><thead><tr><th>Account</th><th>Owner</th><th>Access</th></tr></thead><tbody>
        {data.accounts.filter(a => !a.closedOn).map(a => { const pr = perm(a, uid, m.role, mons); return <tr key={a.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/accounts/${a.id}`)}><td><b>{a.name}</b>{a.last4 ? ` ••${a.last4}` : ''}<div className="muted" style={{ fontSize: '.78rem' }}>🏦 {data.banks.find(b => b.id === a.bankId)?.name ?? '—'} · {a.type}</div></td><td>{members.find(x => x.uid === a.userId)?.name ?? '—'}{a.userId === uid ? ' (own)' : ''}</td><td>{pr === 'edit' ? '✏️ edit' : pr === 'view' ? '👁 view' : '🚫 none'}</td></tr> })}
        {!data.accounts.length && <tr><td colSpan={3} className="muted">No accounts visible.</td></tr>}
      </tbody></table>}
      <p className="muted" style={{ fontSize: '.8rem' }}>Shows what this person can do under the family rules. Per-account “hide transactions / balance” settings further restrict what they see.</p>
    </Card>

    {admin && !m.managed && !mine && <Card title="Access & PIN (admin)">
      <div className="row">
        <label>Role <select value={m.role} onChange={e => run(async () => { await updateDoc(doc(db, 'users', uid), { role: e.target.value }); await refresh(true) }, 'Role updated')}>
          <option value="admin">admin</option><option value="member">member</option><option value="viewer">viewer (read only)</option></select></label>
        <button className="ghost" onClick={() => run(async () => { const r = await makeReset(); await updateDoc(doc(db, 'users', uid), { resetCode: r.rec }); setCode(r.code) }, 'Reset code created (valid 24h)')}>🔑 Create PIN reset code</button>
      </div>
      {code && <p>Reset code for {m.name}: <b style={{ fontSize: '1.3rem', letterSpacing: '.2rem' }}>{code}</b> <span className="muted">— share privately; they use "Forgot PIN?" on the lock screen.</span></p>}
    </Card>}
    </>}

    {tab === 'income' && <>
    <PayrollCard uid={m.uid} />
    <Salary uid={m.uid} />
    </>}

    {tab === 'advanced' && <>
    {admin && !mine && <DangerZone always>
      {!m.managed && <DangerAction strict label="Move to another family" word="MOVE" prompt="Target family key"
        onConfirm={k => run(async () => { await moveMember(uid, k); await refresh(true); nav('/family') }, 'Moved')} />}
      <DangerAction strict label="Remove member" word="REMOVE" desc={`Removes ${m.name} from the family.`}
        onConfirm={() => m.managed ? (remove('people', m.uid), nav('/family')) : run(async () => { await deleteDoc(doc(db, 'users', uid)); await refresh(true); nav('/family') }, 'Removed')} />
    </DangerZone>}

    </>}

    {tab === 'privacy' && <>
    <Card title="Privacy & sharing"><p className="muted" style={{ marginTop: 0 }}>Choose who can see each account — balance, passbook and entries.</p><button className="ghost" onClick={() => nav('/privacy')}>🔒 Open Privacy & access →</button></Card>
    <AccountAccessMatrix ownerUid={uid} />
    {!m.managed || true ? <Card title="👁 Who can monitor this person">
      {(() => {
        const grants = mons[uid] ?? {}
        const can = admin || mine || monitorLevel(mons, uid, me?.uid ?? '') === 'edit'
        const others = members.filter(x => x.uid !== uid)
        const set = (g: Monitors[string]) => setMonitors(uid, g)
        return <>
          <p className="muted" style={{ marginTop: 0 }}>Monitors can see all of {m.name}'s accounts and transactions (even ones hidden from everyone else). “Include their monitors” passes it up the chain — e.g. grandpa monitors dad, and dad monitors the grandson, so grandpa sees the grandson too.</p>
          {!Object.keys(grants).length ? <p className="muted">Nobody yet.</p> : <div className="scroll"><table><tbody>{Object.entries(grants).map(([g, v]) => <tr key={g}>
            <td>{members.find(x => x.uid === g)?.name ?? g}</td>
            <td><select disabled={!can} value={v.level} onChange={e => set({ ...grants, [g]: { ...v, level: e.target.value as 'view' | 'edit' } })}><option value="view">👁 View</option><option value="edit">✏️ Edit</option></select></td>
            <td><label className="row"><input type="checkbox" style={{ width: 'auto' }} disabled={!can} checked={!!v.chain} onChange={e => set({ ...grants, [g]: { ...v, chain: e.target.checked } })} /> Include their monitors</label></td>
            <td>{can && <button className="ghost" onClick={() => { const n = { ...grants }; delete n[g]; set(n) }}>Remove</button>}</td></tr>)}</tbody></table></div>}
          {can && <label>＋ Add monitor <select value="" onChange={e => e.target.value && set({ ...grants, [e.target.value]: { level: 'view' } })}><option value="">Choose…</option>{others.filter(x => !x.managed && !grants[x.uid]).map(x => <option key={x.uid} value={x.uid}>{x.name}</option>)}</select></label>}
          {(() => { const mon = others.map(x => ({ x, l: monitorLevel(mons, x.uid, uid) })).filter(r => r.l !== 'none'); return mon.length ? <p className="muted">{m.name} can monitor: {mon.map(r => `${r.x.name} (${r.l})`).join(', ')}</p> : null })()}
        </>
      })()}
    </Card> : null}

    </>}

    {tab === 'accounts' && <>
    <Card title={`Accounts (${accs.length})`} actions={(admin || mine) && !m.managed ? <button onClick={() => nav(`/accounts?new=1&owner=${uid}`)}>＋ Add account</button> : undefined}>
      {!accs.length ? <p className="muted">No accounts you can see.</p> : <div className="scroll"><table><thead><tr><th>Account</th><th>Type</th><th className="num">Balance</th><th>Who can see</th></tr></thead><tbody>
        {accs.map(a => <tr key={a.id} style={{ cursor: 'pointer' }} onClick={() => nav('/accounts/' + a.id)}><td>{a.name}</td><td>{a.type}</td><td className="num">{a.balHidden ? '🔒' : inr(bal.get(a.id) ?? 0)}</td><td className="muted">{members.filter(x => x.uid !== a.userId && !x.managed).map(x => ({ n: x.name, p: x.role === 'admin' ? 'edit' : perm(a, x.uid, x.role, mons) })).filter(r => r.p !== 'none').map(r => `${r.n} (${r.p})`).join(', ') || 'Only owner'}</td></tr>)}</tbody></table></div>}
    </Card>

    <Card title="Recent transactions">
      {!txns.length ? <p className="muted">Nothing yet.</p> : <div className="scroll"><table><tbody>
        {txns.map(t => <tr key={t.id}><td>{t.date}</td><td>{[t.type, t.category, t.note].filter(Boolean).join(' · ')}</td><td className={`num ${t.direction === 'in' ? 'good' : 'bad'}`}>{t.direction === 'in' ? '+' : '−'}{inr(t.amount)}</td></tr>)}</tbody></table></div>}
    </Card>

    </>}

    {tab === 'history' && <>
    <Card title="Login & update history">
      {!acts.length ? <p className="muted">{admin || mine ? 'No activity recorded.' : 'Only admins see others\' activity.'}</p> : <div className="scroll"><table><tbody>
        {acts.map(a => <tr key={a.id}><td>{a.at.slice(0, 16).replace('T', ' ')}</td><td>{a.kind}</td><td>{a.summary}</td><td className="muted">{a.device}</td></tr>)}</tbody></table></div>}
    </Card>
    </>}
  </>
}
