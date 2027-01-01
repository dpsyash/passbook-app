import { FormEvent, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FamilyChoice, useAuth } from '../lib/auth'
import { configured } from '../lib/firebase'
import { Directory, decodeInvite, findFamily, requestReset } from '../lib/memberLogin'
import { savedAccounts } from '../lib/savedAccounts'
import { clearFails, fmtWait, lockLeft, recordFail, triesLeft } from '../lib/pin'

function Setup() {
  return configured ? null : (
    <p className="err">
      Firebase is not configured. Copy <code>.env.example</code> to <code>.env</code> and fill in
      the web app's apiKey and appId (Firebase console → Project settings → Your apps).
    </p>
  )
}

export function FamilyPicker({ value, onChange }: { value: FamilyChoice; onChange: (c: FamilyChoice) => void }) {
  return (
    <div className="picker">
      <div className="seg" role="tablist">
        <button type="button" className={value.mode === 'new' ? 'on' : ''} onClick={() => onChange({ mode: 'new', name: '' })}>＋ New family</button>
        <button type="button" className={value.mode === 'join' ? 'on' : ''} onClick={() => onChange({ mode: 'join', key: '' })}>🔑 Join with key</button>
      </div>
      {value.mode === 'new'
        ? <input placeholder="Family name (e.g. Devaraju family)" value={value.name} onChange={e => onChange({ mode: 'new', name: e.target.value })} required />
        : <input placeholder="Paste family key" value={value.key} onChange={e => onChange({ mode: 'join', key: e.target.value })} required />}
    </div>
  )
}

export function Login() {
  const { login } = useAuth()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [mode, setMode] = useState<'email' | 'family'>(params.get('family') ? 'family' : 'email')
  const [email, setEmail] = useState('')
  const [sel, setSel] = useState('')
  const saved = savedAccounts()
  const [password, setPassword] = useState('')
  const [famName, setFamName] = useState(params.get('family') ?? '')
  const [dir, setDir] = useState<Directory | null>(null)
  const [looked, setLooked] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [wait, setWait] = useState(0)
  useEffect(() => { if (!wait) return; const t = setInterval(() => setWait(lockLeft('login:' + email)), 1000); return () => clearInterval(t) }, [wait, email])
  async function lookup(name = famName) {
    setError(''); setDir(null); setLooked(false)
    const d = await findFamily(name)
    setDir(d); setLooked(true)
    if (d) {
      const em = d.members.find(m => m.email && m.email === params.get('member'))?.email ?? d.members[0]?.email ?? ''
      setEmail(em); setSel(d.members.find(m => m.email === em && m.kind !== 'email')?.name ?? d.members[0]?.name ?? '')
      const c = params.get('code')
      if (c && em) { setPassword(c); try { await login(em, c); nav('/') } catch { setError('This link is invalid or expired. Ask your admin for a new one.') } }
    }
  }
  async function forgot() {
    if (!dir || !email) return
    try { await requestReset(dir.familyKey, email, dir.members.find(m => m.email === email)?.name ?? ''); setNote('Request sent. Your admin will give you a one-time code.') } catch { setError('Could not send the request.') }
  }
  useEffect(() => {
    const tok = params.get('i')
    if (tok) {
      const t = decodeInvite(tok)
      if (!t) return setError('This link is invalid. Ask your admin for a new one.')
      if (Date.now() > t.e) return setError('This link has expired. Ask your admin for a new one.')
      setMode('family'); setFamName(t.f)
      findFamily(t.f).then(async d => {
        setDir(d); setLooked(true)
        if (!d) return
        setEmail(t.m); setPassword(t.c)
        try { await login(t.m, t.c); nav('/') } catch { setError('This link is invalid or expired. Ask your admin for a new one.') }
      })
    } else if (params.get('family')) lookup(params.get('family')!)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  async function submit(e: FormEvent) {
    e.preventDefault()
    const id = 'login:' + email.trim()
    if (mode === 'family' && dir && !email.trim()) return setError('Enter your email')
    const w = lockLeft(id)
    if (w) { setWait(w); return }
    try { await login(email, password); clearFails(id); nav('/') } catch (err) {
      recordFail(id); const w2 = lockLeft(id); setWait(w2)
      setError(w2 ? '' : `${mode === 'family' ? 'Wrong code' : (err as Error).message} · ${triesLeft(id)} tries left`)
    }
  }
  return (
    <form className="card auth" onSubmit={submit}>
      <h2>Login</h2><Setup />
      {saved.length > 0 && <div className="saved-acc">
        <span className="muted small">Saved on this device — tap to continue</span>
        <div className="saved-list">{saved.map(a => <button key={a.familyName + a.name + a.email} type="button" className="ghost saved-chip" onClick={() => {
          setError(''); setPassword('')
          if (a.kind === 'code') { setMode('family'); setFamName(a.familyName); findFamily(a.familyName).then(d => { setDir(d); setLooked(true); setSel(a.name); setEmail(a.email) }) }
          else { setMode('email'); setEmail(a.email) }
        }}><span className="avatar-sm">{a.name.slice(0, 1).toUpperCase()}</span><span><b>{a.name}</b><small>{a.familyName} · {a.role}</small></span></button>)}</div>
      </div>}
      <div className="seg" role="tablist">
        <button type="button" className={mode === 'email' ? 'on' : ''} onClick={() => { setMode('email'); setEmail(''); setPassword(''); setError('') }}>✉ Email</button>
        <button type="button" className={mode === 'family' ? 'on' : ''} onClick={() => { setMode('family'); setEmail(''); setPassword(''); setError('') }}>👪 Family name</button>
      </div>
      {mode === 'email' ? <>
        <input type="email" placeholder="Email" value={email.endsWith('.invalid') ? '' : email} onChange={e => setEmail(e.target.value)} required />
        <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} required />
      </> : <>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input style={{ flex: 1 }} placeholder="Family name" value={famName} onChange={e => { setFamName(e.target.value); setDir(null); setLooked(false) }} />
          <button type="button" className="ghost" disabled={!famName.trim()} onClick={() => lookup()}>Find</button>
        </div>
        {looked && !dir && <p className="err">No family with code-login members found by that name. Ask your admin to enable your login.</p>}
        {dir && <>
          <label className="muted">Who are you?
            <select style={{ width: '100%' }} value={sel} onChange={e => { const m = dir.members.find(x => x.name === e.target.value); setSel(e.target.value); setEmail(m?.kind === 'email' ? '' : m?.email ?? '') }}>
              {dir.members.map(m => <option key={m.name} value={m.name}>{m.name}{m.kind === 'email' ? ' (admin / email login)' : ''}</option>)}
            </select>
          </label>
          {dir.members.find(m => m.name === sel)?.kind === 'email'
            ? <>
              <input type="email" placeholder="Your email" value={email} onChange={e => setEmail(e.target.value)} required />
              <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} required />
            </>
            : <>
              <input type="password" inputMode="numeric" placeholder="PIN or one-time code" value={password} onChange={e => setPassword(e.target.value)} required />
              <button type="button" className="link" onClick={forgot}>Forgot PIN? Request a reset from your admin</button>
            </>}
          {note && <p className="muted">{note}</p>}
        </>}
      </>}
      {wait > 0 && <p className="err">Too many wrong attempts for this user. Try again in {fmtWait(wait)}.</p>}
      {error && !wait && <p className="err">{error}</p>}
      <button disabled={wait > 0 || (mode === 'family' && !dir)}>Login</button>
      <p>New here? <Link to="/signup">Sign up</Link></p>
    </form>
  )
}

export function Signup() {
  const { signup } = useAuth()
  const nav = useNavigate()
  const [f, setF] = useState({ name: '', email: '', password: '', code: '' })
  const [params] = useSearchParams()
  const [choice, setChoice] = useState<FamilyChoice>(params.get('family') ? { mode: 'join', key: params.get('family')! } : { mode: 'new', name: '' })
  const [error, setError] = useState('')
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (f.password.length < 10) return setError('Password must be at least 10 characters')
    try { await signup(f.name, f.email, f.password, f.code, choice); nav('/') } catch (err) { setError((err as Error).message) }
  }
  return (
    <form className="card auth" onSubmit={submit}>
      <h2>Sign up</h2><Setup />
      <input placeholder="Your name" value={f.name} onChange={up('name')} required />
      <input type="email" placeholder="Email" value={f.email} onChange={up('email')} required />
      <input type="password" placeholder="Password (min 10 chars)" value={f.password} onChange={up('password')} required />
      <input type="password" placeholder="Admin signup password" value={f.code} onChange={up('code')} required />
      <FamilyPicker value={choice} onChange={setChoice} />
      {error && <p className="err">{error}</p>}
      <button>Create account</button>
      <p>Have an account? <Link to="/login">Login</Link></p>
    </form>
  )
}
