import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card } from './ui'
import { useStore } from '../lib/store'
import { addMonths, inr, monthsDiff, nameOf, today } from '../lib/utils'

const COLORS: Record<string, string> = { FD: '#4f46e5', RD: '#06b6d4', 'PPF / schemes': '#f59e0b', Bond: '#ec4899', Policy: '#8b5cf6', EPF: '#0ea5e9', NPS: '#14b8a6', PPF: '#f97316', 'Mutual fund': '#10b981', SIP: '#22c55e', Stock: '#ef4444', Gold: '#eab308' }
const EXTRA = ['#84cc16', '#d946ef', '#64748b', '#a855f7', '#0891b2', '#e11d48']
const colorOf = (c: string) => COLORS[c] ?? EXTRA[[...c].reduce((a, ch) => a + ch.charCodeAt(0), 0) % EXTRA.length]
const daysTo = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today())) / 864e5)

/** Clickable picture of FD / RD / scheme / investment wealth: allocation donut, per-person bars and a maturity timeline. */
export default function WealthMap() {
  const { data, members } = useStore()
  const nav = useNavigate()
  const [sel, setSel] = useState('')
  const [who, setWho] = useState('')
  const t0 = today()
  type It = { inv?: boolean; accId?: string; cat: string; name: string; user: string; bank: string; amount: number; rate?: number; matures?: string; maturity?: number; contrib: (date: string) => number }
  const items: It[] = [
    ...data.deposits.filter(d => (d.status ?? 'active') === 'active').map(d => ({
      accId: d.fdAccountId || d.accountId, cat: d.kind === 'FD' ? 'FD' : d.kind === 'RD' ? 'RD' : d.kind === 'Bond' ? 'Bond' : d.kind === 'Policy' ? 'Policy' : 'PPF / schemes', name: d.name, user: d.userId, bank: nameOf.bank(data.banks, d.bankId),
      amount: d.kind === 'RD' ? d.monthly * (monthsDiff(d.startDate, t0) + 1) : d.principal, rate: d.rate, matures: d.maturityDate, maturity: d.maturityAmount || undefined,
      contrib: (date: string) => d.kind === 'RD' ? d.monthly * Math.min(d.tenure ?? 9999, Math.max(0, monthsDiff(d.startDate, date) + 1)) : d.principal })),
    ...data.investments.filter(i => (i.status ?? 'active') === 'active').map(i => ({ accId: (i as { accountId?: string }).accountId, inv: true, cat: i.instrument || 'Other', name: i.name, user: i.userId, bank: i.instrument, amount: i.current, contrib: () => i.invested })),
  ].filter(i => !who || i.user === who)
  const cats = [...new Set(items.map(i => i.cat))].map(c => ({ c, v: items.filter(i => i.cat === c).reduce((s, i) => s + i.amount, 0) })).filter(c => c.v > 0).sort((a, b) => b.v - a.v)
  const total = cats.reduce((s, c) => s + c.v, 0)
  let acc = 0
  const R = 70, C = 2 * Math.PI * R
  const shown = items.filter(i => !sel || i.cat === sel).sort((a, b) => b.amount - a.amount)
  const people = members.map(m => ({ m, v: items.filter(i => i.user === m.uid).reduce((s, i) => s + i.amount, 0) })).filter(p => p.v > 0)
  const totalMat = items.reduce((s, i) => s + (i.maturity ?? i.amount), 0)
  // projection: each deposit moves linearly from today's value to its maturity amount, then stays; investments stay flat
  const horizon = Math.min(120, Math.max(12, ...items.filter(i => i.matures).map(i => monthsDiff(t0, i.matures!) + 1)))
  const pts = Array.from({ length: horizon + 1 }, (_, m) => {
    const d = addMonths(t0, m)
    const by: Record<string, number> = { Principal: 0, Interest: 0, 'Market gain': 0 }
    items.forEach(i => {
      let v = i.amount
      if (i.matures && i.maturity) { const span = Math.max(1, monthsDiff(t0, i.matures)); v = i.amount + (i.maturity - i.amount) * Math.min(1, Math.max(0, monthsDiff(t0, d) / span)) }
      const p = Math.min(v, i.contrib(d))
      by.Principal += p
      if (i.inv) by['Market gain'] += v - p; else by.Interest += v - p
    })
    return { d, by, tot: by.Principal + by.Interest + by['Market gain'] }
  })
  const maxT = Math.max(1, ...pts.map(p => p.tot))
  const [hov, setHov] = useState<number | null>(null)
  const W = 560, H = 200, X = (k: number) => 40 + (k / horizon) * (W - 50), Y = (v: number) => H - 20 - (v / maxT) * (H - 40)
  const LAYERS: Record<string, string> = { Principal: '#4f46e5', Interest: '#f59e0b', 'Market gain': '#10b981' }
  const areas = Object.keys(LAYERS).map((c, ci, all) => {
    const below = (k: number) => all.slice(0, ci).reduce((s, x) => s + (pts[k].by[x] ?? 0), 0)
    const top = pts.map((_, k) => `${X(k)},${Y(below(k) + (pts[k].by[c] ?? 0))}`)
    const bot = pts.map((_, k) => `${X(k)},${Y(below(k))}`).reverse()
    return { c, d: `M${top.join('L')}L${bot.join('L')}Z` }
  })
  const maxP = Math.max(1, ...people.map(p => p.v))
  const soon = items.filter(i => i.matures && i.matures >= t0).sort((a, b) => (a.matures ?? '').localeCompare(b.matures ?? '')).slice(0, 8)

  return (
    <>
      <div className="tabs" style={{ margin: 0 }}>
        <button className={!who ? 'on' : ''} onClick={() => setWho('')}>👨‍👩‍👧 Everyone</button>
        {members.map(m => <button key={m.uid} className={who === m.uid ? 'on' : ''} onClick={() => setWho(m.uid)}>👤 {m.name}</button>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: '1rem' }}>
        <Card title="🥧 Where the money sits — tap a slice">
          <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <svg viewBox="0 0 200 200" width={200} height={200}>
              <g transform="rotate(-90 100 100)">
                {total > 0 && cats.filter(c => c.v > 0).map(c => {
                  const len = (c.v / total) * C, off = -acc; acc += len
                  return <circle key={c.c} cx={100} cy={100} r={R} fill="none" stroke={colorOf(c.c)} strokeWidth={sel === c.c ? 36 : 28} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={off} style={{ cursor: 'pointer', opacity: sel && sel !== c.c ? .35 : 1, transition: '.2s' }} onClick={() => setSel(sel === c.c ? '' : c.c)} />
                })}
              </g>
              <text x={100} y={96} textAnchor="middle" fontSize={11} fill="var(--muted)">Total</text>
              <text x={100} y={116} textAnchor="middle" fontSize={15} fontWeight={700} fill="var(--ink)">{inr(total)}</text>
            </svg>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '.4rem' }}>
              {cats.map(c => (
                <button key={c.c} className="btn" style={{ textAlign: 'left', borderColor: sel === c.c ? colorOf(c.c) : undefined, background: sel === c.c ? `color-mix(in srgb, ${colorOf(c.c)} 18%, transparent)` : undefined, color: 'var(--ink)' }} onClick={() => setSel(sel === c.c ? '' : c.c)}>
                  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: colorOf(c.c), marginRight: 8 }} />{c.c} · <b>{inr(c.v)}</b> {`(${Math.max(1, Math.round((c.v / total) * 100))}%)`}
                </button>
              ))}
            </div>
          </div>
        </Card>

        <Card title="👥 By person">
          {people.length === 0 && <p className="muted">Nothing to show yet.</p>}
          {people.map(p => (
            <div key={p.m.uid} style={{ marginBottom: '.7rem', cursor: 'pointer' }} onClick={() => setWho(who === p.m.uid ? '' : p.m.uid)}>
              <div className="row between"><span>{p.m.name}</span><b>{inr(p.v)}</b></div>
              <div style={{ background: 'color-mix(in srgb, var(--ink) 10%, transparent)', borderRadius: 6, height: 12 }}>
                <div style={{ display: 'flex', width: `${(p.v / maxP) * 100}%`, height: 12, borderRadius: 6, overflow: 'hidden' }}>
                  {cats.map(c => { const v = items.filter(i => i.user === p.m.uid && i.cat === c.c).reduce((s, i) => s + i.amount, 0); return v > 0 ? <div key={c.c} title={`${c.c}: ${inr(v)}`} style={{ width: `${(v / p.v) * 100}%`, background: colorOf(c.c) }} /> : null })}
                </div>
              </div>
            </div>
          ))}
        </Card>
      </div>

      <Card title={`📈 Projected growth — ${inr(total)} now → ${inr(totalMat)} at maturity`}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxHeight: 260 }} onMouseLeave={() => setHov(null)}>
          {[0, .5, 1].map(f => <g key={f}><line x1={40} x2={W - 10} y1={Y(maxT * f)} y2={Y(maxT * f)} stroke="#e2e8f0" /><text x={36} y={Y(maxT * f) + 4} fontSize={9} textAnchor="end" fill="#64748b">{inr(Math.round(maxT * f / 1000) * 1000).replace('.00', '')}</text></g>)}
          {areas.map(a => <path key={a.c} d={a.d} fill={LAYERS[a.c]} opacity={.8} />)}
          {pts.map((p, k) => k % Math.max(1, Math.ceil(horizon / 8)) === 0 && <text key={k} x={X(k)} y={H - 5} fontSize={9} textAnchor="middle" fill="#64748b">{p.d.slice(0, 7)}</text>)}
          {pts.map((_, k) => <rect key={k} x={X(k) - (W / horizon) / 2} y={0} width={W / horizon} height={H} fill="transparent" onMouseEnter={() => setHov(k)} />)}
          {hov !== null && <><line x1={X(hov)} x2={X(hov)} y1={10} y2={H - 20} stroke="var(--ink)" strokeDasharray="3" /><text x={Math.min(X(hov), W - 120)} y={14} fontSize={10} fontWeight={700} fill="var(--ink)">{pts[hov].d.slice(0, 7)} · {inr(Math.round(pts[hov].tot))}</text></>}
        </svg>
        <div className="row" style={{ gap: '1rem', fontSize: '.85rem' }}>
          {Object.entries(LAYERS).map(([k, c]) => <span key={k}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: c, marginRight: 6 }} />{k} {hov !== null ? <b>{inr(Math.round(pts[hov].by[k]))}</b> : <b>{inr(Math.round(pts[pts.length - 1].by[k]))}</b>}</span>)}
        </div>
        <p className="muted" style={{ margin: 0 }}>Estimate: each FD/RD grows in a straight line from today's value to its maturity amount; investments stay at current value.</p>
      </Card>

      <Card title="⏳ Maturity timeline">
        {soon.length === 0 ? <p className="muted">No upcoming maturities.</p> : (
          <div style={{ display: 'flex', gap: '.8rem', overflowX: 'auto', paddingBottom: '.4rem' }}>
            {soon.map((i, k) => (
              <div key={k} role={i.accId ? 'button' : undefined} onClick={() => i.accId && nav(`/accounts/${i.accId}`)} style={{ cursor: i.accId ? 'pointer' : undefined, minWidth: 170, borderLeft: `4px solid ${COLORS[i.cat]}`, background: 'color-mix(in srgb, var(--ink) 7%, transparent)', border: '1px solid var(--line)', flex: '0 0 auto', borderRadius: 10, padding: '.6rem .8rem' }}>
                <div className="muted" style={{ fontSize: '.75rem' }}>{i.matures} · in {daysTo(i.matures!)}d</div>
                <b>{i.name}</b>
                <div>{inr(i.amount)}{i.rate ? ` @ ${i.rate}%` : ''}</div>
                {i.maturity ? <div className="good">→ {inr(i.maturity)} <span className="muted">(+{inr(Math.max(0, i.maturity - i.amount))})</span></div> : null}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title={`${sel || 'All holdings'} (${shown.length})`} actions={sel ? <button className="btn" onClick={() => setSel('')}>✕ Clear filter</button> : undefined}>
        <table><thead><tr><th>Holding</th><th>Type</th><th>Owner</th><th>Bank / instrument</th><th>Rate</th><th>Value now</th><th>Maturity amount</th><th>Matures</th></tr></thead><tbody>
          {shown.map((i, k) => <tr key={k} onClick={() => i.accId && nav(`/accounts/${i.accId}`)} style={{ cursor: i.accId ? 'pointer' : undefined }}><td>{i.name}</td><td><span className="chip" style={{ background: COLORS[i.cat] + '22', color: COLORS[i.cat] }}>{i.cat}</span></td><td>{nameOf.user(members, i.user)}</td><td>{i.bank}</td><td>{i.rate ? `${i.rate}%` : '—'}</td><td>{inr(i.amount)}</td><td>{i.maturity ? inr(i.maturity) : '—'}</td><td>{i.matures ?? '—'}</td></tr>)}
        </tbody></table>
      </Card>
    </>
  )
}
