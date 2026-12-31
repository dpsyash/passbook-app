import { FormEvent, useEffect, useState } from 'react'
import { NavLink, useNavigate, useSearchParams } from 'react-router-dom'
import { FlowPanel, LoanPanel, Projection } from '../components/AccountInfo'
import CardsTab from '../components/CardsTab'
import { Card, Stat, DateInput } from '../components/ui'
import Worth from '../components/Worth'
import { useAuth } from '../lib/auth'
import { loansUnder, loanHasParent } from '../lib/utils'
import { checkIntegrity } from '../lib/integrity'
import { getState, setShowArchived, adjustBalance, backfillEmi, withRevision, handover, newId, repairData, linkDepositsToSavings, orphanDeposits, remove, setSharing, upsert, upsertTxn, useAccess, useStore, isAdmin, unlockOf } from '../lib/store'
import { AccessRequests } from '../components/AccessRequests'
import { Access, Account, ACCOUNT_TYPES, Emi } from '../lib/types'
import { accLabel, addMonths, balances, byTxnDate, emiFor, monthsToClear, monthInterest, nextDueOf, monthsDiff, inr, nameOf, today } from '../lib/utils'

export default function Accounts() {
  const { data, members, showArchived } = useStore()
  const { me } = useAuth()
  const can = useAccess()
  const [sel, setSel] = useState('')
  const nav = useNavigate()
  const detail = ''
  const setDetail = (i: string) => { if (i) nav('/accounts/' + i) }
  const [to, setTo] = useState('')
  const [moveTxns, setMoveTxns] = useState(true)
  const [bank, setBank] = useState('')
  const [tab, setTab] = useState<'map' | 'banks' | 'accounts' | 'cards' | 'worth'>(() => { const t = new URLSearchParams(window.location.hash.split('?')[1] || '').get('tab'); return t === 'cards' || t === 'banks' || t === 'accounts' || t === 'worth' ? t : 'map' })
  const [form, setForm] = useState(false)
  const bankSel = ''
  const [sp, setSp] = useSearchParams()
  const setBankSel = (i: string) => { if (i) nav('/banks/' + i) }
  const [fp, setFp] = useState(''), [fb, setFb] = useState(''), [ft, setFt] = useState(''), [fq, setFq] = useState('')
  const [edBank, setEdBank] = useState<{ id: string; name: string } | null>(null)
  const blank = (): Account => ({ id: newId(), userId: me?.uid ?? '', bankId: data.banks[0]?.id ?? '', name: '', type: 'savings', last4: '', opening: 0, openedOn: today() })
  const [a, setA] = useState<Account>(blank())
  const [ln, setLn] = useState({ principal: '', tenure: '60', first: '', payFrom: '', emi: '' })
  const acc = data.accounts.find(x => x.id === sel)
  const bal = balances(data.accounts, data.txns)
  const orphanCount = orphanDeposits(data).length
  useEffect(() => { if (orphanCount) linkDepositsToSavings() }, [orphanCount])

  function addBank(e: FormEvent) {
    e.preventDefault()
    if (!bank.trim()) return
    if (data.banks.some(b => b.name.toLowerCase() === bank.trim().toLowerCase())) { alert('That bank already exists.'); return }
    upsert('banks', { id: newId(), name: bank.trim() })
    setBank('')
  }
  function saveAccount(e: FormEvent) {
    e.preventDefault()
    const old = data.accounts.find(x => x.id === a.id)
    const next = { ...a, bankId: a.bankId || data.banks[0]?.id || '' }
    const isNew = !old
    if (next.type === 'savings' && (isNew || old.bankId !== next.bankId || old.userId !== next.userId || old.type !== next.type)) {
      const dup = getState().data.accounts.find(x => x.id !== next.id && x.type === 'savings' && x.bankId === next.bankId && x.userId === next.userId && !x.closedOn && !x.archivedOn)
      if (dup) { alert(`${nameOf.user(members, next.userId)} already has a savings account in ${nameOf.bank(data.banks, next.bankId)}: "${dup.name}"${dup.last4 ? ' ••' + dup.last4 : ''}. Use that one instead of creating another.`); return }
    }
    const label = { savings: 'Savings', current: 'Current', credit_card: 'Credit card', loan: 'Loan', investment: 'Investment' }[next.type]
    if (!next.name.trim()) {
      const base = `${label}${next.last4 ? ' ••' + next.last4 : ''}`
      const same = data.accounts.filter(x => x.id !== next.id && x.bankId === next.bankId && x.userId === next.userId && x.name.startsWith(base)).length
      next.name = same ? `${base} #${same + 1}` : base
    }
    const loanP = Number(ln.principal)
    const newLoan = isNew && next.type === 'loan' && loanP > 0
    if (newLoan) next.opening = -loanP
    if (old) {
      const fields: [string, keyof Account][] = [['Name', 'name'], ['Account no.', 'accountNo'], ['Last 4', 'last4'], ['Opening balance', 'opening'], ['Opened on', 'openedOn'], ['Interest %', 'rate'], ['Type', 'type'], ['Bank', 'bankId'], ['Note', 'note']]
      const ch = fields.filter(([, k]) => String(old[k] ?? '') !== String(next[k] ?? '')).map(([f, k]) => ({
        date: today(), field: f, from: String(k === 'bankId' ? nameOf.bank(data.banks, String(old[k])) : old[k] ?? ''), to: String(k === 'bankId' ? nameOf.bank(data.banks, String(next[k])) : next[k] ?? ''),
      }))
      next.log = [...(old.log ?? []), ...ch]
    }
    if (newLoan) {
      const first = ln.first || addDays1(next.openedOn || today()), rate = next.rate ?? 0
      const monthly = Number(ln.emi) > 0 ? Number(ln.emi) : Math.round(emiFor(loanP, rate, Math.max(1, Number(ln.tenure) || 1)))
      const n = Math.max(1, Math.ceil(monthsToClear(loanP, rate, monthly)) || 1)
      let past = 0
      while (past < n && addMonths(first, past) <= today()) past++
      next.linked = Array.from(new Set([...(next.linked ?? []), ...(ln.payFrom ? [ln.payFrom] : [])]))
      const emi: Emi = { id: newId(), userId: next.userId, accountId: ln.payFrom, loanAccountId: next.id, title: next.name, principal: loanP, rate: next.rate ?? 0, tenure: n, monthly, dueDay: Number(first.slice(8, 10)) || 5, billDate: first, freq: 'monthly', startDate: first, paid: past, auto: !!ln.payFrom }
      upsert('emis', withRevision(null, emi, 'opening', next.openedOn || today()))
      upsert('accounts', next)
      if (past) backfillEmi(emi, next, loanP, past)
      setLn({ principal: '', tenure: '60', first: '', payFrom: '', emi: '' })
    }
    upsert('accounts', next)
    if (old && old.userId !== a.userId && owns(old) && window.confirm(`Move ${a.name || 'this account'} and its transactions to ${nameOf.user(members, a.userId)}?`)) handover(a.id, a.userId, true)
    setA(blank()); setForm(false)
  }

  useEffect(() => {
    const nl = sp.get('newloan'); const sv = data.accounts.find(x => x.id === nl)
    if (sv) { openForm(undefined, { type: 'loan', userId: sv.userId, linked: [sv.id] }); setLn(v => ({ ...v, payFrom: sv.id })); setSp({}, { replace: true }) }
  }, [sp, data.accounts.length])
  useEffect(() => { const nb = sp.get('newbank'); if (nb && data.banks.some(x => x.id === nb)) { openForm(undefined, { bankId: nb }); setSp({}, { replace: true }) } }, [sp, data.banks.length])
  const addDays1 = (d: string) => addMonths(d, 1)
  useEffect(() => { if (sp.get('new')) { setSp({}, { replace: true }); openForm(undefined, { userId: sp.get('owner') || me?.uid || '' }) } }, [])
  const openForm = (x?: Account, pre?: Partial<Account>) => { setA(x ?? { ...blank(), ...pre }); setForm(true); setTab(t => (t === 'banks' ? 'accounts' : t)); setTimeout(() => document.getElementById('acc-form')?.scrollIntoView({ behavior: 'smooth' }), 50) }
  const editable = (x: Account) => can(x.id) === 'edit'
  const owns = (x: Account) => x.userId === me?.uid || me?.role === 'admin'
  const hasTxns = (x: Account) => data.txns.some(t => t.accountId === x.id)
  const closeAcc = (x: Account) => {
    const b = bal.get(x.id) ?? 0
    if (window.confirm(`Close ${x.name}?${b ? ` It still shows a balance of ${inr(b)}.` : ''}\nAll transactions, passbook and history are kept; it just stops accepting new entries.`))
      upsert('accounts', { ...x, closedOn: today(), log: [...(x.log ?? []), { date: today(), field: 'Account closed', from: '', to: inr(b) }] })
  }
  const reopenAcc = (x: Account) => upsert('accounts', { ...x, closedOn: undefined, log: [...(x.log ?? []), { date: today(), field: 'Account reopened', from: '', to: '' }] })
  const delAcc = (x: Account) => hasTxns(x) ? closeAcc(x) : window.confirm(`Delete ${x.name}? It has no transactions.`) && remove('accounts', x.id)
  const [showClosed, setShowClosed] = useState(true)
  const net = (list: Account[]) => list.reduce((t, x) => t + (x.type === 'loan' || x.type === 'credit_card' ? -Math.abs(bal.get(x.id) ?? 0) : bal.get(x.id) ?? 0), 0)
  const [openSet, setOpenSet] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem('tree-open') || '[]')) } catch { return new Set() } })
  const tog = (k: string) => (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    const on = e.currentTarget.open
    if (openSet.has(k) === on) return
    const n = new Set(openSet); on ? n.add(k) : n.delete(k)
    setOpenSet(n); localStorage.setItem('tree-open', JSON.stringify([...n]))
  }
  const investedOf = (ids: Set<string>) => data.deposits.filter(d => (d.status ?? 'active') === 'active' && ((d.accountId && ids.has(d.accountId)) || (d.fdAccountId && ids.has(d.fdAccountId)))).reduce((t, d) => t + (d.fdAccountId && bal.has(d.fdAccountId) && (bal.get(d.fdAccountId) ?? 0) > 0 ? bal.get(d.fdAccountId)! : d.kind === 'RD' ? d.monthly : d.principal), 0)
  const sums = (list: Account[]) => { const v = investedOf(new Set(list.map(z => z.id))); return <span className="t-sum"><span title="Balance">{inr(net(list))}</span>{v > 0 && <span className="t-inv" title="Invested in linked deposits"> · 📈 {inr(v)}</span>}</span> }
  const PAL = ['#d4af37', '#2dd4bf', '#7aa2ff', '#e8b4a0', '#a78bfa', '#c9a66b']
  const hue = (k: string) => PAL[[...k].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PAL.length]
  const AccRow = ({ x }: { x: Account }) => {
    const owed = x.type === 'loan' || x.type === 'credit_card', b = bal.get(x.id) ?? 0
    const links = [...(x.linked ?? []), ...data.accounts.filter(y => y.linked?.includes(x.id) && !(x.linked ?? []).includes(y.id)).map(y => y.id)]
    return (
      <div className={`t-acc ty-${x.type} ${x.userId === me?.uid ? 'mine' : 'theirs'}`} style={{ '--bc': hue(x.bankId), ...(x.closedOn ? { opacity: .6 } : {}), ...(x.type !== 'loan' ? { cursor: 'pointer' } : {}) } as React.CSSProperties}
        onClick={x.type !== 'loan' ? e => { const h = (e.target as HTMLElement).closest('button,a,summary,details,input,select'); if (!h || !e.currentTarget.contains(h)) setDetail(x.id) } : undefined}>
        <div className="t-main">
          <button className="link" onClick={() => setDetail(x.id)}><b>{x.name}</b></button>
          <span className={`chip ty-chip ty-${x.type}`}>{x.type}</span>{(() => { const u = unlockOf(x.id); return u ? <span className="chip unlock" title="Unlocked for this session only">🔓 unlocked{u.until ? ` until ${new Date(u.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''} · {u.want && !(u.want.bal && u.want.book) ? (u.want.bal ? 'balance only' : 'passbook only') : 'balance + passbook'}</span> : null })()}{x.userId !== me?.uid && <span className="chip owner-chip">{nameOf.user(members, x.userId)}</span>}{x.closedOn && <span className="chip bad">closed {x.closedOn}</span>}{x.last4 && <span className="muted">••{x.last4}</span>}
          {links.map(i => { const y = data.accounts.find(z => z.id === i); return y ? <button key={i} className="chip link" title="Open linked account" onClick={() => setDetail(y.id)}>↔ {y.name}</button> : null })}
        </div>
        <div className="muted" style={{ fontSize: '.8rem', gridColumn: '1/-1', order: 5 }}>{(() => {
          const e = data.emis.find(z => z.loanAccountId === x.id && (z.status ?? 'active') === 'active')
          const outs = data.emis.filter(z => z.accountId === x.id && (z.status ?? 'active') === 'active' && z.paid < z.tenure)
          const last = data.txns.filter(t => t.accountId === x.id).sort(byTxnDate)[0]
          const parts: string[] = []
          if (x.type === 'loan' && e) parts.push(`EMI ${inr(e.monthly)} from ${nameOf.account(data.accounts, e.accountId)} · next ${nextDueOf(e)} · ${e.paid}/${e.tenure} paid · interest this month ${inr(monthInterest(Math.abs(bal.get(x.id) ?? 0), x.rate ?? e.rate))}`)
          if (outs.length) parts.push(`pays ${outs.length} EMI${outs.length > 1 ? 's' : ''} ${inr(outs.reduce((s, z) => s + z.monthly, 0))}/mo`)
          if (x.rate != null && x.type !== 'loan') parts.push(`${x.rate}% p.a.`)
          if (last) parts.push(`last: ${last.date} ${last.direction === 'in' ? '+' : '−'}${inr(last.amount)} ${last.category || last.type}`)
          return parts.join(' · ')
        })()}</div>
        {(() => {
          const ls = loansUnder(data, x.id)
          if (!ls.length) return null
          return <div className="pb-loans" style={{ gridColumn: '1/-1' }}>{ls.map(l => <button key={l.id} className="chip bad" onClick={() => setDetail(l.id)}>🏛 {l.name} · owes {l.balHidden ? '🔒' : inr(Math.abs(bal.get(l.id) ?? 0))}</button>)}</div>
        })()}
        {(() => {
          const ds = data.deposits.filter(z => z.accountId === x.id && (z.status ?? 'active') === 'active')
          if (!ds.length) return null
          return <details className="deps" style={{ gridColumn: '1/-1', order: 6 }}>
            <summary className="muted">🏦 {ds.length} deposit{ds.length > 1 ? 's' : ''} linked · {[...new Set(ds.map(z => z.kind))].join(' / ')} · {inr(ds.reduce((t, z) => t + (z.kind === 'RD' ? z.monthly : z.principal), 0))}</summary>
            {ds.map(z => <div key={z.id} className="row between" style={{ fontSize: '.85rem', padding: '.15rem 0 .15rem .8rem' }}>
              <span><button className="link" onClick={() => setDetail(z.fdAccountId || x.id)}>{z.name}</button> <span className="chip">{z.kind}</span> <span className="muted">{z.rate}% · matures {z.maturityDate}</span></span>
              <b>{inr(z.kind === 'RD' ? z.monthly : z.principal)}{z.kind === 'RD' ? '/mo' : ''}</b></div>)}
          </details>
        })()}
        {(() => { const v = investedOf(new Set([x.id])); return v > 0 ? <div className="t-inv" title="Invested in linked deposits">📈 invested {inr(v)}</div> : null })()}
        <div className={`t-bal ${owed ? 'bad' : b < 0 ? 'bad' : ''}`}>{x.balHidden ? '🔒 hidden' : <>{owed ? 'owes ' : ''}{inr(owed ? Math.abs(b) : b)}</>}</div>
        <div className="t-act">
          {x.type === 'loan' && <button className="link" onClick={() => setDetail(x.id)}>Open</button>}
          {editable(x) && <button className="link" onClick={() => openForm(x)}>Edit</button>}
          {owns(x) && <button className="link" onClick={() => { setSel(x.id); setTo('') }}>Share</button>}
        </div>
      </div>)
  }
  const known = new Set(members.map(m => m.uid))
  const people = [...members, ...[...new Set(data.accounts.map(x => x.userId))].filter(u => !known.has(u)).map(u => ({ uid: u, name: '⚠ Unknown owner' }))]
  const bankList = [...data.banks, ...[...new Set(data.accounts.map(x => x.bankId))].filter(b => !data.banks.some(z => z.id === b)).map(b => ({ id: b, name: '⚠ Unknown bank', closed: false }))]
  const health = checkIntegrity(data, members)
  const depAccIds = new Set(data.deposits.map(d => d.fdAccountId).filter(Boolean))
  const shown = data.accounts.filter(x => x.type !== 'credit_card' && (ft === 'loan' || !loanHasParent(data, x)) && (ft === 'investment' || !depAccIds.has(x.id)) && (showClosed || !x.closedOn) && (!fp || x.userId === fp) && (!fb || x.bankId === fb) && (!ft || x.type === ft) && (!fq || accLabel(x, data.banks).toLowerCase().includes(fq.toLowerCase())))

  const det = data.accounts.find(x => x.id === detail)
  const bkd = data.banks.find(b => b.id === bankSel)
  const [amt, setAmt] = useState('')
  const record = (x: Account, kind: 'in' | 'out', cat: string) => {
    const v = Number(amt)
    if (!(v > 0)) { window.alert('Enter an amount first.'); return }
    if (x.closedOn) { window.alert('This account is closed. Reopen it to add entries.'); return }
    if (!upsertTxn({ id: newId(), accountId: x.id, userId: x.userId, date: today(), amount: v, direction: kind, type: kind === 'in' ? 'income' : 'expense', category: cat, note: cat, tags: [cat.toLowerCase()] })) return
    upsert('accounts', { ...x, log: [...(x.log ?? []), { date: today(), field: cat, from: '', to: inr(v) }] })
    setAmt('')
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
      <div className="tabs">
        {([['map', '🌳 Account map'], ['banks', '🏦 Banks'], ['accounts', '💳 Accounts'], ['cards', '🪪 Cards'], ['worth', '📊 Worth']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : 'ghost'} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <label className="row" style={{ marginLeft: 'auto', whiteSpace: 'nowrap', fontSize: 13 }}><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} style={{ width: 'auto' }} /> Show archived (deleted) accounts</label>
      </div>
      <AccessRequests />
      {tab === 'worth' && <Worth />}
      {health.issues.length > 0 && (
        <Card title="Data check" actions={health.issues.some(i => i.level === 'fix') ? <button onClick={repairData}>Fix automatically</button> : undefined}>
          <ul>{health.issues.map((i, k) => <li key={k} className={i.level === 'manual' ? 'bad' : ''}>{i.level === 'fix' ? '🔧 ' : '⚠ '}{i.text}</li>)}</ul>
        </Card>)}
      {tab === 'cards' && <CardsTab />}
      {tab === 'map' && (
        <Card title="Person → Bank → Account" actions={<div className="row"><label className="inline"><input type="checkbox" checked={showClosed} onChange={e => setShowClosed(e.target.checked)} />Show closed</label></div>}>
          {!data.banks.length && <p className="muted">Start with the Banks tab, add a bank, then add accounts from the bank's page.</p>}
          {people.map(m => {
            const mine = data.accounts.filter(x => x.userId === m.uid && x.type !== 'credit_card' && !loanHasParent(data, x) && !depAccIds.has(x.id) && (showClosed || !x.closedOn))
            if (!mine.length) return null
            return (
              <details key={m.uid} open={openSet.has('p' + m.uid)} onToggle={tog('p' + m.uid)} className="tree person" style={{ '--pc': hue(m.uid) } as React.CSSProperties}>
                <summary><span className="chev">›</span><span className="avatar">{(m.name || '?').trim().charAt(0).toUpperCase()}</span><b>{m.name}</b> <span className="muted">{mine.length} accounts</span> {sums(mine)}</summary>
                {bankList.map(b => {
                  const accs = mine.filter(x => x.bankId === b.id)
                  if (!accs.length) return null
                  return (
                    <details key={b.id} open={openSet.has('b' + m.uid + b.id)} onToggle={tog('b' + m.uid + b.id)} className="tree sub bank" style={{ '--bc': hue(b.id) } as React.CSSProperties}>
                      <summary style={{ cursor: 'pointer' }} onClick={e => { if ((e.target as HTMLElement).closest('.chev')) return; if ((e.target as HTMLElement).closest('button,a')) return; e.preventDefault(); setBankSel(b.id) }}><span className="chev" title="Expand / collapse">›</span><span className="bank-badge">{b.name.trim().slice(0, 2).toUpperCase()}</span> <button className="link" onClick={e => { e.preventDefault(); setBankSel(b.id) }}><b>{b.name}</b></button> <span className="muted">{accs.length}</span> {sums(accs)}</summary>
                      {accs.map(x => <AccRow key={x.id} x={x} />)}
                    </details>)
                })}
              </details>)
          })}
          {!data.accounts.length && <p className="muted">No accounts yet — press ＋ Account.</p>}
          {!!data.accounts.length && !data.accounts.some(x => showClosed || !x.closedOn) && <p className="muted">All accounts are closed — tick “Show closed”.</p>}
        </Card>)}
      {tab === 'banks' && (
        <Card title={`Banks (${data.banks.length})`}>
          <form className="row" onSubmit={addBank}>
            <input value={bank} onChange={e => setBank(e.target.value)} placeholder="New bank (HDFC, SBI…)" />
            <button>Add bank</button>
          </form>
          <div className="bank-grid">
            {data.banks.map(b => {
              const accs = data.accounts.filter(x => x.bankId === b.id)
              const ids = new Set(accs.map(x => x.id))
              const deps = data.deposits.filter(d => (d.bankId === b.id || (d.accountId && ids.has(d.accountId))) && (d.status ?? 'active') === 'active')
              const depVal = deps.filter(d => !d.fdAccountId).reduce((t, d) => t + (d.kind === 'RD' ? d.monthly * Math.min(d.tenure ?? 9999, Math.max(1, monthsDiff(d.startDate, today()) + 1)) : d.principal), 0)
              const invs = data.investments.filter(i => i.accountId && ids.has(i.accountId) && (i.status ?? 'active') === 'active')
              const invVal = invs.reduce((t, i) => t + i.current, 0)
              const kinds = ['FD', 'RD', 'PPF', 'Savings scheme', 'Other'].map(k => [k, deps.filter(d => d.kind === k).length] as const).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(' · ')
              const ed = edBank?.id === b.id
              const tot = net(accs) + depVal + invVal
              const peopleNames = [...new Set(accs.map(x => nameOf.user(members, x.userId)))].join(', ')
              return (
                <div key={b.id} className={`bank-card ${bankSel === b.id ? 'sel' : ''}`} style={{ '--bc': hue(b.id) } as React.CSSProperties} onClick={() => !ed && setBankSel(b.id)}>
                  <div className="bc-head">
                    <span className="bank-badge">{b.name.trim().slice(0, 2).toUpperCase()}</span>
                    <div className="bc-name" onClick={e => ed && e.stopPropagation()}>{ed ? <input value={edBank!.name} onChange={e => setEdBank({ id: b.id, name: e.target.value })} autoFocus /> : <b>{b.name}</b>}{b.closed && <span className="chip bad">closed</span>}
                      <div className="muted">{accs.filter(x => !x.closedOn).length} active{accs.some(x => x.closedOn) ? ` · ${accs.filter(x => x.closedOn).length} closed` : ''}{peopleNames ? ` · ${peopleNames}` : ''}</div></div>
                    <div className="bc-total"><small>Total</small><b>{inr(tot)}</b></div>
                  </div>
                  <div className="bc-stats">
                    <div><small>Accounts net</small><b>{inr(net(accs))}</b></div>
                    <div><small>📈 Deposits</small><b>{deps.length ? inr(depVal) : '—'}</b>{deps.length > 0 && <span className="muted">{kinds}</span>}</div>
                    <div><small>Investments</small><b>{invs.length ? inr(invVal) : '—'}</b>{invs.length > 0 && <span className="muted">{invs.length} held</span>}</div>
                  </div>
                  <div className="bc-actions row" onClick={e => e.stopPropagation()}>
                    {ed ? <><button className="link" onClick={() => { const n = edBank!.name.trim(); if (!n) return; if (data.banks.some(z => z.id !== b.id && z.name.toLowerCase() === n.toLowerCase())) { alert('That bank already exists.'); return } upsert('banks', { ...b, name: n }); setEdBank(null) }}>Save</button><button className="link" onClick={() => setEdBank(null)}>Cancel</button></>
                      : <><button className="link" onClick={() => setEdBank(b)}>Rename</button>
                        <button className="link" onClick={() => openForm(undefined, { bankId: b.id })}>＋ Account</button>
                        {b.closed ? <button className="link" onClick={() => upsert('banks', { ...b, closed: false })}>Reopen</button>
                          : <button className="link bad" onClick={() => accs.some(x => !x.closedOn) || deps.length || invs.length ? alert('This bank still has active accounts, deposits or investments — close them first.') : window.confirm(`Close ${b.name}? Its closed accounts and history stay.`) && upsert('banks', { ...b, closed: true })}>Close</button>}
                        {!accs.length && !deps.length && isAdmin() && <button className="link bad" onClick={() => window.confirm(`Delete ${b.name}?`) && remove('banks', b.id)}>Delete</button>}</>}
                  </div>
                </div>)
            })}
          </div>
          {!data.banks.length && <p className="muted">No banks yet.</p>}
        </Card>)}
      {tab === 'accounts' && (
        <Card title={`Accounts (${shown.length}/${data.accounts.length})`} actions={<button onClick={() => openForm()} disabled={!data.banks.length}>＋ Add account</button>}>
          <div className="filters">
            <input placeholder="Search…" value={fq} onChange={e => setFq(e.target.value)} />
            <select value={fp} onChange={e => setFp(e.target.value)}><option value="">All people</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
            <select value={fb} onChange={e => setFb(e.target.value)}><option value="">All banks</option>{data.banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            <select value={ft} onChange={e => setFt(e.target.value)}><option value="">All types</option>{ACCOUNT_TYPES.map(t => <option key={t}>{t}</option>)}</select>
            <label className="inline"><input type="checkbox" checked={showClosed} onChange={e => setShowClosed(e.target.checked)} />Show closed</label>
            <button className="ghost" onClick={() => { setFp(''); setFb(''); setFt(''); setFq('') }}>Reset</button>
          </div>
          <div className="scroll"><table>
            <thead><tr><th>Account</th><th>Person</th><th>Bank</th><th>Type</th><th>Access</th><th className="num">Balance</th><th /></tr></thead>
            <tbody>{shown.map(x => (
              <tr key={x.id} className={`clickable ${detail === x.id ? 'sel' : ''}`} onClick={() => setDetail(x.id)}>
                <td><button className="link" onClick={() => setDetail(x.id)}>{x.name}</button> {x.last4 && <span className="muted">••{x.last4}</span>}</td>
                <td>{nameOf.user(members, x.userId)}</td><td>{nameOf.bank(data.banks, x.bankId)}</td><td><span className={`chip ty-chip ty-${x.type}`}>{x.type}</span>{unlockOf(x.id) && <span className="chip unlock">🔓</span>}{x.closedOn && <span className="chip bad">closed</span>}</td>
                <td><span className="chip">{x.userId === me?.uid ? 'owner' : can(x.id)}</span></td>
                <td className="num">{x.balHidden ? '🔒' : inr(bal.get(x.id) ?? 0)}</td>
                <td className="row" onClick={e => e.stopPropagation()}>
                  {editable(x) && <button className="link" onClick={() => openForm(x)}>Edit</button>}
                  {owns(x) && <button className="link" onClick={() => { setSel(x.id); setTo('') }}>Share</button>}
                </td>
              </tr>))}</tbody>
          </table></div>
        </Card>)}
      {bkd && (() => {
        const accs = data.accounts.filter(x => x.bankId === bkd.id && (showClosed || !x.closedOn))
        const ids = new Set(data.accounts.filter(x => x.bankId === bkd.id).map(x => x.id))
        const deps = data.deposits.filter(d => (d.bankId === bkd.id || (d.accountId && ids.has(d.accountId))) && (d.status ?? 'active') === 'active')
        const invs = data.investments.filter(i => i.accountId && ids.has(i.accountId) && (i.status ?? 'active') === 'active')
        const emis = data.emis.filter(e => ids.has(e.accountId) && (e.status ?? 'active') === 'active' && e.paid < e.tenure)
        const cash = net(accs.filter(x => !x.closedOn))
        return (
          <Card id="bank-detail" title={`🏦 ${bkd.name}`} actions={<div className="row">
            <button onClick={() => openForm(undefined, { bankId: bkd.id })}>＋ Account</button>
            <button className="ghost" onClick={() => setEdBank(bkd)}>Rename</button>
            <button className="ghost" onClick={() => setBankSel('')}>✕</button></div>}>
            {edBank?.id === bkd.id && <div className="row"><input value={edBank.name} onChange={e => setEdBank({ id: bkd.id, name: e.target.value })} autoFocus /><button onClick={() => { const n = edBank.name.trim(); if (!n) return; if (data.banks.some(z => z.id !== bkd.id && z.name.toLowerCase() === n.toLowerCase())) { alert('That bank already exists.'); return } upsert('banks', { ...bkd, name: n }); setEdBank(null) }}>Save</button><button className="ghost" onClick={() => setEdBank(null)}>Cancel</button></div>}
            <div className="stats">
              <Stat label="Accounts" value={String(accs.length)} />
              <Stat label="Accounts net" value={inr(cash)} tone={cash >= 0 ? 'good' : 'bad'} />
              <Stat label="Deposits (FD/RD…)" value={`${deps.length}`} />
              <Stat label="Investments" value={inr(invs.reduce((t, i) => t + i.current, 0))} />
            </div>
            <div className="scroll"><table>
              <thead><tr><th>Account</th><th>Person</th><th>Type</th><th className="num">Balance</th><th>Actions</th></tr></thead>
              <tbody>{accs.map(x => (
                <tr key={x.id} className="clickable" onClick={() => setDetail(x.id)} style={x.closedOn ? { opacity: .6 } : undefined}>
                  <td><b>{x.name}</b> {x.last4 && <span className="muted">••{x.last4}</span>}{x.closedOn && <span className="chip bad">closed</span>}</td>
                  <td>{nameOf.user(members, x.userId)}</td><td>{x.type}</td>
                  <td className="num">{x.balHidden ? '🔒' : inr(bal.get(x.id) ?? 0)}</td>
                  <td className="row" onClick={e => e.stopPropagation()}>
                    {x.type === 'loan' && <button className="link" onClick={() => setDetail(x.id)}>Open</button>}
                    {editable(x) && <button className="link" onClick={() => openForm(x)}>Edit</button>}
                  </td>
                </tr>))}
                {!accs.length && <tr><td colSpan={5} className="muted">No accounts at this bank yet — press ＋ Account.</td></tr>}</tbody>
            </table></div>
            {(deps.length > 0 || invs.length > 0 || emis.length > 0) && <>
              <h4>Linked to this bank</h4>
              <ul className="muted">
                {deps.map(d => <li key={d.id}>{d.kind} {d.name}: {inr(d.kind === 'RD' ? d.monthly : d.principal)}{d.kind === 'RD' ? '/mo' : ''} @ {d.rate}% · matures {d.maturityDate}</li>)}
                {invs.map(i => <li key={i.id}>Investment {i.name}: {inr(i.current)}</li>)}
                {emis.map(e => <li key={e.id}>EMI {e.title}: {inr(e.monthly)}/mo · {e.tenure - e.paid} left</li>)}
              </ul></>}
          </Card>)
      })()}
      {det && (
        <Card id="acc-detail" title={`Account details — ${det.name}`} actions={<button className="ghost" onClick={() => setDetail('')}>Close</button>}>
          <dl className="who" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '.2rem 1rem' }}>
            <dt>Bank</dt><dd>{nameOf.bank(data.banks, det.bankId)}</dd><dt>Owner</dt><dd>{nameOf.user(members, det.userId)}</dd>
            <dt>Type</dt><dd>{det.type}</dd><dt>Opened</dt><dd>{det.openedOn ? `${det.openedOn} · ${monthsDiff(det.openedOn, today())} months ago` : '—'}</dd><dt>Account no.</dt><dd>{det.accountNo || (det.last4 ? '••••' + det.last4 : '—')}</dd>
            <dt>Rate</dt><dd>{det.rate != null ? det.rate + '%' : '—'}</dd><dt>Opening</dt><dd>{det.balHidden ? '🔒' : inr(det.opening)} {data.txns.some(t => t.accountId === det.id) && '🔒'}</dd><dt>Credits / debits</dt><dd>{det.balHidden ? '🔒' : <><span className="good">+{inr(data.txns.filter(t => t.accountId === det.id && t.direction === 'in').reduce((q, t) => q + t.amount, 0))}</span> / <span className="bad">−{inr(data.txns.filter(t => t.accountId === det.id && t.direction === 'out').reduce((q, t) => q + t.amount, 0))}</span></>}</dd><dt>{det.type === 'loan' || det.type === 'credit_card' ? 'Owes now' : 'Balance'}</dt><dd><b>{det.balHidden ? '🔒 hidden' : inr(det.type === 'loan' || det.type === 'credit_card' ? Math.abs(bal.get(det.id) ?? 0) : bal.get(det.id) ?? 0)}</b></dd>
            <dt>Linked</dt><dd>{(det.linked ?? []).map(i => data.accounts.find(z => z.id === i)?.name).filter(Boolean).join(', ') || '—'}</dd>
          </dl>
          {can(det.id) === 'edit' && (
            <div className="row" style={{ margin: '.8rem 0' }}>
              <input type="number" placeholder="Amount ₹" value={amt} onChange={e => setAmt(e.target.value)} style={{ width: 130 }} />
              <button onClick={() => record(det, 'in', 'Interest credited')}>＋ Interest credited</button>
              <button className="ghost" onClick={() => record(det, 'out', 'Bank charges')}>－ Charges</button>
              <button className="ghost" onClick={() => {
                const v = window.prompt('Actual balance as per bank / passbook today (₹)?'); if (v == null || v.trim() === '' || isNaN(Number(v))) return
                const why = window.prompt('Reason for adjustment (required)?'); if (!why) return
                adjustBalance(det.id, Number(v), today(), why)
              }}>⚖ Adjust balance</button>
              <button className="ghost" onClick={() => openForm(det)}>Edit details</button>
            </div>)}
          <h4>History</h4>
          {(det.log ?? []).length === 0 ? <p className="muted">No changes recorded yet. Edits to number, rate, opening balance etc. are logged here.</p> : (
            <div className="scroll"><table><thead><tr><th>Date</th><th>What</th><th>From</th><th>To</th></tr></thead>
              <tbody>{[...(det.log ?? [])].reverse().map((l, i) => <tr key={i}><td>{l.date}</td><td>{l.field}</td><td>{l.from || '—'}</td><td>{l.to || '—'}</td></tr>)}</tbody></table></div>)}
          {det.type === 'loan' && <LoanPanel loan={det} />}
          <FlowPanel account={det} onOpen={setDetail} />
          <h4>Related</h4>
          <p className="muted">{data.deposits.filter(d => d.accountId === det.id).map(d => `${d.kind} ${d.name}`).concat(data.emis.filter(e => e.accountId === det.id).map(e => `EMI ${e.title}`)).join(' · ') || 'No FD / RD / EMI linked to this account.'}</p>
        </Card>)}
      {form && <Card id="acc-form" title={data.accounts.some(x => x.id === a.id) ? 'Edit account' : 'Add account'} actions={<button className="ghost" onClick={() => { setForm(false); setA(blank()) }}>Cancel</button>}>
        <form className="grid-form" onSubmit={saveAccount}>
          <label>Nickname (optional)<input value={a.name} onChange={e => setA({ ...a, name: e.target.value })} placeholder={a.type === 'loan' ? 'e.g. Car loan (else "Loan")' : 'leave blank — type and last 4 are used'} /></label>
          <label>Owner
            <select value={a.userId} disabled={(() => { const o = data.accounts.find(x => x.id === a.id); return !!o && !owns(o) })()} title="Changing the owner also moves its transactions to them" onChange={e => setA({ ...a, userId: e.target.value })}>
              {members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}
            </select>
          </label>
          <label>Bank
            <select value={a.bankId} onChange={e => setA({ ...a, bankId: e.target.value })}>
              {data.banks.filter(b => !b.closed || b.id === a.bankId).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <label>Type
            <select value={a.type} onChange={e => setA({ ...a, type: e.target.value as Account['type'] })}>
              {ACCOUNT_TYPES.map(t => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>Opened on<DateInput  value={a.openedOn ?? ''} onChange={e => setA({ ...a, openedOn: e.target.value })} /></label>
          <label>Last 4 digits<input maxLength={4} value={a.last4} onChange={e => setA({ ...a, last4: e.target.value.replace(/\D/g, '') })} /></label>
          <label>Account number<input value={a.accountNo ?? ''} onChange={e => setA({ ...a, accountNo: e.target.value, last4: e.target.value.replace(/\D/g, '').slice(-4) || a.last4 })} /></label>
          <label>Interest / loan rate % p.a.<input type="number" step="0.01" value={a.rate ?? ''} onChange={e => setA({ ...a, rate: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
          <label>Note<input value={a.note ?? ''} onChange={e => setA({ ...a, note: e.target.value })} /></label>
          {a.type === 'loan' && !data.accounts.some(x => x.id === a.id) ? (<>
            <label>Loan amount ₹<input required type="number" min="1" value={ln.principal} onChange={e => setLn({ ...ln, principal: e.target.value })} /></label>
            <label>Tenure (months)<input required type="number" min="1" value={ln.tenure} onChange={e => setLn({ ...ln, tenure: e.target.value })} /></label>
            <label>First EMI date<DateInput  value={ln.first} onChange={e => setLn({ ...ln, first: e.target.value })} /></label>
            <label>EMI paid from (savings)
              <select value={ln.payFrom} onChange={e => setLn({ ...ln, payFrom: e.target.value })}>
                <option value="">— choose later —</option>
                {data.accounts.filter(x => (x.type === 'savings' || x.type === 'current') && !x.closedOn && x.userId === a.userId).map(x => <option key={x.id} value={x.id}>{accLabel(x, data.banks)}</option>)}
              </select>
            </label>
            <label>EMI ₹ (auto — change it if your bank's is different)<input type="number" min="1" placeholder={String(Math.round(emiFor(Number(ln.principal) || 0, a.rate ?? 0, Number(ln.tenure) || 1)))} value={ln.emi} onChange={e => setLn({ ...ln, emi: e.target.value })} /></label>
            {(() => {
              const P = Number(ln.principal) || 0, r = a.rate ?? 0
              const m = Number(ln.emi) > 0 ? Number(ln.emi) : Math.round(emiFor(P, r, Math.max(1, Number(ln.tenure) || 1)))
              return P > 0 && m > 0 ? <>
                <p className="muted" style={{ gridColumn: '1/-1', margin: 0 }}>Loan starts as <b>−{inr(P)}</b> owed. EMI <b>{inr(m)}</b>/month. Dates already passed are recorded as paid; later ones post from the savings account. If this doesn't match your bank, change the EMI above.</p>
                <Projection principal={P} rate={r} monthly={m} first={ln.first || addDays1(a.openedOn || today())} />
              </> : null
            })()}
          </>) : <label>Opening balance ₹<input type="number" step="0.01" disabled={data.txns.some(t => t.accountId === a.id)} title="Locked once transactions exist — use Adjust balance" value={a.opening} onChange={e => setA({ ...a, opening: Number(e.target.value) })} /></label>}
          <div style={{ gridColumn: '1/-1' }}>
            <span className="muted">Linked accounts (e.g. savings ↔ loan, card, FD)</span>
            <div className="chips" style={{ marginTop: '.3rem' }}>
              {data.accounts.filter(x => x.id !== a.id).map(x => (
                <label key={x.id} className="inline chip">
                  <input type="checkbox" checked={(a.linked ?? []).includes(x.id)}
                    onChange={e => setA({ ...a, linked: e.target.checked ? [...(a.linked ?? []), x.id] : (a.linked ?? []).filter(i => i !== x.id) })} />
                  {accLabel(x, data.banks)}
                </label>))}
            </div>
          </div>
          <div className="row"><button disabled={!data.banks.length}>Save account</button></div>
        </form>
        {!data.banks.length && <p className="muted">Add a bank first.</p>}
      </Card>}
      {acc && (
        <Card title={`Ownership & sharing — ${acc.name}`} actions={<button className="ghost" onClick={() => setSel('')}>Close</button>}>
          <p className="muted">Owner: <b>{nameOf.user(members, acc.userId)}</b>. Owners and family admins always have full access.</p>
          <div className="grid-form">
            <label>Hand over to
              <select value={to} onChange={e => setTo(e.target.value)}>
                <option value="">Select member…</option>
                {members.filter(m => m.uid !== acc.userId).map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}
              </select>
            </label>
            <label className="inline"><input type="checkbox" checked={moveTxns} onChange={e => setMoveTxns(e.target.checked)} />Also reassign its transactions</label>
            <div className="row"><button disabled={!to} onClick={() => { if (window.confirm(`Hand over ${acc.name} to ${nameOf.user(members, to)}? You may lose access.`)) { handover(acc.id, to, moveTxns); setSel('') } }}>Hand over</button></div>
          </div>
          <h4>Sharing <small><NavLink to="/privacy">manage all accounts in one place →</NavLink></small></h4>
          <label>Everyone else in the family
            <select value={acc.access ?? 'view'} onChange={e => setSharing(acc.id, e.target.value as Access, acc.shared)}>
              <option value="private">Private (hidden)</option><option value="items">Linked items only</option><option value="view">Read only</option><option value="edit">Can edit</option>
            </select>
          </label>
          <div className="scroll"><table>
            <thead><tr><th>Member</th><th>Access</th></tr></thead>
            <tbody>{members.filter(m => m.uid !== acc.userId).map(m => (
              <tr key={m.uid}><td>{m.name}</td><td>
                <select value={acc.shared?.[m.uid] ?? ''} onChange={e => {
                  const next = { ...(acc.shared ?? {}) }
                  if (e.target.value) next[m.uid] = e.target.value as Access; else delete next[m.uid]
                  setSharing(acc.id, acc.access, next)
                }}>
                  <option value="">Default</option><option value="private">Private</option><option value="items">Linked items only</option><option value="view">Read only</option><option value="edit">Can edit</option>
                </select></td></tr>))}</tbody>
          </table></div>
          {!!acc.history?.length && (<><h4>Handover history</h4>
            <ul className="muted">{acc.history.map((h, i) => <li key={i}>{h.date}: {nameOf.user(members, h.from)} → {nameOf.user(members, h.to)}</li>)}</ul></>)}
          <p className="muted">Changes are local until you press Update. Hiding applies inside the app for family members; members with the Admin role always see everything.</p>
        </Card>
      )}
    </>
  )
}
