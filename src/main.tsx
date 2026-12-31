import React, { lazy, ReactNode, Suspense, useState } from 'react'
import { SetPin } from './components/SetPin'
import ReactDOM from 'react-dom/client'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { PinGate } from './components/PinLock'
import { AuthProvider, FamilyChoice, useAuth } from './lib/auth'
import { Layout } from './components/ui'
import { FamilyPicker, Login, Signup } from './pages/Auth'
const Dashboard = lazy(() => import('./pages/Dashboard'))
const BankView = lazy(() => import('./pages/BankView'))
const AccountView = lazy(() => import('./pages/AccountView'))
const Accounts = lazy(() => import('./pages/Accounts'))
const Salary = lazy(() => import('./pages/Salary'))
const Investments = lazy(() => import('./pages/Investments'))
const Emis = lazy(() => import('./pages/Emis'))
const Payments = lazy(() => import('./pages/Payments'))
const Reports = lazy(() => import('./pages/Reports'))
const Deposits = lazy(() => import('./pages/Deposits'))
const Bills = lazy(() => import('./pages/Combos').then(m => ({ default: m.Bills })))
const CashFlow = lazy(() => import('./pages/Combos').then(m => ({ default: m.CashFlow })))
const Ledger = lazy(() => import('./pages/Combos').then(m => ({ default: m.Ledger })))
const Wealth = lazy(() => import('./pages/Combos').then(m => ({ default: m.Wealth })))
const Reminders = lazy(() => import('./pages/Reminders'))
const Insights = lazy(() => import('./pages/Insights'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Income = lazy(() => import('./pages/Income'))
const Changes = lazy(() => import('./pages/Changes'))
const History = lazy(() => import('./pages/History'))
const Models = lazy(() => import('./pages/Models'))
const NetWorth = lazy(() => import('./pages/NetWorth'))
const Privacy = lazy(() => import('./pages/Privacy'))
const Family = lazy(() => import('./pages/Family'))
const MemberPage = lazy(() => import('./pages/Member'))
const Home = lazy(() => import('./pages/Home'))
import { applyTheme, applyZoom, localTheme, localZoom } from './lib/theme'
import './styles.css'

applyTheme(localTheme())
applyZoom(localZoom())

class Boundary extends React.Component<{ children: ReactNode }, { err?: Error }> {
  state: { err?: Error } = {}
  static getDerivedStateFromError(err: Error) { return { err } }
  render() {
    return this.state.err ? (
      <div className="card auth"><h2>Something went wrong</h2><p className="err">{this.state.err.message}</p>
        <button onClick={() => { Object.keys(localStorage).filter(k => k.startsWith('passbook:') && !k.startsWith('passbook:pin') && !k.startsWith('passbook:fails')).forEach(k => localStorage.removeItem(k)); location.reload() }}>Clear local cache &amp; reload</button></div>
    ) : this.props.children
  }
}

function Protected({ children }: { children: ReactNode }) {
  const { user, me, loading, logout, profileError, claim } = useAuth()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [choice, setChoice] = useState<FamilyChoice>({ mode: 'new', name: '' })
  const [skipPin, setSkipPin] = useState(false)
  if (loading) return <p className="center">Loading…</p>
  if (!user) return <Navigate to="/login" replace />
  if (!me) return (
    <div className="card auth"><h2>Join or create a family</h2>
      <p>{user.email} is signed in but isn't linked to a family yet.</p>
      {profileError && <p className="err">Could not read profile: {profileError}</p>}
      <input placeholder="Your name" value={name} onChange={e => setName(e.target.value)} />
      <input type="password" placeholder="Admin signup password (new accounts)" value={code} onChange={e => setCode(e.target.value)} />
      <FamilyPicker value={choice} onChange={setChoice} />
      {err && <p className="err">{err}</p>}
      <button disabled={busy} onClick={async () => {
        setErr(''); setBusy(true)
        const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Timed out reaching Firestore. Check your connection, that the Firestore database exists, and that rules are published.')), 20000))
        try { await Promise.race([claim(name || user.email || 'User', code, choice), timeout]) } catch (e) { setErr((e as Error).message) }
        setBusy(false)
      }}>{busy ? 'Working…' : 'Continue'}</button>
      <button className="ghost" onClick={logout}>Logout</button></div>
  )
  if (me.otpUntil && !skipPin) return <SetPin otpUntil={me.otpUntil} onLater={() => setSkipPin(true)} />
  return <PinGate>{children}</PinGate>
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider><Boundary>
      <HashRouter>
        <Suspense fallback={<p className="center">Loading…</p>}><Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route element={<Protected><Layout /></Protected>}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/home" element={<Home />} />
            <Route path="/passbook" element={<Ledger />} />
            <Route path="/transactions" element={<Navigate to="/passbook" replace />} />
            <Route path="/accounts" element={<Accounts />} />
            <Route path="/banks/:id" element={<BankView />} />
            <Route path="/accounts/:id" element={<AccountView />} />
            <Route path="/salary" element={<Salary />} />
            <Route path="/investments" element={<Investments />} />
            <Route path="/emis" element={<Emis />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/deposits" element={<Deposits />} />
            <Route path="/cards" element={<Navigate to="/accounts?tab=cards" replace />} />
            <Route path="/cashflow" element={<CashFlow />} />
            <Route path="/wealth" element={<Wealth />} />
            <Route path="/bills" element={<Bills />} />
            <Route path="/expenses" element={<Expenses />} />
            <Route path="/income" element={<Income />} />
            <Route path="/changes" element={<Changes />} />
            <Route path="/history" element={<History />} />
            <Route path="/models" element={<Models />} />
            <Route path="/calendar" element={<Navigate to="/bills" replace />} />
            <Route path="/reminders" element={<Reminders />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/networth" element={<NetWorth />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/family" element={<Family />} />
            <Route path="/family/:uid" element={<MemberPage />} />
            <Route path="/users" element={<Navigate to="/family" replace />} />
          </Route>
        </Routes></Suspense>
      </HashRouter>
    </Boundary></AuthProvider>
  </React.StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => undefined) })
