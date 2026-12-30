import React, { ReactNode, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, FamilyChoice, useAuth } from './lib/auth'
import { Layout } from './components/ui'
import { FamilyPicker, Login, Signup } from './pages/Auth'
import Dashboard from './pages/Dashboard'
import BankView from './pages/BankView'
import AccountView from './pages/AccountView'
import Accounts from './pages/Accounts'
import Investments from './pages/Investments'
import Emis from './pages/Emis'
import Payments from './pages/Payments'
import Reports from './pages/Reports'
import Deposits from './pages/Deposits'
import { Bills, CashFlow, Ledger, Wealth } from './pages/Combos'
import Reminders from './pages/Reminders'
import Expenses from './pages/Expenses'
import Income from './pages/Income'
import Changes from './pages/Changes'
import History from './pages/History'
import NetWorth from './pages/NetWorth'
import Family from './pages/Family'
import Home from './pages/Home'
import { applyTheme, localTheme } from './lib/theme'
import './styles.css'

applyTheme(localTheme())

function Protected({ children }: { children: ReactNode }) {
  const { user, me, loading, logout, profileError, claim } = useAuth()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [choice, setChoice] = useState<FamilyChoice>({ mode: 'new', name: '' })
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
  return <>{children}</>
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      <HashRouter>
        <Routes>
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
            <Route path="/calendar" element={<Navigate to="/bills" replace />} />
            <Route path="/reminders" element={<Reminders />} />
            <Route path="/networth" element={<NetWorth />} />
            <Route path="/family" element={<Family />} />
            <Route path="/users" element={<Navigate to="/family" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </AuthProvider>
  </React.StrictMode>,
)
