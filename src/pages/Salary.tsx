import { FormEvent, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, FormCard } from '../components/ui'
import AccountPicker from '../components/AccountPicker'
import { useAuth } from '../lib/auth'
import { fyLabel, fyOf } from '../lib/analytics'
import { isAdmin, newId, remove, upsert, upsertTxn, useStore } from '../lib/store'
import { totals } from '../lib/salary'
import { SalarySlip } from '../lib/types'
import { Link } from 'react-router-dom'
import { accLabel, inr, today } from '../lib/utils'

const TABS = ['🧾 Payroll', '💸 Reimbursements', '🏦 EPF & NPS', '💼 CTC', '📑 ITR / Tax'] as const
const COL = ['#10b981', '#4f46e5', '#0ea5e9', '#f59e0b', '#ef4444', '#8b5cf6']
const sh = (n: number) => n >= 1e5 ? `${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(Math.round(n))
const tip = <Tooltip formatter={(v: number) => inr(Math.round(v))} contentStyle={{ borderRadius: 10, background: 'var(--tipbg, #fff)', color: 'var(--ink)' }} />
const mlabel = (m: string) => new Date(m + '-01T00:00:00').toLocaleString('en-IN', { month: 'short', year: '2-digit' })
const NUM = ['basic', 'hra', 'allowances', 'bonus', 'epfEmp', 'epfEr', 'npsEmp', 'npsEr', 'pt', 'tds', 'otherDed'] as const
type Num = (typeof NUM)[number]
const LABEL: Record<Num, string> = { basic: 'Basic', hra: 'HRA', allowances: 'Other allowances', bonus: 'Bonus / incentive', epfEmp: 'EPF (employee)', epfEr: 'EPF (employer)', npsEmp: 'NPS (employee)', npsEr: 'NPS (employer)', pt: 'Professional tax', tds: 'Income tax (TDS)', otherDed: 'Other deductions' }
export default function Salary({ uid }: { uid?: string } = {}) {
  const { data, members } = useStore()
  const { me } = useAuth()
  const [tab, setTab] = useState<(typeof TABS)[number]>(TABS[0])
  const [who, setWho] = useState(uid ?? me?.uid ?? '')
  const [fy, setFy] = useState(fyOf(today()))
  const [open, setOpen] = useState(false)
  const blank = (): SalarySlip => ({ id: newId(), userId: who || me?.uid || '', month: today().slice(0, 7), employer: '', basic: 0, hra: 0, allowances: 0, bonus: 0, epfEmp: 0, epfEr: 0, npsEmp: 0, npsEr: 0, pt: 0, tds: 0, otherDed: 0, gross: 0, net: 0 })
  const [f, setF] = useState<SalarySlip>(blank())

  const mine = useMemo(() => data.salary.filter(x => !who || x.userId === who).sort((a, b) => a.month.localeCompare(b.month)), [data.salary, who])
  const fyOfMonth = (m: string) => fyOf(m + '-01')
  const inFy = mine.filter(x => fyOfMonth(x.month) === fy)
  const sum = (l: SalarySlip[], k: Num | 'gross' | 'net') => l.reduce((a, x) => a + (x[k] as number), 0)
  const fys = [...new Set([...mine.map(x => fyOfMonth(x.month)), fyOf(today())])].sort((a, b) => b - a)
  const t = totals(f)
  const labels = [...new Set(data.salary.flatMap(x => (x.custom ?? []).map(c => c.label)).filter(Boolean).concat(['Variable pay', 'Joining bonus', 'Reimbursement', 'Gratuity', 'Leave encashment', 'Loan recovery', 'Insurance premium']))]
  const setCustom = (id: string, p: Partial<NonNullable<SalarySlip['custom']>[number]>) => setF({ ...f, custom: (f.custom ?? []).map(c => c.id === id ? { ...c, ...p } : c) })
  const editing = data.salary.some(x => x.id === f.id)
  const isMine = (x: SalarySlip) => isAdmin() || x.userId === me?.uid

  function startNew(copy?: SalarySlip) {
    const b = blank()
    const base = copy ?? [...mine].reverse()[0]
    setF(base ? { ...b, employer: base.employer, role: base.role, accountId: base.accountId, custom: (base.custom ?? []).map(c => ({ ...c, id: newId() })), ...Object.fromEntries(NUM.map(k => [k, base[k]])) } : b)
    setOpen(true)
  }
  function save(e: FormEvent) {
    e.preventDefault()
    if (!isAdmin() && f.userId !== me?.uid) return
    const dup = data.salary.find(x => x.userId === f.userId && x.month === f.month && x.id !== f.id)
    if (dup && !window.confirm(`A slip for ${mlabel(f.month)} already exists for this person. Save another?`)) return
    let slip: SalarySlip = { ...f, custom: (f.custom ?? []).filter(c => c.label.trim() && c.amount), gross: t.gross, net: t.net }
    // the credit is posted once; a posted transaction is never rewritten
    if (!editing && f.accountId && t.net > 0) {
      const id = newId()
      const day = f.month === today().slice(0, 7) ? today() : f.month + '-28'
      if (upsertTxn({ id, accountId: f.accountId, userId: f.userId, date: day, amount: Math.round(t.net), direction: 'in', type: 'income', category: 'Salary', note: `Salary ${mlabel(f.month)}${f.employer ? ' · ' + f.employer : ''}`, tags: ['salary'] })) slip = { ...slip, txnId: id }
    }
    upsert('salary', slip)
    setOpen(false)
  }

  const who2 = (uid: string) => members.find(m => m.uid === uid)?.name ?? '—'
  const picker = <div className="row">
    <label className="inline">Person<select value={who} onChange={e => setWho(e.target.value)}><option value="">Everyone</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></label>
    <label className="inline">Year<select value={fy} onChange={e => setFy(+e.target.value)}>{fys.map(y => <option key={y} value={y}>{fyLabel(y)}</option>)}</select></label>
  </div>

  function Reimb() {
    const rows = mine.flatMap(x => (x.custom ?? []).filter(c => /reimb/i.test(c.label)).map(c => ({ x, c })))
    return (<>
      <p className="muted small">Reimbursements are extra payout lines on a salary slip. Add a slip and use the “Reimbursement” line.</p>
      {rows.length ? <table className="stbl"><thead><tr><th>Month</th><th>Name</th><th>Line</th><th className="num">Amount</th></tr></thead><tbody>{rows.map(({ x, c }) => <tr key={c.id}><td>{mlabel(x.month)}</td><td>{who2(x.userId)}</td><td>{c.label}</td><td className="num">{inr(c.amount)}</td></tr>)}</tbody></table> : <p className="muted">No reimbursements yet.</p>}
    </>)
  }

  return (
    <>
      <Card title={uid ? 'Income & wages' : 'Salary, EPF & NPS'} actions={uid ? undefined : picker}>
        <div className="tabs">{TABS.map(x => <button key={x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)}>{x}</button>)}</div>
        {tab === TABS[0] && Slips()}
        {tab === TABS[1] && Reimb()}
        {tab === TABS[2] && Retire()}
        {tab === TABS[3] && Ctc()}
        {tab === TABS[4] && <div className="stack"><p className="muted small">Salary, EPF (80C) and NPS (80CCD1B) are already counted in your tax estimate.</p><Link className="btn" to="/reports">Open Reports → Tax / ITR</Link></div>}
      </Card>
      <FormCard open={open} addLabel="＋ Add salary slip (copies your last one)" onAdd={() => startNew()} onClose={() => setOpen(false)} title={editing ? 'Edit salary slip' : 'Add salary slip'}>
        <form className="grid-form" onSubmit={save}>
          <label>Month<input type="month" value={f.month} onChange={e => setF({ ...f, month: e.target.value })} required /></label>
          <label>Person<select value={f.userId} disabled={!isAdmin()} onChange={e => setF({ ...f, userId: e.target.value, accountId: '' })}>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></label>
          <label>Employer<input value={f.employer} onChange={e => setF({ ...f, employer: e.target.value })} placeholder="Company name" list="emp-list" /></label>
          <datalist id="emp-list">{[...new Set(data.salary.map(x => x.employer).filter(Boolean))].map(x => <option key={x} value={x} />)}</datalist>
          <label>Role / designation<input value={f.role ?? ''} onChange={e => setF({ ...f, role: e.target.value })} placeholder="e.g. Senior Engineer" /></label>
          <p className="muted small" style={{ gridColumn: '1/-1', margin: 0 }}><b>Earnings</b></p>
          {(['basic', 'hra', 'allowances', 'bonus'] as Num[]).map(k => <label key={k}>{LABEL[k]} ₹<input type="number" step="any" value={f[k] || ''} onChange={e => setF({ ...f, [k]: Number(e.target.value) })} /></label>)}
          <p className="muted small" style={{ gridColumn: '1/-1', margin: 0 }}><b>Cut from your pay</b></p>
          {(['epfEmp', 'npsEmp', 'pt', 'tds', 'otherDed'] as Num[]).map(k => <label key={k}>{LABEL[k]} ₹<input type="number" step="any" value={f[k] || ''} onChange={e => setF({ ...f, [k]: Number(e.target.value) })} /></label>)}
          <p className="muted small" style={{ gridColumn: '1/-1', margin: 0 }}><b>Employer adds (part of CTC)</b></p>
          {(['epfEr', 'npsEr'] as Num[]).map(k => <label key={k}>{LABEL[k]} ₹<input type="number" step="any" value={f[k] || ''} onChange={e => setF({ ...f, [k]: Number(e.target.value) })} /></label>)}
          <div style={{ gridColumn: '1/-1' }}>
            <p className="muted small" style={{ margin: '0 0 6px' }}><b>Your own lines</b> — extra payouts, extra cuts or employer-paid items</p>
            <datalist id="sal-labels">{labels.map(l => <option key={l} value={l} />)}</datalist>
            {(f.custom ?? []).map(c => (
              <div key={c.id} className="row custom-line">
                <input list="sal-labels" placeholder="Name e.g. Variable pay" value={c.label} onChange={e => setCustom(c.id, { label: e.target.value })} />
                <select value={c.kind} onChange={e => setCustom(c.id, { kind: e.target.value as 'earn' | 'cut' | 'employer' })}><option value="earn">➕ Payout (adds to pay)</option><option value="cut">➖ Deduction</option><option value="employer">🏢 Employer-paid (CTC only)</option></select>
                <input type="number" step="any" placeholder="₹" value={c.amount || ''} onChange={e => setCustom(c.id, { amount: Number(e.target.value) })} />
                <button type="button" className="ghost" aria-label="Remove line" onClick={() => setF({ ...f, custom: (f.custom ?? []).filter(x => x.id !== c.id) })}>✕</button>
              </div>))}
            <button type="button" className="ghost" onClick={() => setF({ ...f, custom: [...(f.custom ?? []), { id: newId(), label: '', amount: 0, kind: 'earn' }] })}>＋ Add a line</button>
          </div>
          <div className="kpis" style={{ gridColumn: '1/-1' }}>
            <div className="kpi"><span className="kpi-l">Gross</span><b>{inr(t.gross)}</b></div>
            <div className="kpi good"><span className="kpi-l">Take-home</span><b>{inr(t.net)}</b></div>
            <div className="kpi"><span className="kpi-l">Monthly CTC</span><b>{inr(t.ctc)}</b></div>
          </div>
          {!editing && <AccountPicker label="Credited to account (logs income in passbook)" owner={f.userId} accounts={data.accounts.filter(a => a.type === 'savings' || a.type === 'current')} value={f.accountId ?? ''} allowNone="None — don't log" onChange={id => setF({ ...f, accountId: id })} />}
          {editing && f.txnId && <p className="muted small">The passbook credit was posted when this slip was first saved and is not changed.</p>}
          <label>Note<input value={f.note ?? ''} onChange={e => setF({ ...f, note: e.target.value })} /></label>
          <div className="row"><button>Save slip</button></div>
        </form>
      </FormCard>
    </>
  )

  function Slips() {
    const hasSlips = inFy.length > 0
    return (<>
      <div className="row" style={{ margin: '8px 0' }}>
        
      </div>
      {hasSlips && <div className="kpis">
        <div className="kpi"><span className="kpi-l">Gross ({fyLabel(fy)})</span><b>{inr(sum(inFy, 'gross'))}</b></div>
        <div className="kpi good"><span className="kpi-l">Take-home</span><b>{inr(sum(inFy, 'net'))}</b></div>
        <div className="kpi"><span className="kpi-l">Income tax cut (TDS)</span><b>{inr(sum(inFy, 'tds'))}</b></div>
        <div className="kpi"><span className="kpi-l">Slips</span><b>{inFy.length}</b><small>of 12 months</small></div>
      </div>}
      {hasSlips && <div className="chart"><ResponsiveContainer width="100%" height={240}><BarChart data={inFy.map(x => ({ m: mlabel(x.month), Takehome: x.net, Cuts: x.gross - x.net }))}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="m" fontSize={11} /><YAxis tickFormatter={sh} fontSize={11} width={42} />{tip}<Legend /><Bar dataKey="Takehome" name="Take-home" stackId="a" fill="#10b981" /><Bar dataKey="Cuts" name="Cuts (EPF, NPS, tax…)" stackId="a" fill="#f59e0b" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div>}
      {!mine.length ? <p className="muted">No salary slips yet. Add one to track take-home, EPF, NPS and tax cut each month.</p> :
        <div className="tablewrap"><table className="stbl"><thead><tr><th>Month</th><th>Person</th><th className="num">Gross</th><th className="num">EPF</th><th className="num">NPS</th><th className="num">TDS</th><th className="num">Take-home</th><th>Credited to</th><th /></tr></thead><tbody>
          {[...mine].reverse().map(x => <tr key={x.id}><td>{mlabel(x.month)}{x.employer && <div className="muted small">{x.employer}{x.role ? ' · ' + x.role : ''}</div>}{(x.custom ?? []).map(c => <div key={c.id} className="muted small">{c.kind === 'cut' ? '−' : c.kind === 'employer' ? '🏢' : '+'} {c.label} {inr(c.amount)}</div>)}</td><td>{who2(x.userId)}</td><td className="num">{inr(x.gross)}</td><td className="num">{inr(x.epfEmp)}</td><td className="num">{inr(x.npsEmp)}</td><td className="num">{inr(x.tds)}</td><td className="num"><b>{inr(x.net)}</b></td><td>{x.accountId ? <Link className="link" to={`/accounts/${x.accountId}`}>{accLabel(data.accounts.find(a => a.id === x.accountId) ?? ({} as never), data.banks)}</Link> : <span className="muted">not logged</span>}</td>
            <td className="row">{isMine(x) && <button className="link" onClick={() => { setF(x); setOpen(true) }}>Edit</button>}{isAdmin() && <button className="link" onClick={() => window.confirm('Delete this slip?') && remove('salary', x.id)}>Delete</button>}</td></tr>)}
        </tbody></table></div>}
    </>)
  }

  function Retire() {
    const users = who ? [who] : [...new Set(mine.map(x => x.userId))]
    if (!users.length) return <p className="muted">Add salary slips with EPF / NPS amounts and they are totalled here.</p>
    return <>{users.map(uid => {
      const sl = mine.filter(x => x.userId === uid)
      const rows = (['EPF', 'NPS'] as const).map(kind => {
        const emp = kind === 'EPF' ? 'epfEmp' : 'npsEmp', er = kind === 'EPF' ? 'epfEr' : 'npsEr'
        const bal = data.investments.filter(i => i.userId === uid && i.instrument === kind).sort((a, b) => b.date.localeCompare(a.date))[0]
        const since = bal ? sl.filter(x => x.month > bal.date.slice(0, 7)) : sl
        const put = sum(since, emp) + sum(since, er)
        const all = sum(sl, emp) + sum(sl, er)
        return { kind, bal, put, all, emp: sum(sl, emp), er: sum(sl, er), est: (bal?.current ?? 0) + put }
      })
      const byFy = [...new Set(sl.map(x => fyOfMonth(x.month)))].sort().map(y => { const l = sl.filter(x => fyOfMonth(x.month) === y); return { fy: fyLabel(y), EPF: sum(l, 'epfEmp') + sum(l, 'epfEr'), NPS: sum(l, 'npsEmp') + sum(l, 'npsEr') } })
      const setBal = (kind: 'EPF' | 'NPS', cur?: { id: string; current: number } & Record<string, unknown>) => {
        const v = window.prompt(`${kind} balance as per your latest passbook / statement (₹)`, String(cur?.current ?? ''))
        if (v === null || !(Number(v) >= 0)) return
        const old = data.investments.find(i => i.id === cur?.id)
        upsert('investments', old ? { ...old, current: Number(v), date: today() } : { id: newId(), userId: uid, name: `${kind} – ${who2(uid)}`, instrument: kind, invested: Number(v), current: Number(v), date: today() })
      }
      return (
        <div key={uid} style={{ marginTop: 12 }}>
          {!who && <h4 style={{ margin: '4px 0' }}>{who2(uid)}</h4>}
          <div className="rgrid">{rows.map((r, i) => (
            <div key={r.kind} className="kpi" style={{ textAlign: 'left' }}>
              <span className="kpi-l">{i ? '🏛️' : '🏦'} {r.kind} {r.bal ? '· estimated balance' : '· contributed via slips'}</span>
              <b>{inr(Math.round(r.bal ? r.est : r.all))}</b>
              <small>You {inr(r.emp)} + employer {inr(r.er)} = {inr(r.all)} in all slips{r.bal ? ` · passbook ${inr(r.bal.current)} on ${r.bal.date} + ${inr(r.put)} since` : ''}</small>
              <div className="row" style={{ marginTop: 8 }}><button className="ghost" onClick={() => setBal(r.kind, r.bal as never)}>{r.bal ? 'Update balance' : `＋ Set ${r.kind} balance`}</button></div>
            </div>))}</div>
          {byFy.length > 0 && <div className="chart"><ResponsiveContainer width="100%" height={220}><BarChart data={byFy}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="fy" fontSize={11} /><YAxis tickFormatter={sh} fontSize={11} width={42} />{tip}<Legend /><Bar dataKey="EPF" fill="#4f46e5" radius={[5, 5, 0, 0]} /><Bar dataKey="NPS" fill="#10b981" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div>}
        </div>)
    })}
      <p className="muted small">Balance = your last entered passbook balance + contributions from slips after that month. Interest credited by EPFO / the NPS fund is not estimated — update the balance now and then. It also appears under Investments (EPF, NPS).</p></>
  }

  function Ctc() {
    const l = [...(inFy.length ? inFy : mine)]
    if (!l.length) return <p className="muted">Add a salary slip to see where your CTC goes.</p>
    const parts = [
      { name: 'Take-home', v: sum(l, 'net') },
      { name: 'EPF (you + employer)', v: sum(l, 'epfEmp') + sum(l, 'epfEr') },
      { name: 'NPS (you + employer)', v: sum(l, 'npsEmp') + sum(l, 'npsEr') },
      { name: 'Income tax (TDS)', v: sum(l, 'tds') },
      { name: 'Prof. tax & other', v: sum(l, 'pt') + sum(l, 'otherDed') + l.reduce((a, x) => a + totals(x).cut, 0) },
      { name: 'Employer extras', v: l.reduce((a, x) => a + totals(x).employer, 0) },
    ].filter(p => p.v > 0)
    const ctc = l.reduce((a, x) => a + totals(x).ctc, 0)
    return (<>
      <div className="kpis">
        <div className="kpi"><span className="kpi-l">Total CTC ({fyLabel(fy)})</span><b>{inr(ctc)}</b><small>gross + employer EPF / NPS</small></div>
        <div className="kpi good"><span className="kpi-l">Reaches your account</span><b>{ctc ? Math.round(sum(l, 'net') / ctc * 100) : 0}%</b><small>{inr(sum(l, 'net'))}</small></div>
        <div className="kpi"><span className="kpi-l">Saved for the future</span><b>{inr((parts.find(p => p.name.startsWith('EPF'))?.v ?? 0) + (parts.find(p => p.name.startsWith('NPS'))?.v ?? 0))}</b><small>EPF + NPS</small></div>
      </div>
      <div className="chart"><ResponsiveContainer width="100%" height={260}><PieChart><Pie data={parts} dataKey="v" nameKey="name" innerRadius={60} outerRadius={100} paddingAngle={2}>{parts.map((_, i) => <Cell key={i} fill={COL[i % COL.length]} />)}</Pie>{tip}<Legend /></PieChart></ResponsiveContainer></div>
      <p className="muted small">Taxable salary and your EPF / NPS deductions also flow into Reports → Tax / ITR automatically.</p>
    </>)
  }
}
