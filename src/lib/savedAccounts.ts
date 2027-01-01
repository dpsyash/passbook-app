/** Accounts that have signed in on this device (no secrets — just names), for one-tap selection on the login screen. */
export interface SavedAccount { name: string; email: string; familyName: string; role: string; kind: 'code' | 'email' }
const K = 'passbook:accounts'

export function savedAccounts(): SavedAccount[] {
  try { return JSON.parse(localStorage.getItem(K) ?? '[]') } catch { return [] }
}
export function rememberAccount(a: SavedAccount) {
  const rest = savedAccounts().filter(x => x.email !== a.email)
  localStorage.setItem(K, JSON.stringify([a, ...rest].slice(0, 6)))
}
export function forgetAccount(email: string) {
  localStorage.setItem(K, JSON.stringify(savedAccounts().filter(x => x.email !== email)))
}
