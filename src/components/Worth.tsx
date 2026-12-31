import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, Stat } from './ui'
import { useStore } from '../lib/store'
import { balances, inr, monthsDiff, today } from '../lib/utils'

type Kind = 'cash' | 'fd' | 'rd' | 'dep' | 'inv' | 'loan'
interface Ent { kind: Kind; amount: number; bankId: string; userId: string; accountId: string; label: string; to: string }
const COLS: [Kind, string][] = [['cash', 'Savings / current'], ['fd', 'FD'], ['rd', 'RD'], ['dep', 'PPF / bonds / policies'], ['inv', 'Investments'], ['loan', 'Loans / cards']]
const VIEWS = ['Bank', 'Person', 'Account', 'Loans & links'] as const

export default function Worth() {
  const { data, members } = useStore()
  const [view, setView] = useState<(typeof VIEWS)[number]>('Bank')
  const [open, setOpen] = useState('')
  const nav = useNavigate()
  const [kindF, setKindF] = useState<Kind | ''>('')
  const bal = balances(data.accounts, data.txns)

  const ents = useMemo(() => {
    const out: Ent[] = []
    const t0 = today()
    data.accounts.filter(a => !a.balHidden && !data.deposits.some(d => d.fdAccountId === a.id)).forEach(a => {
      const b = bal.get(a.id) ?? 0
      const kind: Kind = a.type === 'loan' || a.type === 'credit_card' ? 'loan' : a.type === 'investment' ? 'inv' : 'cash'
      out.push({ kind, amount: kind === 'loan' ? Math.abs(b) : b, bankId: a.bankId, userId: a.userId, accountId: a.id, label: `${a.name} (${a.type})`, to: '/accounts/' + a.id })
    })
    data.deposits.filter(d => (d.status ?? 'active') === 'active').forEach(d => {
      const amt = d.kind === 'RD' ? d.monthly * (monthsDiff(d.startDate, t0) + 1) : d.principal
      out.push({ kind: d.kind === 'FD' ? 'fd' : d.kind === 'RD' ? 'rd' : 'dep', amount: amt, bankId: d.bankId, userId: d.userId, accountId: d.accountId ?? '', label: `${d.name} (${d.kind} ${d.rate}%)`, to: '/deposits' })
    })
    data.investments.filter(i => (i.status ?? 'active') === 'active').forEach(i =>
      out.push({ kind: 'inv', amount: i.current, bankId: '', userId: i.userId, accountId: i.accountId ?? '', label: `${i.name} (${i.instrument})`, to: '/investments' }))
    data.emis.filter(e => e.paid < e.tenure).forEach(e =>
      out.push({ kind: 'loan', amount: 0, bankId: data.accounts.find(a => a.id === e.accountId)?.bankId ?? '', userId: e.userId, accountId: e.accountId, label: `EMI ${e.title}: ${inr(e.monthly)}/mo, ${e.tenure - e.paid} left (${inr((e.tenure - e.paid) * e.monthly)})`, to: '/bills' }))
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

  const assets = COLS.reduce((t, [k]) => k === 'loan' ? t : t + sum(all, k), 0)
  const debts = sum(all, 'loan')
  const list = [...groups].filter(([, g]) => !kindF || g.ents.some(e => e.kind === kindF)).sort((a, b) => net(b[1].ents) - net(a[1].ents))
  const bankLink = (k: string) => view === 'Bank' && k ? '/banks/' + k : view === 'Account' && k !== 'x' ? '/accounts/' + k : view === 'Loans & links' ? '/accounts/' + k : ''
  const max = Math.max(1, ...list.map(([, g]) => Math.abs(net(g.ents))))

  return (
    <Card title="Worth explorer" actions={
      <div className="seg">{VIEWS.map(v => <button key={v} className={view === v ? 'on' : ''} onClick={() => { setView(v); setOpen('') }}>{v === 'Loans & links' ? 'Loans' : v}</button>)}</div>}>
      <div className="stats">
        <Stat label="Assets" value={inr(assets)} />
        <Stat tone="bad" label="Loans & cards" value={inr(debts)} active={kindF === 'loan'} onClick={() => setKindF(kindF === 'loan' ? '' : 'loan')} />
        <Stat tone={assets - debts >= 0 ? 'good' : 'bad'} label="Net worth" value={inr(assets - debts)} onClick={() => setKindF('')} />
      </div>
      <div className="chips" style={{ margin: '.6rem 0' }}>
        <button className={`chip link ${kindF === '' ? 'on' : ''}`} onClick={() => setKindF('')}>All</button>
        {COLS.map(([k, l]) => <button key={k} className={`chip link ${kindF === k ? 'on' : ''}`} onClick={() => setKindF(kindF === k ? '' : k)}>{l} · {inr(sum(all, k))}</button>)}
      </div>
      <div className="worth-grid">
        {list.map(([k, g]) => {
          const n = net(g.ents), isOpen = open === k
          const shownEnts = g.ents.filter(e => !kindF || e.kind === kindF)
          return (
            <div key={k} className={`worth-card ${isOpen ? 'open' : ''}`}>
              <button className="worth-head" onClick={() => setOpen(isOpen ? '' : k)}>
                <span className="wname">{isOpen ? '▾' : '▸'} {g.name}</span>
                <b className={n >= 0 ? 'good' : 'bad'}>{inr(n)}</b>
                <span className="wbar"><i className={n >= 0 ? 'pos' : 'neg'} style={{ width: `${Math.max(3, Math.round(Math.abs(n) / max * 100))}%` }} /></span>
                <span className="muted">{g.ents.length} items{COLS.map(([c, l]) => sum(g.ents, c) ? ` · ${l.split(' ')[0]} ${inr(sum(g.ents, c))}` : '').join('')}</span>
              </button>
              {isOpen && <div className="worth-items">
                {bankLink(k) && <button className="link" onClick={() => nav(bankLink(k))}>Open {g.name.split(' — ')[0]} →</button>}
                {shownEnts.map((e, i) => (
                  <button key={i} className="worth-item" onClick={() => nav(e.to)}>
                    <span>{e.label}<small className="muted">{view !== 'Person' ? ` · ${userName(e.userId)}` : ''}{view !== 'Bank' && e.bankId ? ` · ${bankName(e.bankId)}` : ''}</small></span>
                    <b className={e.kind === 'loan' ? 'bad' : ''}>{e.kind === 'loan' ? '−' : ''}{e.amount ? inr(e.amount) : '—'}</b>
                  </button>))}
              </div>}
            </div>)
        })}
        {!list.length && <p className="muted">Nothing to show for this filter.</p>}
      </div>
      <p className="muted">Tap a card to expand, tap an item to open it. Loans are subtracted from net worth. FD/RD/PPF show amount invested; investments show current value.</p>
    </Card>
  )
}
