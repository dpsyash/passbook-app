import { useState } from 'react'
import { useStore } from '../lib/store'
import { accLabel, nameOf } from '../lib/utils'
import type { Account } from '../lib/types'

export const isLoanType = (a: Account) => a.type === 'loan' || a.type === 'credit_card'
export const payable = (a: Account) => !isLoanType(a)
export const loansOnly = (a: Account) => a.type === 'loan'

/** Cascading Person → Bank → Account picker. `accounts` is the already-filtered candidate list. */
export default function AccountPicker({ accounts: all, value, onChange, label = 'Account', allowNone }: { accounts: Account[]; value: string; onChange: (id: string) => void; label?: string; allowNone?: string }) {
  const { data, members } = useStore()
  const accounts = all.filter(a => !a.closedOn || a.id === value)
  const cur = accounts.find(a => a.id === value)
  const [user, setUser] = useState(cur?.userId ?? '')
  const [bank, setBank] = useState(cur?.bankId ?? '')
  const users = [...new Set(accounts.map(a => a.userId))]
  const inUser = accounts.filter(a => !user || a.userId === user)
  const banks = [...new Set(inUser.map(a => a.bankId))]
  const list = inUser.filter(a => !bank || a.bankId === bank)
  const pickUser = (u: string) => { setUser(u); setBank(''); onChange('') }
  const pickBank = (b: string) => { setBank(b); onChange('') }
  return (
    <>
      <label>{label} — person<select value={user} onChange={e => pickUser(e.target.value)}><option value="">All people</option>{users.map(u => <option key={u} value={u}>{nameOf.user(members, u)}</option>)}</select></label>
      <label>{label} — bank<select value={bank} onChange={e => pickBank(e.target.value)}><option value="">All banks</option>{banks.map(b => <option key={b} value={b}>{nameOf.bank(data.banks, b)}</option>)}</select></label>
      <label>{label}<select value={value} onChange={e => onChange(e.target.value)} required={!allowNone}>
        <option value="">{allowNone ?? (list.length ? '— choose —' : 'No matching account')}</option>
        {list.map(a => <option key={a.id} value={a.id}>{accLabel(a, data.banks)}</option>)}
      </select></label>
    </>
  )
}
