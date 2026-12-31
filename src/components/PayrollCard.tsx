import { Link } from 'react-router-dom'
import { Card } from './ui'
import { useStore } from '../lib/store'
import { ctcOf } from '../lib/salary'
import { accLabel, inr } from '../lib/utils'

const mlabel = (m: string) => new Date(m + '-01T00:00:00').toLocaleString('en-IN', { month: 'short', year: 'numeric' })

/** Latest payroll for one person (or everyone when uid is empty), with CTC and the account that gets credited. */
export default function PayrollCard({ uid }: { uid?: string }) {
  const { data, members } = useStore()
  const slips = data.salary.filter(x => !uid || x.userId === uid).sort((a, b) => b.month.localeCompare(a.month))
  const latest = new Map<string, (typeof slips)[number]>()
  slips.forEach(x => { if (!latest.has(x.userId)) latest.set(x.userId, x) })
  const rows = [...latest.values()]
  return (
    <Card title="💼 Payroll & CTC" actions={<Link className="link" to="/salary">Open salary & CTC ↗</Link>}>
      {!rows.length ? <p className="muted">No salary slips yet. <Link className="link" to="/salary">Add one</Link> to track CTC, EPF, NPS and the account it is credited to.</p> :
        <div className="tablewrap"><table className="stbl"><thead><tr>{!uid && <th>Person</th>}<th>Latest slip</th><th className="num">Monthly CTC</th><th className="num">Take-home</th><th>Credited to</th></tr></thead><tbody>
          {rows.map(x => { const a = data.accounts.find(y => y.id === x.accountId); return (
            <tr key={x.userId}>{!uid && <td>{members.find(m => m.uid === x.userId)?.name ?? '—'}</td>}<td>{mlabel(x.month)}{x.employer && <div className="muted small">{x.employer}</div>}</td>
              <td className="num">{inr(ctcOf(x))}</td><td className="num"><b>{inr(x.net)}</b></td>
              <td>{a ? <Link className="link" to={`/accounts/${a.id}`}>{accLabel(a, data.banks)}</Link> : <span className="muted">not logged</span>}</td></tr>) })}
        </tbody></table></div>}
    </Card>
  )
}
