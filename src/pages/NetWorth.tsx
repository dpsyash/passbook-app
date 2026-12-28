import { Card } from '../components/ui'
import { useStore } from '../lib/store'
import { isFlow, balances, inr } from '../lib/utils'

const debt = (t: string) => t === 'loan' || t === 'credit_card'

export default function NetWorth() {
  const { data, members } = useStore()
  const bal = balances(data.accounts, data.txns)
  const now = new Date()
  const rows = members.map(m => {
    const accs = data.accounts.filter(a => a.userId === m.uid && !data.deposits.some(d => d.fdAccountId === a.id))
    const cash = accs.filter(a => !debt(a.type)).reduce((s, a) => s + (bal.get(a.id) ?? 0), 0)
    const loans = accs.filter(a => debt(a.type)).reduce((s, a) => s + Math.abs(bal.get(a.id) ?? 0), 0)
    const inv = data.investments.filter(i => i.userId === m.uid && (i.status ?? 'active') === 'active')
    const invested = inv.reduce((s, i) => s + i.invested, 0)
    const invValue = inv.reduce((s, i) => s + i.current, 0)
    const deps = data.deposits.filter(d => d.userId === m.uid && (d.status ?? 'active') === 'active')
    const depPut = deps.reduce((s, d) => {
      if (d.kind !== 'RD') return s + d.principal
      const st = new Date(d.startDate)
      return s + d.monthly * (Math.max(0, (now.getFullYear() - st.getFullYear()) * 12 + now.getMonth() - st.getMonth()) + 1)
    }, 0)
    const emiLeft = data.emis.filter(e => e.userId === m.uid).reduce((s, e) => s + Math.max(0, e.tenure - e.paid) * e.monthly, 0)
    const tx = data.txns.filter(t => t.userId === m.uid && isFlow(t))
    const sum = (f: (t: (typeof tx)[number]) => boolean) => tx.filter(f).reduce((s, t) => s + t.amount, 0)
    const income = sum(t => t.direction === 'in' && t.type === 'income')
    const expenses = sum(t => t.direction === 'out' && (t.type === 'expense' || t.type === 'bill'))
    const emiPaid = sum(t => t.type === 'emi')
    const gross = cash + invValue + depPut
    const liabilities = loans + emiLeft
    return { m, cash, invested: invested + depPut, invValue: invValue + depPut, gross, liabilities, net: gross - liabilities, income, expenses, emiPaid, emiLeft }
  })
  const T = (k: 'gross' | 'liabilities' | 'net' | 'invested' | 'expenses' | 'income') => rows.reduce((s, r) => s + r[k], 0)
  return (
    <>
      <div className="stats">
        <div className="stat"><span>Family gross assets</span><b>{inr(T('gross'))}</b></div>
        <div className="stat bad"><span>Liabilities (loans + EMIs left)</span><b>{inr(T('liabilities'))}</b></div>
        <div className={`stat ${T('net') >= 0 ? 'good' : 'bad'}`}><span>Family net worth</span><b>{inr(T('net'))}</b></div>
        <div className="stat"><span>Total invested</span><b>{inr(T('invested'))}</b></div>
      </div>
      <Card title="Net worth by person">
        <div className="members">{rows.map(r => (
          <div key={r.m.uid} className="member"><div className="who">
            <b>{r.m.name}</b> {r.m.details?.relation && <span className="chip">{r.m.details.relation}</span>}
            <dl>
              <dt>Cash in accounts</dt><dd>{inr(r.cash)}</dd>
              <dt>Invested</dt><dd>{inr(r.invested)}</dd>
              <dt>Investments value</dt><dd>{inr(r.invValue)}</dd>
              <dt><b>Gross assets</b></dt><dd><b>{inr(r.gross)}</b></dd>
              <dt>Loans / cards</dt><dd>{inr(r.liabilities - r.emiLeft)}</dd>
              <dt>EMIs remaining</dt><dd>{inr(r.emiLeft)}</dd>
              <dt><b>Net worth</b></dt><dd className={r.net >= 0 ? 'good' : 'bad'}><b>{inr(r.net)}</b></dd>
              <dt>Income (all time)</dt><dd>{inr(r.income)}</dd>
              <dt>Expenses &amp; bills</dt><dd>{inr(r.expenses)}</dd>
              <dt>EMIs paid</dt><dd>{inr(r.emiPaid)}</dd>
              <dt>Savings rate</dt><dd>{r.income ? Math.round(((r.income - r.expenses - r.emiPaid) / r.income) * 100) + '%' : '—'}</dd>
            </dl></div></div>))}</div>
        <p className="muted">Gross = account balances + investments + FD/RD. Net = gross − loans/cards − remaining EMIs. Loan accounts and EMIs may overlap if you track both; keep one.</p>
      </Card>
    </>
  )
}
