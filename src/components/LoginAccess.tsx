import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { deleteDoc, doc } from 'firebase/firestore/lite'
import { Card } from './ui'
import { CopyField } from './Danger'
import { Authenticator } from './Authenticator'
import { db } from '../lib/firebase'
import { createMemberLogin, isCodeLogin, syncDirectory } from '../lib/memberLogin'
import { getState, push, refresh, rekeyPerson } from '../lib/store'
import type { Member } from '../lib/types'

/** Admin card: give a member a family-name login with a code (OTP/PIN) the admin shares privately. */
export function LoginAccess({ m, familyKey, familyName, initialCode }: { m: Member; familyKey: string; familyName: string; initialCode?: string }) {
  const nav = useNavigate()
  const [pw, setPw] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const has = isCodeLogin(m)
  const link = `${location.origin}${location.pathname}#/login?family=${encodeURIComponent(familyName)}&member=${encodeURIComponent(m.email)}`

  async function go() {
    setBusy(true); setMsg('')
    try {
      await refresh(true)
      const r = await createMemberLogin(m.name, familyKey, pw, Date.now())
      rekeyPerson(m.uid, r.uid)
      if (has) await deleteDoc(doc(db, 'users', m.uid))
      await push()
      if (getState().error) throw new Error(getState().error)
      await refresh(true)
      await syncDirectory(familyKey, familyName, getState().members)
      setPw(''); setOpen(false)
      nav('/family/' + r.uid, { replace: true, state: { code: r.code } })
    } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Card title="🔐 Family-name login (code)" actions={<button className="ghost" onClick={() => setOpen(o => !o)}>{open ? 'Cancel' : has ? 'New code' : 'Enable'}</button>}>
      <p className="muted" style={{ marginTop: 0 }}>
        {has ? `${m.name} can sign in by choosing the family "${familyName}", picking their name and entering their code. No email needed.`
          : `${m.name} has no login. Enable one so they can sign in by family name + a code you share privately — no email needed.`}
      </p>
      {initialCode && <div className="keys">
        <CopyField label="Login code (shown once — share privately)" value={initialCode} />
        <CopyField label="Sign-in link for this member" value={link} />
      </div>}
      {has && <Authenticator secret={m.uid + ':' + familyKey} />}
      {has && <p className="muted" style={{ fontSize: '.8rem' }}>Preview: this rotating code is display-only for now — sign-in still uses the fixed login code.</p>}
      {!initialCode && has && <CopyField label="Sign-in link for this member" value={link} />}
      {open && <div className="row" style={{ marginTop: '.75rem' }}>
        <input type="password" placeholder="Admin signup password" value={pw} onChange={e => setPw(e.target.value)} />
        <button disabled={busy || !pw} onClick={go}>{busy ? 'Working…' : has ? 'Generate new code' : 'Create login & code'}</button>
      </div>}
      {open && has && <p className="muted">The old code stops working. Their data and history stay with them. This saves to the cloud immediately.</p>}
      {msg && <p className="err">{msg}</p>}
    </Card>
  )
}
