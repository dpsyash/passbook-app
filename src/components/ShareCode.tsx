import { useEffect, useState } from 'react'
import { Card } from './ui'
import { useAuth } from '../lib/auth'
import { clearGrants, createGrant, redeemGrant, sessionGrants } from '../lib/grants'
import { refresh, useStore } from '../lib/store'

/** Owner: share chosen accounts by one-time code. Anyone: enter a code to view someone's accounts for this session. */
export function ShareCode() {
  const { me } = useAuth()
  const { data } = useStore()
  const mine = data.accounts.filter(a => a.userId === me?.uid && !a.closedOn)
  const [pick, setPick] = useState<string[]>([])
  const [out, setOut] = useState<{ code: string; exp: number } | null>(null)
  const [now, setNow] = useState(Date.now())
  const [entry, setEntry] = useState('')
  const [msg, setMsg] = useState('')
  const [open, setOpen] = useState(false)
  const granted = sessionGrants().length
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const left = out ? Math.max(0, Math.round((out.exp - now) / 1000)) : 0
  const run = async (fn: () => Promise<void>) => { setMsg(''); try { await fn() } catch (e) { setMsg((e as Error).message) } }
  return (
    <Card title="🔑 One-time access code" actions={<button className="ghost" onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Open'}</button>}>
      {!open ? <p className="muted">Share your accounts with someone for one session, or enter a code someone gave you.{granted > 0 && ` · ${granted} account(s) unlocked this session`}</p> : <>
        <h4>Give access (your accounts)</h4>
        {mine.length === 0 ? <p className="muted">You have no accounts.</p> : <div className="row" style={{ flexWrap: 'wrap' }}>
          {mine.map(a => <label key={a.id} className="inline"><input type="checkbox" checked={pick.includes(a.id)} onChange={e => setPick(p => e.target.checked ? [...p, a.id] : p.filter(x => x !== a.id))} />{a.name}</label>)}
        </div>}
        <button disabled={!pick.length || !me} onClick={() => run(async () => setOut(await createGrant(me!.familyKey, me!.uid, pick)))}>Generate code</button>
        {out && <p>{left > 0 ? <>Code <b className="otp-code">{out.code}</b> — valid {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}, one use, view-only for the other person's session.</> : 'Code expired — generate a new one.'}</p>}
        <h4>Use a code</h4>
        <div className="row">
          <input inputMode="numeric" placeholder="6-digit code" value={entry} onChange={e => setEntry(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <button disabled={entry.length !== 6 || !me} onClick={() => run(async () => { const ids = await redeemGrant(me!.familyKey, entry); await refresh(true); setEntry(''); setMsg(`Unlocked ${ids.length} account(s) until you sign out or close this tab.`) })}>Unlock</button>
          {granted > 0 && <button className="ghost" onClick={() => { clearGrants(); refresh(true) }}>Lock again</button>}
        </div>
        {msg && <p className="muted">{msg}</p>}
      </>}
    </Card>
  )
}
