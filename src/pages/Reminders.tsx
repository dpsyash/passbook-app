import { Card } from '../components/ui'
import { useStore } from '../lib/store'
import { inr, nameOf, nextDueOf } from '../lib/utils'

interface Item { date: Date; kind: string; title: string; who: string; amount: number; auto: boolean }

export default function Reminders() {
  const { data, members } = useStore()
  const now = new Date(); now.setHours(0, 0, 0, 0)
  const items: Item[] = []

  data.emis.filter(e => e.paid < e.tenure && (e.status ?? 'active') === 'active').forEach(e => {
    if (e.snooze && new Date(e.snooze) > now) return
    const d = new Date(nextDueOf(e) + 'T00:00:00')
    items.push({ date: d, kind: 'EMI / bill due', title: e.title, who: nameOf.user(members, e.userId), amount: e.monthly, auto: !!e.auto })
  })
  data.deposits.filter(x => (x.status ?? 'active') === 'active').forEach(x => {
    items.push({ date: new Date(x.maturityDate), kind: 'Maturity', title: `${x.kind}: ${x.name}`, who: nameOf.user(members, x.userId), amount: x.maturityAmount, auto: x.autoPay })
    if (x.kind === 'RD' && new Date(x.maturityDate) >= now) {
      const d = new Date(now.getFullYear(), now.getMonth(), new Date(x.startDate).getDate())
      if (d < now) d.setMonth(d.getMonth() + 1)
      items.push({ date: d, kind: 'RD instalment', title: x.name, who: nameOf.user(members, x.userId), amount: x.monthly, auto: x.autoPay })
    }
  })
  items.sort((a, b) => a.date.getTime() - b.date.getTime())
  const days = (d: Date) => Math.round((d.getTime() - now.getTime()) / 864e5)
  const groups: [string, Item[]][] = [
    ['Overdue / matured', items.filter(i => days(i.date) < 0)],
    ['Next 7 days', items.filter(i => days(i.date) >= 0 && days(i.date) <= 7)],
    ['Next 30 days', items.filter(i => days(i.date) > 7 && days(i.date) <= 30)],
    ['Later', items.filter(i => days(i.date) > 30)],
  ]

  return (
    <>
      {groups.map(([title, list]) => (
        <Card key={title} title={`${title} (${list.length})`}>
          {list.length === 0 ? <p className="muted">Nothing here.</p> : (
            <div className="scroll"><table>
              <thead><tr><th>Date</th><th>In</th><th>Type</th><th>Item</th><th>Person</th><th>Auto-pay</th><th className="num">Amount</th></tr></thead>
              <tbody>{list.map((i, k) => (
                <tr key={k}><td>{i.date.toISOString().slice(0, 10)}</td><td className={days(i.date) <= 7 ? 'bad' : ''}>{days(i.date)}d</td>
                  <td>{i.kind}</td><td>{i.title}</td><td>{i.who}</td><td>{i.auto ? 'Yes' : 'No'}</td><td className="num">{inr(i.amount)}</td></tr>))}</tbody>
            </table></div>)}
        </Card>))}
    </>
  )
}
