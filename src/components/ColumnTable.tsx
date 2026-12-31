import { useState } from 'react'
import MemberPicker from './MemberPicker'
import { inr } from '../lib/utils'

export interface Col<T> { id: string; label: string; num?: boolean; money?: boolean; sum?: boolean; get: (r: T) => string | number }

/** Table whose columns the user chooses; callers build the column list from the data so nothing is fixed. */
export default function ColumnTable<T>({ rows, cols, defaults, rowKey, title = 'Table' }: { rows: T[]; cols: Col<T>[]; defaults: string[]; rowKey: (r: T) => string; title?: string }) {
  const [pick, setPick] = useState<string[] | null>(defaults)
  const on = pick ?? cols.map(c => c.id)
  const cs = cols.filter(c => on.includes(c.id))
  const show = (c: Col<T>, v: string | number) => (c.money ? inr(Number(v)) : v)
  return (
    <>
      <div className="row between" style={{ marginTop: 10 }}><b>{title}</b><MemberPicker noun="columns" icon="🧱" people={cols.map(c => ({ uid: c.id, name: c.label }))} value={pick} onChange={setPick} /></div>
      <div className="tablewrap"><table className="stbl"><thead><tr>{cs.map(c => <th key={c.id} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={rowKey(r)}>{cs.map(c => <td key={c.id} className={c.num ? 'num' : ''}>{show(c, c.get(r))}</td>)}</tr>)}</tbody>
        {cs.some(c => c.sum) && <tfoot><tr>{cs.map((c, i) => <td key={c.id} className={c.num ? 'num' : ''}><b>{c.sum ? show(c, rows.reduce((a, r) => a + Number(c.get(r)), 0)) : i === 0 ? 'Total' : ''}</b></td>)}</tr></tfoot>}
      </table></div>
    </>
  )
}
