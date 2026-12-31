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
  const fyOf = (m: string) => +m.slice(0, 4) - (+m.slice(5) < 4 ? 1 : 0)
  const career = new Map<string, Map<string, Map<number, typeof slips>>>()
  slips.forEach(x => {
    const k = `${x.userId}|${x.employer || 'Unnamed company'}`
    const roles = career.get(k) ?? new Map(); career.set(k, roles)
    const yrs = roles.get(x.role || '—') ?? new Map(); roles.set(x.role || '—', yrs)
    yrs.set(fyOf(x.month), [...(yrs.get(fyOf(x.month)) ?? []), x])
  })
  const span = (l: typeof slips) => { const m = l.map(x => x.month).sort(); return [m[0], m[m.length - 1]] }
  const comps = [...career.entries()].map(([k, roles]) => ({ k, all: [...roles.values()].flatMap(y => [...y.values()].flat()), roles })).sort((a, b) => span(b.all)[1].localeCompare(span(a.all)[1]))
  return (
    <>
    <Card title="💼 Payroll & CTC">
      {!rows.length ? <p className="muted">No salary slips yet. Add one under Payroll below to track CTC, EPF, NPS and the account it is credited to.</p> :
        <div className="tablewrap"><table className="stbl"><thead><tr>{!uid && <th>Person</th>}<th>Latest slip</th><th className="num">Monthly CTC</th><th className="num">Take-home</th><th>Credited to</th></tr></thead><tbody>
          {rows.map(x => { const a = data.accounts.find(y => y.id === x.accountId); return (
            <tr key={x.userId}>{!uid && <td>{members.find(m => m.uid === x.userId)?.name ?? '—'}</td>}<td>{mlabel(x.month)}{x.employer && <div className="muted small">{x.employer}</div>}</td>
              <td className="num">{inr(ctcOf(x))}</td><td className="num"><b>{inr(x.net)}</b></td>
              <td>{a ? <Link className="link" to={`/accounts/${a.id}`}>{accLabel(a, data.banks)}</Link> : <span className="muted">not logged</span>}</td></tr>) })}
        </tbody></table></div>}
    </Card>
    {comps.length > 0 && <Card title="🏢 Career: company → role → year">
      {comps.map(c => { const [a, b] = span(c.all); const who = members.find(m => m.uid === c.k.split('|')[0])?.name; return (
        <div key={c.k} style={{ marginBottom: 14 }}>
          <b>{c.k.split('|')[1]}</b> <span className="muted small">{!uid && who ? who + ' · ' : ''}{mlabel(a)} → {mlabel(b)} · {c.all.length} slips</span>
          <div className="tablewrap"><table className="stbl"><thead><tr><th>Role</th><th>Year</th><th className="num">Months</th><th className="num">Monthly CTC</th><th className="num">Annual CTC</th><th className="num">Take-home</th></tr></thead><tbody>
            {[...c.roles.entries()].flatMap(([role, yrs]) => [...yrs.entries()].sort((x, y) => y[0] - x[0]).map(([fy, l]) => {
              const ctc = l.reduce((t, x) => t + ctcOf(x), 0)
              return <tr key={role + fy}><td>{role}</td><td>FY {fy}-{String(fy + 1).slice(2)}</td><td className="num">{l.length}</td><td className="num">{inr(Math.round(ctc / l.length))}</td><td className="num"><b>{inr(ctc)}</b></td><td className="num">{inr(l.reduce((t, x) => t + x.net, 0))}</td></tr>
            }))}
          </tbody></table></div>
        </div>) })}
    </Card>}
    </>
  )
}
