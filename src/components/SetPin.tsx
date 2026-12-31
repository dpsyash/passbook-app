import { FormEvent, useState } from 'react'
import { deleteField, doc, updateDoc } from 'firebase/firestore/lite'
import { updatePassword } from 'firebase/auth'
import { useAuth } from '../lib/auth'
import { db } from '../lib/firebase'

/** Shown after signing in with an admin one-time code: the member chooses their own PIN, which becomes their login password. */
export function SetPin({ otpUntil, onLater }: { otpUntil: number; onLater?: () => void }) {
  const { user, logout } = useAuth()
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (Date.now() > otpUntil) return (
    <div className="card auth"><h2>Code expired</h2>
      <p className="muted">This one-time code is no longer valid. Ask your family admin for a new one.</p>
      <button onClick={logout}>Back to login</button></div>
  )
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pin.length < 6) return setErr('PIN must be at least 6 digits')
    if (pin !== again) return setErr('PINs do not match')
    setBusy(true); setErr('')
    try {
      await updatePassword(user!, pin)
      await updateDoc(doc(db, 'users', user!.uid), { otpUntil: deleteField(), inv: deleteField() })
      location.reload()
    } catch (e2) { setErr((e2 as Error).message); setBusy(false) }
  }
  return (
    <form className="card auth" onSubmit={submit}>
      <h2>Choose your PIN</h2>
      <p className="muted">You'll use this PIN with your family name to sign in. Keep it to yourself — not even the admin sees it.</p>
      <input type="password" inputMode="numeric" autoFocus placeholder="New PIN (6+ digits)" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} />
      <input type="password" inputMode="numeric" placeholder="Repeat PIN" value={again} onChange={e => setAgain(e.target.value.replace(/\D/g, ''))} />
      {err && <p className="err">{err}</p>}
      <button disabled={busy}>Save PIN</button>
      {onLater && <button type="button" className="ghost" onClick={onLater}>Set it later</button>}
      <button type="button" className="ghost" onClick={logout}>Cancel</button>
    </form>
  )
}
