import { useCategories } from '../lib/categories'
import { ReactNode, useState } from 'react'
import Passbook from './Passbook'
import Transactions from './Transactions'
import Calendar from './Calendar'
import Deposits from './Deposits'
import Emis from './Emis'
import Expenses from './Expenses'
import Income from './Income'
import Investments from './Investments'
import WealthMap from '../components/WealthMap'
import Payments from './Payments'
import RecurringPlans from '../components/Recurring'

function Tabbed({ tabs }: { tabs: [string, ReactNode][] }) {
  const [i, setI] = useState(0)
  return (
    <>
      <div className="tabs" style={{ margin: 0 }}>{tabs.map(([l], k) => <button key={l} className={k === i ? 'on' : ''} onClick={() => setI(k)}>{l}</button>)}</div>
      {tabs[i][1]}
    </>
  )
}

export const CashFlow = () => <Tabbed tabs={[['💰 Income', <Income />], ['🧾 Expenses', <Expenses />]]} />
export const Wealth = () => <Tabbed tabs={[['📊 Overview', <WealthMap />], ['🏧 FD / RD', <Deposits />], ['📈 Investments', <Investments />]]} />
const Recurring = () => {
  const cats = useCategories()
  return (
  <>
    <RecurringPlans direction="out" type="expense" categories={cats.list('expense')} title="🔁 Recurring payments — insurance, pocket money, rent, subscriptions" />
    <RecurringPlans direction="in" type="income" categories={cats.list('income')} title="🔁 Recurring income — salary, rent received" />
  </>
  )
}
export const Ledger = () => <Tabbed tabs={[['📒 Passbook', <Passbook />], ['🔁 Add & edit transactions', <Transactions />]]} />
export const Bills = () => <Tabbed tabs={[['🗓️ Calendar', <Calendar />], ['📅 EMIs & Bills', <Emis />], ['🔁 Recurring', <Recurring />], ['✅ Payment tracker', <Payments />]]} />
