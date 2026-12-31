import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { deleteDoc, doc } from 'firebase/firestore/lite'
import { Card } from './ui'
import { CopyField } from './Danger'
import { db } from '../lib/firebase'
import { clearResetRequest, createMemberLogin, encodeInvite, fromB64, FIRST_TTL, getResetRequest, isCodeLogin, RESET_TTL, syncDirectory } from '../lib/memberLogin'
import { getState, push, refresh, rekeyPerson } from '../lib/store'
import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth'
import { useAuth } from '../lib/auth'
import { hasVault, openVault, saveVault } from '../lib/signupVault'
import type { Member } from '../lib/types'

const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

/** Admin card: issue a one-time code/link; the member then sets their own PIN. Resets work the same way. */
const has0 = (m: Member) => isCodeLogin(m)
const TTLS: [number, string][] = [[15 * 60_000, '15 minutes'], [3600_000, '1 hour'], [6 * 3600_000, '6 hours'], [24 * 3600_000, '24 hours'], [3 * 24 * 3600_000, '3 days'], [7 * 24 * 3600_000, '7 days']]

export function LoginAccess({ m, familyKey, familyName, initialCode: fresh, readOnly }: { m: Member; familyKey: string; familyName: string; initialCode?: string; readOnly?: boolean }) {
  const nav = useNavigate()
  const { user } = useAuth()
  const [pw, setPw] = useState('')
  const [mine, setMine] = useState('')
  const [vault, setVault] = useState(() => hasVault(user?.uid ?? ''))
  const [sel, setSel] = useState(has0(m) ? RESET_TTL : FIRST_TTL)
  const [amt, setAmt] = useState(2)
  const [unit, setUnit] = useState(3600_000)
  const ttl = sel === 0 ? Math.max(60_000, Math.round(amt * unit)) : sel
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [now, setNow] = useState(Date.now())
  const [req, setReq] = useState<number | null>(null)
  const has = isCodeLogin(m)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => { if (has) getResetRequest(m.email).then(setReq) }, [has, m.email])
  const left = (m.otpUntil ?? 0) - now
  const [shown, setShown] = useState<'otp' | 'link' | null>(null)
  const [until, setUntil] = useState(0)
  const sLeft = until - now
  useEffect(() => { if (fresh) reveal('otp') }, [fresh]) // eslint-disable-line react-hooks/exhaustive-deps
  const reveal = (k: 'otp' | 'link') => { setShown(k); setUntil(Date.now() + 60_000); setNow(Date.now()) }
  const stored = (() => { try { return m.inv ? fromB64(m.inv) : undefined } catch { return undefined } })()
  const initialCode = left > 0 ? (fresh ?? stored) : undefined
  const link = (code: string) => `${location.origin}${location.pathname}#/login?i=${encodeInvite({ f: familyName, m: m.email, c: code, e: m.otpUntil ?? 0 })}`
  const hms = (ms: number) => ms >= 3600_000 ? `${Math.floor(ms / 3600_000)}h ${String(Math.floor(ms / 60_000) % 60).padStart(2, '0')}m` : mmss(ms)

  async function go() {
    setBusy(true); setMsg('')
    try {
      await refresh(true)
      let signup = pw
      if (vault && user) { const c = await openVault(user.uid, pw); if (c) signup = c }
      if (!vault && mine && user?.email) {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, mine)).catch(() => { throw new Error('Your own login password/PIN is wrong') })
      }
      const r = await createMemberLogin(m.name, familyKey, signup, ttl)
      if (!vault && mine && user) { await saveVault(user.uid, mine, signup); setVault(true) }
      rekeyPerson(m.uid, r.uid)
      if (has) { await deleteDoc(doc(db, 'users', m.uid)); await clearResetRequest(m.email) }
      await push()
      if (getState().error) throw new Error(getState().error)
      await refresh(true)
      await syncDirectory(familyKey, familyName, getState().members)
      setPw(''); setOpen(false)
      nav('/family/' + r.uid, { replace: true, state: { code: r.code } })
    } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Card title="🔐 Family-name login" actions={readOnly ? undefined : <button className="ghost" onClick={() => setOpen(o => !o)}>{open ? 'Cancel' : has ? (req ? 'Approve reset' : 'Reset PIN') : 'Enable'}</button>}>
      <p className="muted" style={{ marginTop: 0 }}>
        {has ? `${m.name} signs in by family "${familyName}", their name and their PIN.`
          : `${m.name} has no login. Create a one-time code/link — they open it, choose their own PIN, and that's it. No email needed.`}
      </p>
      {req && <p className="err">🔔 {m.name} requested a PIN reset ({new Date(req).toLocaleString()}). Approve to generate a one-time code.</p>}
      {has && !initialCode && (left > 0
        ? <>
            <p>One-time code active — <b>{hms(left)}</b> left. {m.name} hasn't set a PIN yet.</p>
            <p className="muted">This code was issued before codes were stored, so it can't be shown. {readOnly ? 'Ask your admin to generate a new one.' : <>Tap <b>Reset PIN</b> and enter the admin signup password to generate a new code and link — it will then stay visible here until it expires.</>}</p>
          </>
        : <>
            <p className="muted">PIN is set, so there's no active one-time code. Their PIN is private and can't be shown — issuing a link and OTP replaces it with a fresh one-time code (they then choose a new PIN).</p>
            {!readOnly && <button onClick={() => setOpen(true)}>🔗 Get new link &amp; OTP</button>}
          </>)}
      {initialCode && <>
        <div className="row">
          <button className="ghost" onClick={() => reveal('otp')}>🔢 Get OTP</button>
          <button className="ghost" onClick={() => reveal('link')}>🔗 Get link</button>
        </div>
        {shown && sLeft > 0 && <>
          {shown === 'otp'
            ? <div className="otp"><span className="otp-code">{initialCode.slice(0, 4)} {initialCode.slice(4)}</span><span className="muted">hides in {mmss(sLeft)} · code itself stays valid {hms(left)}</span></div>
            : <div className="keys"><CopyField label="Share this link (signs them in, then they set a PIN)" value={link(initialCode)} /></div>}
          <div className="otpbar"><i style={{ width: `${sLeft / 600}%` }} /></div>
          <p className="muted" style={{ fontSize: '.8rem' }}>Link hides in {mmss(sLeft)}; it stays valid {hms(left)} (until they set a PIN). Tap again to re-show.</p>
        </>}
      </>}
      {!readOnly && open && <div className="row" style={{ marginTop: '.75rem' }}>
        <input type="password" placeholder={vault ? 'Your login password / PIN (or the signup password)' : 'Admin signup password'} value={pw} onChange={e => setPw(e.target.value)} />
        {!vault && <input type="password" placeholder="Optional: your login password/PIN — remember on this device" value={mine} onChange={e => setMine(e.target.value)} />}
        <select value={sel} onChange={e => setSel(Number(e.target.value))} aria-label="Link and code expiry">
          {TTLS.map(([v, l]) => <option key={v} value={v}>Expires in {l}</option>)}
          <option value={0}>Custom…</option>
        </select>
        {sel === 0 && <>
          <input type="number" min={1} value={amt} onChange={e => setAmt(Number(e.target.value))} aria-label="Custom expiry amount" />
          <select value={unit} onChange={e => setUnit(Number(e.target.value))} aria-label="Custom expiry unit">
            <option value={60_000}>minutes</option><option value={3600_000}>hours</option><option value={86_400_000}>days</option>
          </select>
        </>}
        <button disabled={busy || !pw} onClick={go}>{busy ? 'Working…' : has ? 'Generate one-time code' : 'Create login'}</button>
      </div>}
      {!readOnly && open && has && <p className="muted">Replaces any earlier code or PIN. Link and code expire after the time you choose. Their data and history stay with them.</p>}
      {msg && <p className="err">{msg}</p>}
    </Card>
  )
}
