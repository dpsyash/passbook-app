export type TxnType = 'income' | 'expense' | 'investment' | 'bill' | 'emi' | 'transfer' | 'adjustment'
export type AccountType = 'savings' | 'current' | 'credit_card' | 'loan' | 'investment'

export interface Member { uid: string; name: string; email: string; role: 'admin' | 'member' | 'viewer'; familyKey: string; userKey: string; managed?: boolean; details?: Person }
/** A family member without a login (child, parent…), kept in the shared data. */
export interface Person {
  id: string; name: string; note?: string
  dob?: string; gender?: 'Male' | 'Female' | 'Other'; relation?: string; phone?: string
}
export const RELATIONS = ['Self', 'Spouse', 'Father', 'Mother', 'Son', 'Daughter', 'Brother', 'Sister', 'Grandfather', 'Grandmother', 'Uncle', 'Aunt', 'Other']
export interface Family { id: string; name: string; createdBy: string }
export interface Bank { id: string; name: string; closed?: boolean }
export interface Account {
  id: string; userId: string; bankId: string; name: string
  type: AccountType; last4: string; opening: number; openedOn?: string
  /** What everyone else in the family can do with this account (default 'view'). */
  access?: Access
  /** Related accounts (e.g. savings account paying a loan). */
  linked?: string[]
  accountNo?: string; rate?: number; note?: string
  /** Change log: number, interest rate, opening amount, etc. */
  log?: { date: string; field: string; from: string; to: string }[]
  /** Per-member overrides of `access`, keyed by userKey. */
  shared?: Record<string, Access>
  /** Ownership handover log. */
  history?: { date: string; from: string; to: string; by: string }[]
  /** Closed accounts keep all their transactions and history but can't take new entries. */
  closedOn?: string
  /** Archived (deleted) accounts are hidden everywhere, with all their entries, unless 'Show archived' is on. */
  archivedOn?: string
  /** Credit card: limit, statement day and payment due day (1-28). */
  limit?: number; statementDay?: number; dueDay?: number
  /** Debit cards attached to a savings/current account. */
  debitCards?: { id: string; label: string; last4: string; expiry?: string; blocked?: boolean }[]
}
export type Access = 'private' | 'view' | 'edit'
export interface Txn {
  id: string; accountId: string; userId: string; date: string; amount: number
  direction: 'in' | 'out'; type: TxnType; category: string; note: string; tags: string[]
  /** `date` is when it happened; these record when it was entered / last edited in the app. */
  createdAt?: string; updatedAt?: string
  /** Posted entries are never deleted: a correction is a reversal entry that points back here. */
  reversalOf?: string; reversedBy?: string
  /** Both legs of a transfer between own accounts share this id. */
  transferId?: string
  /** On a loan account credit made by an EMI or part-payment: how it split. */
  emiSplit?: { principal: number; interest: number }
  /** Audit trail of the (non-monetary) edits made after posting. */
  log?: { at: string; by: string; field: string; from: string; to: string }[]
}
export interface Emi {
  id: string; userId: string; accountId: string; title: string; principal: number
  rate: number; tenure: number; monthly: number; dueDay: number; loanAccountId?: string; billDate?: string; freq?: 'weekly'|'monthly'|'quarterly'|'halfyearly'|'yearly'|'custom'; every?: number; startDate: string; paid: number; auto?: boolean
  status?: 'active' | 'paused' | 'closed'
  /** Overrides the computed date of the next instalment. */
  nextDue?: string
  /** Remind-me-later: hide the reminder until this date. */
  snooze?: string
  /** Every change to the EMI amount/tenure, oldest first. The first entry is the opening EMI. */
  revisions?: EmiRevision[]
}
export interface EmiRevision { date: string; kind: 'opening' | 'part-payment' | 'review'; emi: number; tenure: number; outstanding?: number; prepaid?: number; note?: string }
export interface Investment {
  id: string; userId: string; name: string; instrument: string
  invested: number; current: number; date: string; accountId?: string
  status?: Status; closedDate?: string; closedAmount?: number; note?: string
}
export type Status = 'active' | 'closed' | 'matured'
export interface Deposit {
  id: string; userId: string; bankId: string; kind: 'FD' | 'RD' | 'PPF' | 'Savings scheme' | 'Other'
  name: string; principal: number; monthly: number; rate: number; tenure?: number; accountId?: string
  startDate: string; maturityDate: string; maturityAmount: number; autoPay: boolean
  status?: Status; closedDate?: string; closedAmount?: number; note?: string
  /** The deposit's own account (type investment), linked to the savings account in accountId. */
  fdAccountId?: string
}
export interface Data {
  banks: Bank[]; accounts: Account[]; txns: Txn[]; emis: Emi[]; recurring: Recurring[]; investments: Investment[]; deposits: Deposit[]; people: Person[]; events: CalEvent[]; settings: UserSettings[]; activity: Activity[]
}

/** One line of the family audit trail: a sign-in or a data update. */
export interface Activity {
  id: string; at: string; uid: string; name: string; kind: 'login' | 'update'
  summary: string; device?: string
  details?: { coll: string; kind: 'added' | 'changed' | 'removed'; label: string }[]
}

export const TXN_TYPES: TxnType[] = ['income', 'expense', 'investment', 'bill', 'emi', 'transfer']
export const ACCOUNT_TYPES: AccountType[] = ['savings', 'current', 'credit_card', 'loan', 'investment']

/** A repeating transaction (salary, rent, subscription…). Amount changes are revisions; already-posted transactions never change. */
export interface Recurring {
  id: string; userId: string; accountId: string; title: string; category: string
  direction: 'in' | 'out'; type: TxnType
  freq: 'weekly' | 'monthly' | 'quarterly' | 'halfyearly' | 'yearly' | 'custom'; every?: number
  startDate: string; endDate?: string; active: boolean
  /** posted = number of occurrences already added to the passbook */
  posted: number
  revisions: { from: string; amount: number; note?: string }[]
  /** One-off changes to a single occurrence (key = occurrence index). Never affects other occurrences. */
  overrides?: Record<string, { amount?: number; date?: string; note?: string }>
}

/** A calendar event / reminder. `link` ties it to a ledger item (EMI, recurring plan, account, deposit or a posted transaction). */
export interface CalEvent {
  id: string; userId: string; title: string; date: string; time?: string; note?: string
  amount?: number; done?: boolean; paidOn?: string[]
  /** One-off changes to a single occurrence of a repeating event (key = original date). */
  overrides?: Record<string, { amount?: number; note?: string }>
  repeat?: 'none' | 'monthly' | 'yearly'
  link?: { kind: 'emi' | 'recurring' | 'account' | 'deposit' | 'txn'; id: string }
}

export type ThemeMode = 'light' | 'dark'
/** One JSON blob per user (id = user uid) holding personal app settings; add new keys here as needed. */
export interface UserSettings { id: string; theme?: ThemeMode; updatedAt?: string; [key: string]: unknown }
