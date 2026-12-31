import { useEffect, useState } from 'react'

const STEP = 60, GRACE = 15

async function codeFor(secret: string, counter: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(counter))))
  const o = sig[sig.length - 1] & 15
  const n = ((sig[o] & 0x7f) << 24) | (sig[o + 1] << 16) | (sig[o + 2] << 8) | sig[o + 3]
  return String(n % 1000000).padStart(6, '0')
}

/** Authenticator-style rotating code (display only — sign-in still uses the fixed login code). */
export function Authenticator({ secret }: { secret: string }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  const [codes, setCodes] = useState<[string, string]>(['······', '······'])
  useEffect(() => { const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(t) }, [])
  const counter = Math.floor(now / STEP)
  useEffect(() => { let on = true; Promise.all([codeFor(secret, counter), codeFor(secret, counter - 1)]).then(c => on && setCodes(c)); return () => { on = false } }, [secret, counter])
  const into = now % STEP, left = STEP - into
  const graceLeft = GRACE - into
  const r = 26, c = 2 * Math.PI * r
  return (
    <div className="auth-code">
      <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--line)" strokeWidth="5" />
        <circle cx="32" cy="32" r={r} fill="none" stroke={left <= 10 ? 'var(--bad)' : 'var(--brand)'} strokeWidth="5" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (into / STEP)} transform="rotate(-90 32 32)" />
        <text x="32" y="37" textAnchor="middle" fontSize="15" fontWeight="600" fill="currentColor">{left}</text>
      </svg>
      <div>
        <div className="auth-digits">{codes[0].slice(0, 3)} {codes[0].slice(3)}</div>
        <div className="muted" style={{ fontSize: '.8rem' }}>
          Refreshes every {STEP}s{graceLeft > 0 && <> · previous <b>{codes[1]}</b> valid {graceLeft}s more</>}
        </div>
      </div>
    </div>
  )
}
