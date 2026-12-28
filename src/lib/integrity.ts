import { Data, Member } from './types'

export interface Issue { level: 'fix' | 'manual'; kind: string; text: string }

/** Pure: returns the repaired data and the list of problems found. */
export function checkIntegrity(d: Data, members: Member[]): { issues: Issue[]; fixed: Data } {
  const issues: Issue[] = []
  const acc = new Map(d.accounts.map(a => [a.id, a]))
  const bankIds = new Set(d.banks.map(b => b.id)), userIds = new Set(members.map(m => m.uid))
  const nm = (a: { name: string }) => a.name || '(unnamed)'
  const count: Record<string, number> = {}
  const bump = (k: string, text: string, level: Issue['level']) => { count[k] = (count[k] ?? 0) + 1; if (count[k] <= 1) issues.push({ level, kind: k, text }) ; else { const i = issues.find(x => x.kind === k)!; i.text = text.replace(/^\d+/, String(count[k])) } }

  d.accounts.forEach(a => {
    if (!bankIds.has(a.bankId)) bump('acc-bank', `1 account has no valid bank (${nm(a)}) — edit it and pick a bank`, 'manual')
    if (!userIds.has(a.userId)) bump('acc-user', `1 account has no valid person (${nm(a)}) — hand it over to someone`, 'manual')
  })
  const txns = d.txns.map(t => {
    const a = acc.get(t.accountId)
    if (!a) { bump('txn-orphan', `1 transaction points to a deleted account — delete it or re-create the account`, 'manual'); return t }
    if (t.userId !== a.userId) { bump('txn-user', `1 transaction shows a different person than its account owner — fixed to the account owner`, 'fix'); return { ...t, userId: a.userId } }
    return t
  })
  const dupIds = d.txns.length - new Set(d.txns.map(t => t.id)).size
  if (dupIds) issues.push({ level: 'manual', kind: 'txn-dup', text: `${dupIds} transactions share an id with another` })
  const clear = <T extends { accountId?: string }>(list: T[], kind: string, what: string) => list.map(x => {
    if (x.accountId && !acc.has(x.accountId)) { bump(kind, `1 ${what} links to a deleted account — link cleared`, 'fix'); return { ...x, accountId: '' } }
    return x
  })
  const emis = clear(d.emis, 'emi-acc', 'EMI / bill').map(e => e.loanAccountId && !acc.has(e.loanAccountId) ? (bump('emi-loan', '1 EMI links to a deleted loan account — link cleared', 'fix'), { ...e, loanAccountId: undefined }) : e)
  const recurring = clear(d.recurring, 'rec-acc', 'recurring entry')
  const deposits = clear(d.deposits, 'dep-acc', 'FD / RD')
  const investments = clear(d.investments, 'inv-acc', 'investment')
  const accounts = d.accounts.map(a => {
    const linked = (a.linked ?? []).filter(i => i !== a.id && acc.has(i))
    if (linked.length !== (a.linked ?? []).length) { bump('acc-link', `1 account has links to deleted accounts — links cleaned`, 'fix'); return { ...a, linked } }
    return a
  })
  return { issues, fixed: { ...d, txns, emis, recurring, deposits, investments, accounts } }
}
