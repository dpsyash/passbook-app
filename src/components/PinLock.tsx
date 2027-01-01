import { ReactNode, useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { deleteField, doc, getDoc, updateDoc } from 'firebase/firestore/lite'
import { db } from '../lib/firebase'
import { checkPin, checkReset, ResetRec, clearFails, fmtWait, hasPin, lockLeft, recordFail, removePin, setPin, triesLeft } from '../lib/pin'
import { Card } from './ui'

const SK = 'passbook:unlocked'

/** Locks the app so the next open needs only the PIN (the sign-in stays on this device). */
export function lockApp() { sessionStorage.removeItem(SK); location.reload() }

/** Asks for the PIN once per browser session when this user has set one. */
export function PinGate({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  const uid = user?.uid ?? ''
  const [ok, setOk] = useState(sessionStorage.getItem(SK) === uid)
  const [pin, setP] = useState('')
  const [msg, setMsg] = useState('')
  const [wait, setWait] = useState(lockLeft('pin:' + uid))
  const [forgot, setForgot] = useState(false)
  const [rc, setRc] = useState('')
  useEffect(() => { if (!wait) return; const t = setInterval(() => setWait(lockLeft('pin:' + uid)), 1000); return () => clearInterval(t) }, [wait, uid])
  if (!uid || ok || !hasPin(uid)) return <>{children}</>
  async function useCode(e: { preventDefault(): void }) {
    e.preventDefault()
    const id = 'reset:' + uid
    if (lockLeft(id)) return setMsg(`Too many tries. Wait ${fmtWait(lockLeft(id))}`)
    const rec = (await getDoc(doc(db, 'users', uid)).catch(() => null))?.data()?.resetCode as ResetRec | undefined
    if (await checkReset(rec, rc)) {
      clearFails(id); removePin(uid); clearFails('pin:' + uid)
      await updateDoc(doc(db, 'users', uid), { resetCode: deleteField() }).catch(() => undefined)
      sessionStorage.setItem(SK, uid); setOk(true); return
    }
    recordFail(id); setRc(''); setMsg(lockLeft(id) ? `Too many tries. Wait ${fmtWait(lockLeft(id))}` : `Invalid or expired code · ${triesLeft(id)} tries left`)
  }
  async function go(e: { preventDefault(): void }) {
    e.preventDefault()
    if (wait) return
    if (await checkPin(uid, pin)) { clearFails('pin:' + uid); sessionStorage.setItem(SK, uid); setOk(true); return }
    recordFail('pin:' + uid); setP('')
    const w = lockLeft('pin:' + uid); setWait(w)
    setMsg(w ? '' : `Wrong PIN · ${triesLeft('pin:' + uid)} tries left`)
  }
  if (forgot) return (
    <form className="card auth" onSubmit={useCode}>
      <h2>Reset PIN</h2>
      <p className="muted">Ask a family admin for a reset code (Family → your name → PIN reset code).</p>
      <input inputMode="numeric" maxLength={6} autoFocus placeholder="6-digit code" value={rc} onChange={e => setRc(e.target.value.replace(/\D/g, ''))} />
      {msg && <p className="err">{msg}</p>}
      <button disabled={rc.length !== 6}>Reset PIN</button>
      <button type="button" className="ghost" onClick={() => { setForgot(false); setMsg('') }}>Back</button>
    </form>
  )
  return (
    <form className="card auth" onSubmit={go}>
      <h2>🔒 Enter PIN</h2>
      <input type="password" inputMode="numeric" autoFocus maxLength={8} placeholder="PIN" value={pin} onChange={e => setP(e.target.value.replace(/\D/g, ''))} disabled={!!wait} />
      {wait > 0 && <p className="err">Too many wrong attempts. Try again in {fmtWait(wait)}.</p>}
      {msg && !wait && <p className="err">{msg}</p>}
      <button disabled={!!wait || pin.length < 4}>Unlock</button>
      <button type="button" className="ghost" onClick={() => { setForgot(true); setMsg('') }}>Forgot PIN? Use admin reset code</button>
      <button type="button" className="ghost" onClick={logout}>Sign out</button>
    </form>
  )
}

/** Settings card: set, change or remove this device's PIN. */
export function PinSettings() {
  const { user } = useAuth()
  const uid = user?.uid ?? ''
  const [on, setOn] = useState(hasPin(uid))
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [msg, setMsg] = useState('')
  async function save() {
    if (!/^\d{4,8}$/.test(a)) return setMsg('PIN must be 4–8 digits')
    if (a !== b) return setMsg('PINs do not match')
    await setPin(uid, a); sessionStorage.setItem(SK, uid); setOn(true); setA(''); setB(''); setMsg('PIN saved for this device')
  }
  return (
    <Card title="🔒 App PIN (this device)">
      <p className="muted" style={{ marginTop: 0 }}>Ask for a PIN each time the app is opened on this device. 5 wrong tries lock it for 30s, then longer (1m, 5m, 15m, 1h). Forgot it? Sign out and log in with your password.</p>
      <div className="row">
        <input type="password" inputMode="numeric" maxLength={8} placeholder={on ? 'New PIN' : 'PIN (4–8 digits)'} value={a} onChange={e => setA(e.target.value.replace(/\D/g, ''))} />
        <input type="password" inputMode="numeric" maxLength={8} placeholder="Repeat PIN" value={b} onChange={e => setB(e.target.value.replace(/\D/g, ''))} />
        <button onClick={save}>{on ? 'Change PIN' : 'Set PIN'}</button>
        {on && <button className="ghost" onClick={() => { removePin(uid); setOn(false); setMsg('PIN removed') }}>Remove PIN</button>}
      </div>
      {msg && <p className="muted">{msg}</p>}
    </Card>
  )
}
