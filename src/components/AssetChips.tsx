import { useStore } from '../lib/store'

const ICON: Record<string, string> = { FD: '🏛️', RD: '🔁', PPF: '🏦', Bond: '📜', Policy: '🛡️', 'Savings scheme': '🐖', Other: '📦', 'Mutual fund': '📊', MF: '📊', Stocks: '📈', Stock: '📈', Gold: '🪙', 'Real estate': '🏠', Crypto: '₿' }
export const assetIcon = (k: string) => ICON[k] ?? Object.entries(ICON).find(([n]) => k.toLowerCase().includes(n.toLowerCase()))?.[1] ?? '💼'

/** Kinds of deposits and investments that exist, with how many of each. */
export function useAssetKinds(only?: 'deposit') {
  const { data } = useStore()
  const m = new Map<string, number>()
  data.deposits.filter(d => (d.status ?? 'active') === 'active').forEach(d => m.set(d.kind, (m.get(d.kind) ?? 0) + 1))
  if (only !== 'deposit') data.investments.filter(i => (i.status ?? 'active') === 'active').forEach(i => m.set(i.instrument, (m.get(i.instrument) ?? 0) + 1))
  return [...m].sort((a, b) => b[1] - a[1])
}

export function AssetChips({ value, onChange, only }: { value: string[]; onChange: (v: string[]) => void; only?: 'deposit' }) {
  const kinds = useAssetKinds(only)
  if (!kinds.length) return null
  const toggle = (k: string) => onChange(value.includes(k) ? value.filter(x => x !== k) : [...value, k])
  return (
    <div className="achips" role="group" aria-label="Asset type">
      <button className={!value.length ? 'on' : ''} onClick={() => onChange([])}><span className="cb">{!value.length ? '✓' : ''}</span>🧺 All</button>
      {kinds.map(([k, n]) => <button key={k} className={value.includes(k) ? 'on' : ''} aria-pressed={value.includes(k)} onClick={() => toggle(k)}><span className="cb">{value.includes(k) ? '✓' : ''}</span>{assetIcon(k)} {k}<i>{n}</i></button>)}
    </div>
  )
}
