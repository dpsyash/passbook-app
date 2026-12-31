import { useState } from 'react'
import { Card } from './ui'
import { isAdmin, setHideBal, setSharing, useStore } from '../lib/store'
import { useAuth } from '../lib/auth'
import type { Access } from '../lib/types'

const L: Record<string, string> = { private: '🔒 Hidden', items: '🔗 Linked only', view: '👁 View', edit: '✏️ Edit', txedit: '🧾 Edit + txns' }

/** One person's own accounts × the other members: who gets which access, with a member filter for the columns. */
export default function AccountAccessMatrix({ ownerUid }: { ownerUid: string }) {
  const { data, members } = useStore()
  const { me } = useAuth()
  const [cols, setCols] = useState<string[] | null>(null)
  const accs = data.accounts.filter(a => a.userId === ownerUid && !a.closedOn)
  const people = members.filter(m => !m.managed && m.uid !== ownerUid)
  const cp = people.filter(m => !cols || cols.includes(m.uid))
  const can = isAdmin() || ownerUid === me?.uid
  const lv = (a: (typeof accs)[number], u: string): Access => a.shared?.[u] ?? a.access ?? 'view'
  if (!accs.length || !people.length) return null
  return (
    <Card title="🏦 Who can see these accounts">
      <p className="muted small" style={{ marginTop: 0 }}>Pick a level for each member on each account. Owners and admins always see everything. Hiding specific transactions is on each account's sharing tab.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '0 0 8px' }}>
        <span className="muted">Show members:</span>
        {people.map(m => <label key={m.uid} className="inline" style={{ gap: 4 }}><input type="checkbox" checked={!cols || cols.includes(m.uid)} onChange={e => { const cur = cols ?? people.map(x => x.uid); setCols(e.target.checked ? [...cur, m.uid] : cur.filter(x => x !== m.uid)) }} />{m.name}</label>)}
        <button className="ghost" onClick={() => setCols(null)}>All</button><button className="ghost" onClick={() => setCols([])}>None</button>
      </div>
      {!cp.length ? <p className="muted">Tick a member above.</p> : <div className="scroll"><table><thead><tr><th>Account</th>{cp.map(m => <th key={m.uid}>{m.name}</th>)}</tr></thead><tbody>
        {accs.map(a => <tr key={a.id}><td><b>{a.name}</b>{a.last4 ? ` ••${a.last4}` : ''}</td>{cp.map(m => <td key={m.uid}>
          <select disabled={!can} value={lv(a, m.uid)} onChange={e => setSharing(a.id, a.access, { ...(a.shared ?? {}), [m.uid]: e.target.value as Access })}>{Object.entries(L).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <label className="inline" style={{ gap: 4, fontSize: '.78rem' }}><input type="checkbox" disabled={!can || lv(a, m.uid) === 'private' || lv(a, m.uid) === 'items'} checked={!!a.hideBal?.includes(m.uid)} onChange={e => setHideBal(a.id, e.target.checked ? [...(a.hideBal ?? []), m.uid] : (a.hideBal ?? []).filter(x => x !== m.uid))} />hide balance</label>
        </td>)}</tr>)}</tbody></table></div>}
    </Card>
  )
}
