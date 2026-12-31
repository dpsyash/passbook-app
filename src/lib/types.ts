export type TxnType = 'income' | 'expense' | 'investment' | 'bill' | 'emi' | 'transfer' | 'adjustment'
export type AccountType = 'savings' | 'current' | 'credit_card' | 'loan' | 'investment'

export interface Member { uid: string; name: string; email: string; role: 'admin' | 'member' | 'viewer'; familyKey: string; userKey: string; managed?: boolean; details?: Person; otpUntil?: number; inv?: string; sessions?: Record<string, { n?: number; name?: string; at: number; last: number; device: string; tz?: string; lang?: string; info?: Record<string, string> }>; lastSeen?: number }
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
  /** Transactions hidden from specific members even if they can see the account. Key: a category, '@in' (all income) or '@out' (all spends); value: member uids. */
  /** Members who may see this account's transactions but never its balance, totals or opening amount. */
  hideBal?: string[]
  /** Runtime only: the signed-in user is not allowed to see this account's balance. */
  balHidden?: boolean
  hideTx?: Record<string, string[]>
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
/** 'items': the account and what's linked to it (FD / RD, EMI, investments, cards) are visible, but not its balance or passbook. */
/** 'edit': manage the account and add entries. 'txedit': also change or reverse existing entries. */
export type Access = 'private' | 'items' | 'view' | 'edit' | 'txedit'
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
export interface EmiRevision { date: string; kind: 'opening' | 'part-payment' | 'review'; emi: number; tenure: number; outstanding?: number; prepaid?: number; note?: string; txnId?: string }
export interface Investment {
  /** Estimated from salary slips only; not stored. */
  auto?: boolean
  id: string; userId: string; name: string; instrument: string
  invested: number; current: number; date: string; accountId?: string
  status?: Status; closedDate?: string; closedAmount?: number; note?: string
  /** Dated balance snapshots (lump sums from a passbook); the latest equals current. */
  marks?: { date: string; amount: number }[]
  /** Values of the fields defined by this instrument type (see lib/invTypes). */
  details?: Record<string, string | number | boolean>
  /** Whom it is for / held in the name of, nominee and the event or goal it relates to. */
  /** Extra fields chosen from the field catalog (lib/fieldCatalog): key → value. */
  extras?: Record<string, string>
}
export type Status = 'active' | 'closed' | 'matured'
export interface Deposit {
  id: string; userId: string; bankId: string; kind: 'FD' | 'RD' | 'PPF' | 'Bond' | 'Policy' | 'Savings scheme' | 'Other'
  name: string; principal: number; monthly: number; rate: number; tenure?: number; accountId?: string
  startDate: string; maturityDate: string; maturityAmount: number; autoPay: boolean
  status?: Status; closedDate?: string; closedAmount?: number; note?: string
  /** The deposit's own account (type investment), linked to the savings account in accountId. */
  fdAccountId?: string
  extras?: Record<string, string>
  /** Scheduled payouts (bond coupons, interest, principal back, policy bonuses…) credited to payoutAccountId (default: accountId). */
  payouts?: Payout[]; payoutAccountId?: string
  /** Policy: premium per period, paid from the linked account. Sum assured / maturity benefit is maturityAmount. */
  premium?: number; premiumFreq?: 'monthly' | 'quarterly' | 'halfyearly' | 'yearly'
}
export interface Payout { id: string; date: string; interest: number; principal: number; note?: string; paid?: string }
export interface Data {
  banks: Bank[]; accounts: Account[]; txns: Txn[]; emis: Emi[]; recurring: Recurring[]; investments: Investment[]; deposits: Deposit[]; people: Person[]; events: CalEvent[]; settings: UserSettings[]; activity: Activity[]; models: Model[]; records: Rec[]; salary: SalarySlip[]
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
  /** Auto-pay: when set, each occurrence moves money from accountId to this account (a two-legged transfer). */
  toAccountId?: string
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

/** A user-defined data type (e.g. Gold, Land, Insurance) with its own fields. Records of it are shown as flexible cards. */
export interface FieldDef { id: string; label: string; type: 'text' | 'number' | 'money' | 'date' | 'select' | 'checkbox' | 'account'; options?: string[]; required?: boolean; /** Investment types: quantity × buy price = invested, quantity × current price = current value. */ role?: 'qty' | 'buy' | 'now' }
/** One month's salary slip. net = gross − employee deductions; employer EPF / NPS sit on top of gross (together they make the CTC). */
export interface SalarySlip {
  id: string; userId: string; month: string; employer: string; role?: string
  basic: number; hra: number; allowances: number; bonus: number
  epfEmp: number; epfEr: number; npsEmp: number; npsEr: number
  pt: number; tds: number; otherDed: number
  gross: number; net: number
  /** Extra lines of your own: earn = extra payout (adds to gross), cut = extra deduction, employer = paid by employer on top (CTC only). */
  custom?: { id: string; label: string; amount: number; kind: 'earn' | 'cut' | 'employer' }[]
  accountId?: string; txnId?: string; note?: string
}
export interface Model { id: string; name: string; icon: string; fields: FieldDef[]; updatedAt?: string }
export interface Rec {
  id: string; modelId: string; userId: string; name: string
  values: Record<string, string | number | boolean>; accountId?: string; note?: string; createdAt?: string
}
