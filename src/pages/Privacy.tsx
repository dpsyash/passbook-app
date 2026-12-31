import { useState } from 'react'
import { Card, Stat } from '../components/ui'
import { setSharing, upsert, useStore } from '../lib/store'
import { accLabel } from '../lib/utils'
import type { Access } from '../lib/types'
import { useAuth } from '../lib/auth'

const LEVELS: [string, string][] = [['private', '🔒 Hidden'], ['items', '🔗 Linked items only'], ['view', '👁 View'], ['edit', '✏️ Edit & add entries'], ['txedit', '🧾 Edit + transactions']]

/** One place to decide who in the family can see (or edit) each account — and with it every income, spend, EMI and investment tied to it. */
export default function Privacy() {
  const { data, members, banks, role } = useStore() as ReturnType<typeof useStore> & { banks?: { id: string; name: string }[] }
  const { me } = useAuth()
  const uid = me?.uid ?? ''
  const [picked, setPicked] = useState<string[] | null>(null)
  const people = members.filter(m => !m.managed)
  const shown = picked ?? people.slice(0, 2).map(m => m.uid)
  const cols = people.filter(m => shown.includes(m.uid))
  const togglePick = (u: string) => setPicked(shown.includes(u) ? shown.filter(x => x !== u) : [...shown, u])
  const mine = data.accounts.filter(a => (role === 'admin' || a.userId === uid) && !a.archivedOn)
  const fam = (data.settings.find(x => x.id === 'family') ?? { id: 'family' }) as { id: string; defaultAccess?: Access; itemShare?: Record<string, string[]> }
  const saveFam = (patch: object) => upsert('settings', { ...fam, ...patch, updatedAt: new Date().toISOString() })
  const bankList = data.banks.length ? data.banks : (banks ?? [])
  const lvl = (a: (typeof mine)[number], u: string): Access => a.shared?.[u] ?? a.access ?? 'view'
  const setOne = (a: (typeof mine)[number], u: string, v: string) => { const next = { ...(a.shared ?? {}) }; if (v) next[u] = v as Access; else delete next[u]; setSharing(a.id, a.access, next) }
  const setAll = (u: string | null, v: Access) => mine.forEach(a => { if (u === null) setSharing(a.id, v, a.shared); else if (a.userId !== u) setOne(a, u, v) })
  const shareFor = fam.itemShare?.[uid] ?? []
  const toggleItems = (u: string) => saveFam({ itemShare: { ...(fam.itemShare ?? {}), [uid]: shareFor.includes(u) ? shareFor.filter(x => x !== u) : [...shareFor, u] } })
  const hiddenCount = (u: string) => mine.filter(a => a.userId !== u && lvl(a, u) === 'private').length

  return (
    <>
      <Card title="🔒 Privacy & access">
        <p className="muted" style={{ marginTop: 0 }}>Choose who in the family can see each account. Everything tied to an account — its transactions, income, EMIs, recurring items, investments, reminders, charts and net worth — follows the same setting, so nothing leaks elsewhere. You always see your own; family admins always see everything.</p>
        <div className="stats"><Stat label="Accounts you manage" value={String(mine.length)} />
          {people.filter(m => m.uid !== uid).map(m => <Stat key={m.uid} label={`Hidden from ${m.name}`} value={`${hiddenCount(m.uid)}/${mine.filter(a => a.userId !== m.uid).length}`} />)}</div>
      </Card>

      <Card title="Defaults">
        <div className="pdef">
          <label>New accounts are visible to others as
            <select value={fam.defaultAccess ?? 'view'} onChange={e => saveFam({ defaultAccess: e.target.value })}>{LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
        </div>
        <div className="pdef-b">
          <button className="ghost" onClick={() => window.confirm('Hide ALL your accounts from everyone (except admins)?') && setAll(null, 'private')}>🔒 Hide all from everyone</button>
          <button className="ghost" onClick={() => window.confirm('Make ALL your accounts read-only for everyone?') && setAll(null, 'view')}>👁 Everyone can view all</button>
        </div>
      </Card>

      <Card title="Who can see which account">
        {people.length > 0 && <details className="pdrop">
          <summary>👥 Members: {cols.length === people.length ? 'All' : cols.length === 0 ? 'None' : cols.map(m => m.name).join(', ')} <small className="muted">({cols.length}/{people.length})</small></summary>
          <div className="pdrop-m">
            <div className="pf-b"><button className="ghost" onClick={() => setPicked(people.map(m => m.uid))}>All</button>
              <button className="ghost" onClick={() => setPicked([])}>None</button>
              <button className="ghost" onClick={() => setPicked(people.filter(m => m.uid === uid).map(m => m.uid))}>Me</button></div>
            {people.map(m => <label key={m.uid} className="inline"><input type="checkbox" checked={shown.includes(m.uid)} onChange={() => togglePick(m.uid)} />{m.name}</label>)}
          </div>
        </details>}
        {!mine.length ? <p className="muted">No accounts yet.</p> : <div className="scroll"><table>
          <thead><tr><th>Account</th><th>Everyone</th>{cols.map(m => <th key={m.uid}>{m.name}</th>)}</tr>
            <tr><td className="muted">Set a whole column</td><td></td>{cols.map(m => <td key={m.uid}>
              <select value="" onChange={e => e.target.value && setAll(m.uid, e.target.value as Access)}><option value="">…</option>{LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>)}</tr></thead>
          <tbody>{mine.map(a => <tr key={a.id}>
            <td>{accLabel(a, bankList)}<br /><small className="muted">Owner: {members.find(m => m.uid === a.userId)?.name ?? '—'}</small></td>
            <td><select value={a.access ?? 'view'} onChange={e => setSharing(a.id, e.target.value as Access, a.shared)}>{LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
            {cols.map(m => <td key={m.uid}>{m.uid === a.userId ? <span className="muted">Owner</span> :
              <select value={a.shared?.[m.uid] ?? ''} onChange={e => setOne(a, m.uid, e.target.value)}>
                <option value="">Default</option>{LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</td>)}
          </tr>)}</tbody></table></div>}
      </Card>

      <Card title="Items without an account">
        <p className="muted" style={{ marginTop: 0 }}>FDs, policies, investments and recurring items that have <b>no account</b>. Private to you unless you switch a person on.</p>
        <div className="swlist">{people.filter(m => m.uid !== uid).map(m => {
          const on = shareFor.includes(m.uid)
          return <button key={m.uid} type="button" role="switch" aria-checked={on} className={'swrow' + (on ? ' on' : '')} onClick={() => toggleItems(m.uid)}>
            <span className="sw-av">{m.name.slice(0, 1).toUpperCase()}</span>
            <span className="sw-n"><b>{m.name}</b><small>{on ? 'Can see these items' : 'Hidden from them'}</small></span>
            <span className="sw-t"><i /></span>
          </button>
        })}</div>
        {!people.some(m => m.uid !== uid) && <p className="muted">No other members yet.</p>}
        <p className="pnote">ℹ️ Changes stay local until you press Update. This hides data inside the app only — the database isn't encrypted per person, so keep the Admin role to people you trust.</p>
      </Card>
    </>
  )
}
