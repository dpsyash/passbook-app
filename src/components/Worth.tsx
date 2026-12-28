import { Fragment, useMemo, useState } from 'react'
import { Card } from './ui'
import { useStore } from '../lib/store'
import { balances, inr, monthsDiff, today } from '../lib/utils'

type Kind = 'cash' | 'fd' | 'rd' | 'dep' | 'inv' | 'loan'
interface Ent { kind: Kind; amount: number; bankId: string; userId: string; accountId: string; label: string }
const COLS: [Kind, string][] = [['cash', 'Savings / current'], ['fd', 'FD'], ['rd', 'RD'], ['dep', 'PPF / other'], ['inv', 'Investments'], ['loan', 'Loans / cards']]
const VIEWS = ['Bank', 'Person', 'Account', 'Loans & links'] as const

export default function Worth() {
  const { data, members } = useStore()
  const [view, setView] = useState<(typeof VIEWS)[number]>('Bank')
  const [open, setOpen] = useState('')
  const bal = balances(data.accounts, data.txns)

  const ents = useMemo(() => {
    const out: Ent[] = []
    const t0 = today()
    data.accounts.filter(a => !data.deposits.some(d => d.fdAccountId === a.id)).forEach(a => {
      const b = bal.get(a.id) ?? 0
      const kind: Kind = a.type === 'loan' || a.type === 'credit_card' ? 'loan' : a.type === 'investment' ? 'inv' : 'cash'
      out.push({ kind, amount: kind === 'loan' ? Math.abs(b) : b, bankId: a.bankId, userId: a.userId, accountId: a.id, label: `${a.name} (${a.type})` })
    })
    data.deposits.filter(d => (d.status ?? 'active') === 'active').forEach(d => {
      const amt = d.kind === 'RD' ? d.monthly * (monthsDiff(d.startDate, t0) + 1) : d.principal
      out.push({ kind: d.kind === 'FD' ? 'fd' : d.kind === 'RD' ? 'rd' : 'dep', amount: amt, bankId: d.bankId, userId: d.userId, accountId: d.accountId ?? '', label: `${d.name} (${d.kind} ${d.rate}%)` })
    })
    data.investments.filter(i => (i.status ?? 'active') === 'active').forEach(i =>
      out.push({ kind: 'inv', amount: i.current, bankId: '', userId: i.userId, accountId: i.accountId ?? '', label: `${i.name} (${i.instrument})` }))
    data.emis.filter(e => e.paid < e.tenure).forEach(e =>
      out.push({ kind: 'loan', amount: 0, bankId: data.accounts.find(a => a.id === e.accountId)?.bankId ?? '', userId: e.userId, accountId: e.accountId, label: `EMI ${e.title}: ${inr(e.monthly)}/mo, ${e.tenure - e.paid} left (${inr((e.tenure - e.paid) * e.monthly)})` }))
    return out
  }, [data, bal])

  const bankName = (id: string) => data.banks.find(b => b.id === id)?.name ?? (id ? 'Unknown' : 'No bank (investments)')
  const userName = (id: string) => members.find(m => m.uid === id)?.name ?? 'Unknown'
  const acc = (id: string) => data.accounts.find(a => a.id === id)

  const groups = useMemo(() => {
    const m = new Map<string, { name: string; ents: Ent[] }>()
    const add = (k: string, name: string, e: Ent) => { const g = m.get(k) ?? { name, ents: [] }; g.ents.push(e); m.set(k, g) }
    if (view === 'Loans & links') {
      data.accounts.filter(a => a.type === 'loan' || a.type === 'credit_card').forEach(l => {
        ents.filter(e => e.accountId === l.id).forEach(e => add(l.id, `${l.name} — ${bankName(l.bankId)}`, e))
        ;(l.linked ?? []).forEach(id => ents.filter(e => e.accountId === id && e.kind !== 'loan').forEach(e => add(l.id, `${l.name} — ${bankName(l.bankId)}`, e)))
        if (!m.has(l.id)) m.set(l.id, { name: `${l.name} — ${bankName(l.bankId)}`, ents: [] })
      })
      return m
    }
    ents.forEach(e => {
      if (view === 'Bank') add(e.bankId, bankName(e.bankId), e)
      else if (view === 'Person') add(e.userId, userName(e.userId), e)
      else add(e.accountId || 'x', acc(e.accountId)?.name ?? 'Not linked to an account', e)
    })
    return m
  }, [ents, view, data, members])

  const sum = (es: Ent[], k: Kind) => es.filter(e => e.kind === k).reduce((s, e) => s + e.amount, 0)
  const net = (es: Ent[]) => COLS.reduce((s, [k]) => s + (k === 'loan' ? -sum(es, k) : sum(es, k)), 0)
  const all = [...groups.values()].flatMap(g => g.ents)

  return (
    <Card title="Worth explorer — banks, people, accounts, loans" actions={
      <div className="seg">{VIEWS.map(v => <button key={v} className={view === v ? 'on' : ''} onClick={() => { setView(v); setOpen('') }}>{v}</button>)}</div>}>
      <div className="scroll"><table>
        <thead><tr><th>{view === 'Loans & links' ? 'Loan / card (+ linked accounts)' : view}</th>{COLS.map(([k, l]) => <th key={k} className={`num ${k === 'loan' ? 'bad' : ''}`}>{l}</th>)}<th className="num">Net worth</th></tr></thead>
        <tbody>{[...groups].sort((a, b) => net(b[1].ents) - net(a[1].ents)).map(([k, g]) => (
          <Fragment key={k}>
            <tr style={{ cursor: 'pointer' }} onClick={() => setOpen(open === k ? '' : k)}>
              <td><b>{open === k ? '▾' : '▸'} {g.name}</b></td>
              {COLS.map(([c]) => <td key={c} className={`num ${c === 'loan' ? 'bad' : ''}`}>{inr(sum(g.ents, c))}</td>)}
              <td className={`num ${net(g.ents) >= 0 ? 'good' : 'bad'}`}><b>{inr(net(g.ents))}</b></td>
            </tr>
            {open === k && g.ents.map((e, i) => (
              <tr key={i} className="muted"><td style={{ paddingLeft: '2rem' }}>{e.label}{view !== 'Person' && ` · ${userName(e.userId)}`}{view !== 'Bank' && e.bankId && ` · ${bankName(e.bankId)}`}</td>
                {COLS.map(([c]) => <td key={c} className="num">{e.kind === c && e.amount ? inr(e.amount) : ''}</td>)}<td /></tr>))}
          </Fragment>))}
          <tr><td><b>Total</b></td>{COLS.map(([c]) => <td key={c} className="num"><b>{inr(sum(all, c))}</b></td>)}<td className="num"><b>{inr(net(all))}</b></td></tr>
        </tbody>
      </table></div>
      <p className="muted">Click a row to drill down. Loans are kept in their own column and subtracted from net worth. FD/RD/PPF show amount invested; investments show current value. Link deposits and EMIs to an account to see them under it.</p>
    </Card>
  )
}
