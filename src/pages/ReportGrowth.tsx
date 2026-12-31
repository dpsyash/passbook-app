import ColumnTable, { Col } from '../components/ColumnTable'
import { useInvTypes } from '../lib/invTypes'
import MemberPicker from '../components/MemberPicker'
import { useFieldCatalog } from '../lib/fieldCatalog'
import { useMemo, useState } from 'react'
import { Area, AreaChart, Line, LineChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card } from '../components/ui'
import { AssetChips } from '../components/AssetChips'
import { useStore } from '../lib/store'
import { inr, today } from '../lib/utils'

const COL = ['#4f46e5', '#10b981', '#f59e0b', '#0ea5e9', '#ec4899', '#8b5cf6', '#14b8a6', '#ef4444']
const sh = (n: number) => n >= 1e7 ? `${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(Math.round(n))
const tip = <Tooltip formatter={(v: number) => inr(Math.round(v))} contentStyle={{ borderRadius: 10, background: 'var(--tipbg, #fff)', color: 'var(--ink)' }} />
const years = (from: string) => Math.max(1 / 12, (Date.parse(today()) - Date.parse(from)) / (365.25 * 864e5))
const cagr = (inv: number, cur: number, y: number) => inv > 0 && cur > 0 ? (Math.pow(cur / inv, 1 / y) - 1) * 100 : 0

export default function ReportGrowth() {
  const { data, members } = useStore()
  const [who, setWho] = useState('')
  const [kind, setKind] = useState<string[]>([])
  const [rate, setRate] = useState(12)
  const [sip, setSip] = useState(0)
  const [yrs, setYrs] = useState(10)
  const mine = <T extends { userId: string }>(l: T[]) => l.filter(x => !who || x.userId === who)

  const [off, setOff] = useState<string[]>([])
  const [shape, setShape] = useState('Bars')
  const [pshape, setPshape] = useState('Area')
  const baseInv = useMemo(() => mine(data.investments).filter(i => (i.status ?? 'active') === 'active' && (!kind.length || kind.includes(i.instrument))), [data.investments, who, kind])
  const baseDeps = useMemo(() => mine(data.deposits).filter(d => (d.status ?? 'active') === 'active' && (!kind.length || kind.includes(d.kind))), [data.deposits, who, kind])
  const inv = useMemo(() => baseInv.filter(i => !off.includes(i.id)), [baseInv, off])
  const [dSel, setDSel] = useState<string[] | null>(null)
  const [dShape, setDShape] = useState('Stacked bars')
  const [dKind, setDKind] = useState('')
  const fieldCat = useFieldCatalog()
  const invTypes = useInvTypes()
  const [dCols, setDCols] = useState<string[] | null>(['name', 'kind', 'rate', 'maturity', 'amount'])
  const deps = useMemo(() => baseDeps.filter(d => !off.includes(d.id)), [baseDeps, off])
  const depsShown = useMemo(() => deps.filter(d => (!dSel || dSel.includes(d.id)) && (!dKind || d.kind === dKind)), [deps, dSel, dKind])
  const tog = (id: string) => setOff(o => o.includes(id) ? o.filter(x => x !== id) : [...o, id])
  const allRows = [...baseInv.map(i => ({ id: i.id, name: i.name, type: i.instrument, val: i.current, note: `${(i.invested ? (i.current / i.invested - 1) * 100 : 0).toFixed(1)}%` })), ...baseDeps.map(d => ({ id: d.id, name: d.name, type: d.kind, val: d.maturityAmount, note: `${d.rate}%` }))]

  const byType = useMemo(() => {
    const m = new Map<string, { name: string; invested: number; current: number }>()
    inv.forEach(i => { const r = m.get(i.instrument) ?? { name: i.instrument, invested: 0, current: 0 }; r.invested += i.invested; r.current += i.current; m.set(i.instrument, r) })
    return [...m.values()].map(r => ({ ...r, gain: r.current - r.invested })).sort((a, b) => b.current - a.current)
  }, [inv])
  const tInv = inv.reduce((s, i) => s + i.invested, 0), tCur = inv.reduce((s, i) => s + i.current, 0)
  const depPrin = deps.reduce((s, d) => s + (d.monthly && d.kind === 'RD' ? d.monthly * Math.max(0, Math.min(d.tenure ?? 0, Math.round(years(d.startDate) * 12))) : d.principal), 0)
  const depMat = deps.reduce((s, d) => s + d.maturityAmount, 0)
  const wAvg = inv.length ? inv.reduce((s, i) => s + cagr(i.invested, i.current, years(i.date)) * i.invested, 0) / Math.max(1, tInv) : 0

  const holdings = inv.map(i => { const y = years(i.date); return { ...i, gain: i.current - i.invested, pct: i.invested ? (i.current / i.invested - 1) * 100 : 0, cagr: cagr(i.invested, i.current, y) } }).sort((a, b) => b.pct - a.pct)

  // projection: lump sum (current value) + monthly SIP at the chosen yearly return, vs no growth
  const proj = useMemo(() => {
    const out: { year: string; Invested: number; Value: number; Conservative: number }[] = []
    let v = tCur, c = tCur, put = tCur
    const mr = Math.pow(1 + rate / 100, 1 / 12) - 1, cr = Math.pow(1 + Math.max(0, rate - 4) / 100, 1 / 12) - 1
    out.push({ year: 'Now', Invested: Math.round(put), Value: Math.round(v), Conservative: Math.round(c) })
    for (let y = 1; y <= yrs; y++) {
      for (let m = 0; m < 12; m++) { v = v * (1 + mr) + sip; c = c * (1 + cr) + sip; put += sip }
      out.push({ year: `Y${y}`, Invested: Math.round(put), Value: Math.round(v), Conservative: Math.round(c) })
    }
    return out
  }, [tCur, rate, sip, yrs])
  const end = proj[proj.length - 1]

  // deposits: interest earned growth over remaining term
  const depGrowth = useMemo(() => {
    const now = Date.parse(today())
    const earned = (d: (typeof depsShown)[number], t: number) => {
      const st = Date.parse(d.startDate), e = Date.parse(d.maturityDate)
      if (t < st) return 0
      const base = d.kind === 'RD' ? d.monthly * (d.tenure ?? 0) : d.principal
      return Math.max(0, (d.maturityAmount - base) * Math.min(1, (t - st) / Math.max(1, e - st)))
    }
    return Array.from({ length: 10 }, (_, i) => {
      const t0 = now + i * 365.25 * 864e5, t1 = now + (i + 1) * 365.25 * 864e5
      const row: Record<string, number | string> = { year: new Date(t1).getFullYear() }
      depsShown.forEach(d => { row[d.id] = Math.round(Math.max(0, earned(d, t1) - earned(d, t0))) })
      return row
    })
  }, [depsShown])

  const pie = byType.map(r => ({ name: r.name, value: r.current }))
  const empty = !inv.length && !deps.length
  return (
    <>
      <AssetChips value={kind} onChange={setKind} />
      <Card title="Whose investments" actions={<select value={who} onChange={e => setWho(e.target.value)}><option value="">Everyone</option>{members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>}>
        {empty ? <p className="muted">No investments or deposits yet. Add some from the Investments page and they will be analysed here.</p> :
          <div className="kpis">
            {!!inv.length && <>
              <div className="kpi"><span className="kpi-i">💼</span><span className="kpi-l">Invested</span><b>{inr(Math.round(tInv))}</b></div>
              <div className="kpi"><span className="kpi-i">📈</span><span className="kpi-l">Current value</span><b>{inr(Math.round(tCur))}</b></div>
              <div className={`kpi ${tCur >= tInv ? 'good' : 'bad'}`}><span className="kpi-i">{tCur >= tInv ? '🚀' : '📉'}</span><span className="kpi-l">Gain / loss</span><b>{inr(Math.round(tCur - tInv))}</b><small>{tInv ? `${((tCur / tInv - 1) * 100).toFixed(1)}% overall` : ''}</small></div>
              <div className="kpi"><span className="kpi-i">⏱️</span><span className="kpi-l">Avg yearly return</span><b>{wAvg.toFixed(1)}%</b><small>weighted CAGR</small></div>
            </>}
            {!!deps.length && <>
              <div className="kpi"><span className="kpi-i">💰</span><span className="kpi-l">Locked in</span><b>{inr(Math.round(depPrin))}</b></div>
              <div className="kpi good"><span className="kpi-i">🏛️</span><span className="kpi-l">Value at maturity</span><b>{inr(Math.round(depMat))}</b></div>
              <div className="kpi good"><span className="kpi-i">💸</span><span className="kpi-l">Interest to earn</span><b>{inr(Math.round(depMat - depPrin))}</b></div>
              <div className="kpi"><span className="kpi-i">🔢</span><span className="kpi-l">Avg interest rate</span><b>{(deps.reduce((s, d) => s + d.rate * (d.principal || d.monthly), 0) / Math.max(1, deps.reduce((s, d) => s + (d.principal || d.monthly), 0))).toFixed(2)}%</b></div>
            </>}
          </div>}
      </Card>

      {allRows.length > 0 && <Card title="Pick what to include" actions={<div className="row"><button className="ghost" onClick={() => setOff([])}>Select all</button><button className="ghost" onClick={() => setOff(allRows.map(r => r.id))}>Clear</button></div>}>
        <p className="muted small">Tick or untick any item. Every number and graph below follows your selection ({allRows.length - off.filter(o => allRows.some(r => r.id === o)).length} of {allRows.length}).</p>
        <div className="tablewrap"><table className="stbl"><thead><tr><th></th><th>Name</th><th>Type</th><th className="num">Value</th><th className="num">Return / rate</th></tr></thead><tbody>
          {allRows.map(r => { const on = !off.includes(r.id); return <tr key={r.id} className={on ? 'on' : 'off'} onClick={() => tog(r.id)} style={{ cursor: 'pointer' }}><td><label className="cb-row"><input type="checkbox" checked={on} onChange={() => tog(r.id)} onClick={e => e.stopPropagation()} /></label></td><td>{r.name}</td><td>{r.type}</td><td className="num">{inr(Math.round(r.val))}</td><td className="num">{r.note}</td></tr> })}
        </tbody></table></div>
      </Card>}

      {!!inv.length && <div className="rgrid">
        <Card title="Invested vs current, by type" actions={<select value={shape} onChange={e => setShape(e.target.value)}>{['Bars', 'Stacked bars', 'Line', 'Area'].map(x => <option key={x}>{x}</option>)}</select>}>
          <div className="chart" key={shape}><ResponsiveContainer width="100%" height={260}>{shape === 'Line' ? <LineChart data={byType}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="name" fontSize={11} /><YAxis tickFormatter={sh} fontSize={11} width={40} />{tip}<Legend /><Line dataKey="invested" name="Invested" stroke="#94a3b8" strokeWidth={2.5} /><Line dataKey="current" name="Current" stroke="#10b981" strokeWidth={2.5} /></LineChart>
            : shape === 'Area' ? <AreaChart data={byType}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="name" fontSize={11} /><YAxis tickFormatter={sh} fontSize={11} width={40} />{tip}<Legend /><Area dataKey="invested" name="Invested" stroke="#94a3b8" fill="#94a3b855" /><Area dataKey="current" name="Current" stroke="#10b981" fill="#10b98166" /></AreaChart>
            : <BarChart data={byType}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="name" fontSize={11} /><YAxis tickFormatter={sh} fontSize={11} width={40} />{tip}<Legend />
              <Bar dataKey="invested" name="Invested" fill="#94a3b8" stackId={shape === 'Stacked bars' ? 's' : undefined} radius={[5, 5, 0, 0]} /><Bar dataKey="current" name="Current" stackId={shape === 'Stacked bars' ? 's' : undefined} radius={[5, 5, 0, 0]}>{byType.map((r, i) => <Cell key={i} fill={r.gain >= 0 ? '#10b981' : '#ef4444'} />)}</Bar></BarChart>}</ResponsiveContainer></div>
          <ColumnTable rows={byType} rowKey={r => r.name} defaults={['name', 'invested', 'current', 'gain']} cols={[
            { id: 'name', label: 'Type', get: r => r.name },
            { id: 'count', label: 'Holdings', num: true, sum: true, get: r => inv.filter(i => i.instrument === r.name).length },
            { id: 'invested', label: 'Invested', num: true, money: true, sum: true, get: r => Math.round(r.invested) },
            { id: 'current', label: 'Current', num: true, money: true, sum: true, get: r => Math.round(r.current) },
            { id: 'gain', label: 'Gain', num: true, money: true, sum: true, get: r => Math.round(r.gain) },
            { id: 'pct', label: 'Gain %', num: true, get: r => (r.invested ? ((r.current / r.invested - 1) * 100).toFixed(1) : '0.0') + '%' },
            { id: 'share', label: 'Share of portfolio', num: true, get: r => (tCur ? Math.round(r.current / tCur * 100) : 0) + '%' },
          ]} />
        </Card>
        <Card title="Where your money is invested">
          <div className="chart"><ResponsiveContainer width="100%" height={200}><PieChart><Pie data={pie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>{pie.map((_, i) => <Cell key={i} fill={COL[i % COL.length]} />)}</Pie>{tip}</PieChart></ResponsiveContainer></div>
          <ul className="legend">{pie.map((c, i) => <li key={c.name}><i style={{ background: COL[i % COL.length] }} />{c.name}<b>{tCur ? Math.round(c.value / tCur * 100) : 0}%</b></li>)}</ul>
        </Card>
      </div>}

      {!!inv.length && <Card title="Best and worst performers">
        <ol className="topl">{holdings.map(h => (
          <li key={h.id}><span><b>{h.name}</b><small>{h.instrument} · {h.cagr.toFixed(1)}% a year · held {years(h.date).toFixed(1)}y</small>
            <i className="bar"><u style={{ width: `${Math.min(100, Math.abs(h.pct))}%`, background: h.pct >= 0 ? undefined : '#ef4444' }} /></i></span>
            <em className={h.pct >= 0 ? 'in' : 'out'}>{h.pct >= 0 ? '+' : ''}{h.pct.toFixed(1)}%<small style={{ display: 'block' }}>{inr(Math.round(h.gain))}</small></em></li>))}</ol>
        <ColumnTable rows={holdings} rowKey={h => h.id} defaults={['name', 'type', 'invested', 'current', 'pct']} title="Holdings table" cols={[
          { id: 'name', label: 'Holding', get: h => h.name },
          { id: 'type', label: 'Type', get: h => h.instrument },
          { id: 'owner', label: 'Owner', get: h => members.find(m => m.uid === h.userId)?.name ?? '—' },
          { id: 'date', label: 'Since', get: h => h.date },
          { id: 'held', label: 'Held (yrs)', num: true, get: h => years(h.date).toFixed(1) },
          { id: 'invested', label: 'Invested', num: true, money: true, sum: true, get: h => Math.round(h.invested) },
          { id: 'current', label: 'Current', num: true, money: true, sum: true, get: h => Math.round(h.current) },
          { id: 'gain', label: 'Gain', num: true, money: true, sum: true, get: h => Math.round(h.gain) },
          { id: 'pct', label: 'Gain %', num: true, get: h => h.pct.toFixed(1) + '%' },
          { id: 'cagr', label: 'Yearly (CAGR) %', num: true, get: h => h.cagr.toFixed(1) + '%' },
          ...[...new Set(inv.flatMap(i => Object.entries(i.details ?? {}).filter(([, v]) => v !== '' && v !== undefined).map(([k]) => k)))].map(k => ({ id: 'd:' + k, label: invTypes.types.flatMap(t => t.fields).find(f => f.id === k)?.label ?? k, get: (h: (typeof holdings)[number]) => String(h.details?.[k] ?? '—') })),
        ] as Col<(typeof holdings)[number]>[]} />
      </Card>}

      {!!inv.length && <Card title="🔮 How it could grow">
        <p className="muted small">Move the sliders. Starts from today's value ({inr(Math.round(tCur))}) and adds a monthly SIP. A what-if, not a promise.</p>
        <div className="sliders">
          <label>Expected yearly return <b>{rate}%</b><input type="range" min={4} max={20} step={0.5} value={rate} onChange={e => setRate(+e.target.value)} /></label>
          <label>Monthly SIP <b>{inr(sip)}</b><input type="range" min={0} max={100000} step={1000} value={sip} onChange={e => setSip(+e.target.value)} /></label>
          <label>Years <b>{yrs}</b><input type="range" min={1} max={30} value={yrs} onChange={e => setYrs(+e.target.value)} /></label>
        </div>
        <div className="presets">{[['Debt fund', 7], ['Balanced MF', 10], ['Index fund', 12], ['Equity / stocks', 15]].map(([l, r]) => <button key={l} className={`ghost ${rate === r ? 'on' : ''}`} onClick={() => { setRate(r as number) }}>{l} · {r}%</button>)}</div>
        <div className="cmp"><div className="best"><span>After {yrs} years at {rate}%</span><b>{inr(end.Value)}</b><small>Put in {inr(end.Invested)} · growth {inr(end.Value - end.Invested)}</small></div>
          <div><span>If returns are 4% lower</span><b>{inr(end.Conservative)}</b><small>{inr(end.Value - end.Conservative)} less</small></div></div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><label className="inline">Shape<select value={pshape} onChange={e => setPshape(e.target.value)}>{['Area', 'Line', 'Bars'].map(x => <option key={x}>{x}</option>)}</select></label></div>
        <div className="chart" key={pshape}><ResponsiveContainer width="100%" height={280}>{pshape === 'Bars' ? <BarChart data={proj}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="year" fontSize={11} /><YAxis tickFormatter={sh} fontSize={11} width={44} />{tip}<Legend /><Bar dataKey="Invested" name="Money put in" fill="#94a3b8" /><Bar dataKey="Conservative" fill="#f59e0b" /><Bar dataKey="Value" name={`Value at ${rate}%`} fill="#10b981" /></BarChart>
          : pshape === 'Line' ? <LineChart data={proj}><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="year" fontSize={11} /><YAxis tickFormatter={sh} fontSize={11} width={44} />{tip}<Legend /><Line type="monotone" dataKey="Value" name={`Value at ${rate}%`} stroke="#10b981" strokeWidth={2.5} dot={false} /><Line type="monotone" dataKey="Conservative" stroke="#f59e0b" strokeDasharray="5 4" dot={false} /><Line type="monotone" dataKey="Invested" name="Money put in" stroke="#64748b" dot={false} /></LineChart>
          : <AreaChart data={proj}><defs><linearGradient id="gv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#10b981" stopOpacity={.5} /><stop offset="1" stopColor="#10b981" stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="year" fontSize={11} /><YAxis tickFormatter={sh} fontSize={11} width={44} />{tip}<Legend />
          <Area type="monotone" dataKey="Value" name={`Value at ${rate}%`} stroke="#10b981" fill="url(#gv)" strokeWidth={2.5} />
          <Area type="monotone" dataKey="Conservative" stroke="#f59e0b" fill="transparent" strokeDasharray="5 4" />
          <Area type="monotone" dataKey="Invested" name="Money put in" stroke="#64748b" fill="transparent" /></AreaChart>}</ResponsiveContainer></div>
      </Card>}

      {!!deps.length && <Card title="🏛️ Deposit interest, year by year" actions={<div className="row" style={{ gap: 8, flexWrap: 'wrap' }}><select value={dKind} onChange={e => setDKind(e.target.value)}><option value="">All categories</option>{[...new Set(deps.map(d => d.kind))].map(k => <option key={k}>{k}</option>)}</select><select value={dShape} onChange={e => setDShape(e.target.value)}>{['Stacked bars', 'Grouped bars', 'Lines', 'Stacked area', 'Cumulative', 'Donut'].map(x => <option key={x}>{x}</option>)}</select><MemberPicker noun="deposits" icon="🏛️" people={deps.map(d => ({ uid: d.id, name: `${d.name} (${d.kind})` }))} value={dSel} onChange={setDSel} /></div>}>
        <p className="muted small">Interest each deposit earns in every calendar year, stacked. Pick which deposits to include from the dropdown.</p>
        {(() => {
          const col = (i: number) => ['#4f46e5', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6', '#ef4444', '#84cc16'][i % 8]
          const tipd = <Tooltip formatter={(v: number, k: string) => [inr(v), depsShown.find(d => d.id === k)?.name ?? k]} contentStyle={{ borderRadius: 10, background: 'var(--tipbg, #fff)', color: 'var(--ink)' }} />
          const axes = <><CartesianGrid strokeDasharray="3 3" stroke="var(--line)" /><XAxis dataKey="year" fontSize={11} /><YAxis tickFormatter={sh} fontSize={11} width={44} />{tipd}</>
          if (!depsShown.length) return <p className="muted">No deposits match.</p>
          if (dShape === 'Donut') {
            const sl = depsShown.map((d, i) => ({ name: d.name, value: depGrowth.reduce((a, r) => a + (Number(r[d.id]) || 0), 0), fill: col(i) })).filter(x => x.value > 0)
            return <div className="chart" key={dShape}><ResponsiveContainer width="100%" height={280}><PieChart><Pie data={sl} dataKey="value" nameKey="name" innerRadius={60} outerRadius={105} paddingAngle={2}>{sl.map(x => <Cell key={x.name} fill={x.fill} />)}</Pie><Tooltip formatter={(v: number) => inr(v)} contentStyle={{ borderRadius: 10, background: 'var(--tipbg, #fff)', color: 'var(--ink)' }} /><Legend /></PieChart></ResponsiveContainer></div>
          }
          const cum = dShape === 'Cumulative' ? depGrowth.map((r, i) => { const o: Record<string, number | string> = { year: r.year }; depsShown.forEach(d => { o[d.id] = depGrowth.slice(0, i + 1).reduce((a, x) => a + (Number(x[d.id]) || 0), 0) }); return o }) : depGrowth
          return <div className="chart" key={dShape}><ResponsiveContainer width="100%" height={280}>{
            dShape === 'Lines' ? <LineChart data={depGrowth}>{axes}<Legend />{depsShown.map((d, i) => <Line key={d.id} type="monotone" dataKey={d.id} name={d.name} stroke={col(i)} strokeWidth={2.5} dot={false} />)}</LineChart>
            : dShape === 'Stacked area' || dShape === 'Cumulative' ? <AreaChart data={cum}>{axes}<Legend />{depsShown.map((d, i) => <Area key={d.id} type="monotone" dataKey={d.id} name={d.name} stackId="i" stroke={col(i)} fill={col(i) + '88'} />)}</AreaChart>
            : <BarChart data={depGrowth}>{axes}<Legend />{depsShown.map((d, i) => <Bar key={d.id} dataKey={d.id} name={d.name} stackId={dShape === 'Grouped bars' ? undefined : 'i'} fill={col(i)} radius={dShape === 'Grouped bars' || i === depsShown.length - 1 ? [5, 5, 0, 0] : 0} />)}</BarChart>}</ResponsiveContainer></div>
        })()}
        {(() => {
          const yrs = depGrowth.map(r => String(r.year))
          const base = (d: (typeof depsShown)[number]) => d.kind === 'RD' ? d.monthly * (d.tenure ?? 0) : d.principal
          const COLS: { id: string; label: string; num?: boolean; get: (d: (typeof depsShown)[number]) => string | number; sum?: boolean }[] = [
            { id: 'name', label: 'Deposit', get: d => d.name },
            { id: 'kind', label: 'Type', get: d => d.kind },
            { id: 'bank', label: 'Bank', get: d => data.banks.find(b => b.id === d.bankId)?.name ?? '—' },
            { id: 'owner', label: 'Owner', get: d => members.find(m => m.uid === d.userId)?.name ?? '—' },
            { id: 'rate', label: 'Rate %', num: true, get: d => d.rate },
            { id: 'start', label: 'Start', get: d => d.startDate },
            { id: 'maturity', label: 'Matures', get: d => d.maturityDate },
            { id: 'left', label: 'Days left', num: true, get: d => Math.max(0, Math.round((Date.parse(d.maturityDate) - Date.parse(today())) / 864e5)) },
            { id: 'put', label: 'Money put in', num: true, sum: true, get: d => Math.round(base(d)) },
            { id: 'int', label: 'Total interest', num: true, sum: true, get: d => Math.max(0, Math.round(d.maturityAmount - base(d))) },
            { id: 'amount', label: 'At maturity', num: true, sum: true, get: d => Math.round(d.maturityAmount) },
            { id: 'auto', label: 'Auto-pay', get: d => d.autoPay ? 'Yes' : 'No' },
            { id: 'note', label: 'Note', get: d => d.note ?? '' },
            { id: 'next', label: 'Next payout', get: d => (d.payouts ?? []).filter(p => !p.paid).sort((a, b) => a.date.localeCompare(b.date))[0]?.date ?? '—' },
            ...[...new Set(deps.flatMap(d => Object.entries(d.extras ?? {}).filter(([, v]) => v).map(([k]) => k)))].map(k => ({ id: 'x:' + k, label: fieldCat.get(k)?.label ?? k, get: (d: (typeof depsShown)[number]) => d.extras?.[k] ?? '—' })),
            ...yrs.map((y, i) => ({ id: 'y' + i, label: `Interest ${y}`, num: true, sum: true, get: (d: (typeof depsShown)[number]) => Number(depGrowth[i][d.id]) || 0 })).filter((_, i) => depsShown.some(d => Number(depGrowth[i][d.id]) > 0)),
          ]
          const on = dCols ?? COLS.map(c => c.id)
          const cs = COLS.filter(c => on.includes(c.id))
          return <>
            <div className="row between" style={{ marginTop: 10 }}><b>Table</b><MemberPicker noun="columns" icon="🧱" people={COLS.map(c => ({ uid: c.id, name: c.label }))} value={dCols} onChange={setDCols} /></div>
            <div className="tablewrap"><table className="stbl"><thead><tr>{cs.map(c => <th key={c.id} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
              <tbody>{depsShown.map(d => <tr key={d.id}>{cs.map(c => <td key={c.id} className={c.num ? 'num' : ''}>{c.sum ? inr(Number(c.get(d))) : c.get(d)}</td>)}</tr>)}</tbody>
              {cs.some(c => c.sum) && <tfoot><tr>{cs.map((c, i) => <td key={c.id} className={c.num ? 'num' : ''}><b>{c.sum ? inr(depsShown.reduce((a, d) => a + Number(c.get(d)), 0)) : i === 0 ? 'Total' : ''}</b></td>)}</tr></tfoot>}
            </table></div></>
        })()}
      </Card>}
    </>
  )
}
