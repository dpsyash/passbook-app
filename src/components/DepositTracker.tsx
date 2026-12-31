import { Link } from 'react-router-dom'
import { Card, Stat } from './ui'
import { Deposit } from '../lib/types'
import { inr, monthsDiff, nameOf, today } from '../lib/utils'
import { useStore } from '../lib/store'

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0)
const invested = (x: Deposit) => (x.kind === 'RD' ? x.monthly * Math.max(0, monthsDiff(x.startDate, today()) + 1) : x.principal)

/** Returns tracking for FD / RD / bonds / policies: what went in, what came back (interest vs principal), what is still due. */
export default function DepositTracker({ list }: { list: Deposit[] }) {
  const { data, members } = useStore()
  const rows = list.map(x => {
    const paid = (x.payouts ?? []).filter(p => p.paid)
    const pend = (x.payouts ?? []).filter(p => !p.paid).sort((a, b) => a.date.localeCompare(b.date))
    const inv = invested(x)
    const closedGain = !(x.payouts ?? []).length && x.status && x.status !== 'active' ? Math.max(0, (x.closedAmount ?? 0) - inv) : 0
    const interest = sum(paid.map(p => p.interest)) + closedGain
    const principal = sum(paid.map(p => p.principal))
    const dueInt = sum(pend.map(p => p.interest)), duePri = sum(pend.map(p => p.principal))
    const total = interest + principal + dueInt + duePri
    return { x, paid, pend, inv, interest, principal, dueInt, duePri, pct: total ? Math.round(((interest + principal) / total) * 100) : 0 }
  })
  const all = rows.flatMap(r => r.paid.map(p => ({ ...p, name: r.x.name, kind: r.x.kind }))).sort((a, b) => (b.paid ?? '').localeCompare(a.paid ?? ''))
  return (
    <>
      <div className="stats">
        <Stat label="Invested" value={inr(sum(rows.map(r => r.inv)))} />
        <Stat label="Interest received" value={inr(sum(rows.map(r => r.interest)))} tone="good" />
        <Stat label="Principal returned" value={inr(sum(rows.map(r => r.principal)))} />
        <Stat label="Interest still due" value={inr(sum(rows.map(r => r.dueInt)))} tone="good" />
        <Stat label="Principal still due" value={inr(sum(rows.map(r => r.duePri)))} />
      </div>
      <Card title="Returns tracker">
        <div className="scroll"><table>
          <thead><tr><th>Name</th><th>Person</th><th className="num">Invested</th><th className="num">Interest received</th><th className="num">Principal back</th><th className="num">Still due</th><th>Next payout</th><th>Matures</th><th>Progress</th><th /></tr></thead>
          <tbody>{rows.map(({ x, pend, inv, interest, principal, dueInt, duePri, pct }) => (
            <tr key={x.id}><td>{x.name}<div className="muted">{x.kind} · {x.rate}%</div></td><td>{nameOf.user(members, x.userId)}</td>
              <td className="num">{inr(inv)}</td><td className="num ok">{inr(interest)}</td><td className="num">{inr(principal)}</td>
              <td className="num">{inr(dueInt + duePri)}</td>
              <td className={pend[0] && pend[0].date < today() ? 'bad' : ''}>{pend[0] ? `${pend[0].date} · ${inr(pend[0].interest + pend[0].principal)}${pend[0].date < today() ? ' (overdue)' : ''}` : '—'}</td>
              <td>{x.maturityDate}</td>
              <td style={{ minWidth: 90 }}><div style={{ background: 'var(--surface2)', borderRadius: 6, height: 8 }}><div style={{ width: `${pct}%`, background: 'var(--brand)', height: 8, borderRadius: 6 }} /></div><span className="muted">{pct}%</span></td>
              <td>{(x.fdAccountId || x.accountId) && <Link className="link" to={`/accounts/${x.fdAccountId || x.accountId}`}>View details ↗</Link>}</td></tr>))}
            {!rows.length && <tr><td colSpan={10} className="muted">Nothing to track yet.</td></tr>}</tbody>
        </table></div>
      </Card>
      <Card title={`Received so far (${all.length})`}>
        <div className="scroll"><table>
          <thead><tr><th>Received on</th><th>Name</th><th>Kind</th><th className="num">Interest</th><th className="num">Principal</th></tr></thead>
          <tbody>{all.map(p => <tr key={p.id}><td>{p.paid}</td><td>{p.name}</td><td>{p.kind}</td><td className="num ok">{inr(p.interest)}</td><td className="num">{inr(p.principal)}</td></tr>)}
            {!all.length && <tr><td colSpan={5} className="muted">No payouts received yet.</td></tr>}</tbody>
        </table></div>
      </Card>
      {void data}
    </>
  )
}
