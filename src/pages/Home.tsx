import { Link } from 'react-router-dom'

const features: [string, string, string, string][] = [
  ['📊', 'Dashboard', '/', 'Net worth, income vs expense, active investments and upcoming dues at a glance.'],
  ['📒', 'Passbook', '/passbook', 'Bank-style statements by account, user, bank or all, with running balances, filters, CSV and print.'],
  ['💸', 'Transactions', '/transactions', 'Add, edit and delete credits and debits with category, user, account and date filters.'],
  ['🏦', 'Accounts', '/accounts', 'Banks and accounts for every member, with ownership handover and per-account read-only or edit sharing.'],
  ['📈', 'Investments', '/investments', 'Track stocks, funds, gold and more. Mark active, sold or closed, and reopen anytime.'],
  ['🔒', 'FD / RD', '/deposits', 'Fixed and recurring deposits with rate, maturity date, maturity value and status.'],
  ['💰', 'Income', '/income', 'Salary, interest, rent and other incoming money by person and source.'],
  ['🧾', 'Expenses', '/expenses', 'Daily and monthly spending with category charts and trends.'],
  ['⏰', 'Reminders', '/reminders', 'EMI due dates, auto-pay and maturity alerts, grouped as overdue, this week and later.'],
  ['🏠', 'EMIs & Bills', '/emis', 'Loans, EMIs and recurring bills with amounts, due days and auto-pay flags.'],
  ['📑', 'Reports', '/reports', 'Cash flow, per-user, per-bank and investment analysis with full transparency.'],
  ['👨‍👩‍👧', 'Family', '/family', 'One family key links everyone. Manage the family, members and roles, and move people between families.'],
]

const tips: [string, string][] = [
  ['⚡ Local-first', 'Data is cached on this device. The cloud is read only on first load or when you press Refresh.'],
  ['☁️ Update button', 'Changes stay local until you press Update, which saves only what changed.'],
  ['🔐 Secure', 'Firebase sign-in plus Firestore rules limit data to approved family members.'],
]

export default function Home() {
  return (
    <>
      <section className="hero">
        <h1>Family Passbook</h1>
        <p>One place for your family's accounts, passbooks, investments, deposits, EMIs and expenses.</p>
      </section>
      <div className="stats">
        {tips.map(([t, d]) => <div key={t} className="stat"><span>{t}</span><small>{d}</small></div>)}
      </div>
      <div className="features">
        {features.map(([icon, t, to, d]) => (
          <Link key={t} to={to} className="feature">
            <i>{icon}</i><b>{t}</b><span>{d}</span>
          </Link>
        ))}
      </div>
    </>
  )
}
