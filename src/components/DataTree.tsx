import { useMemo, useState } from 'react'
import { useFieldCatalog } from '../lib/fieldCatalog'
import { useInvTypes } from '../lib/invTypes'
import { useStore } from '../lib/store'

interface N { id: string; label: string; sub?: string; children?: N[]; refs?: string[] }

/** Tree of how the data is organised. Click a node: its ancestors, descendants and linked nodes light up. */
export default function DataTree() {
  const { data, members } = useStore()
  const inv = useInvTypes()
  const cat = useFieldCatalog()
  const [sel, setSel] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({ root: true })

  const root = useMemo<N>(() => {
    const usedBy = (items: { extras?: Record<string, string> }[], k: string) => items.filter(x => x.extras && k in x.extras).length
    const extraKeys = (items: { extras?: Record<string, string> }[]) => [...new Set(items.flatMap(x => Object.keys(x.extras ?? {})))].map(k => 'fld:' + k)
    const kinds = [...new Set(data.deposits.map(d => d.kind))]
    return { id: 'root', label: '🏠 Family finance', children: [
      { id: 'people', label: '👪 People', sub: `${members.length}`, children: members.map(m => ({
        id: 'u:' + m.uid, label: m.name, sub: `${data.accounts.filter(a => a.userId === m.uid).length} accounts`,
        refs: [...new Set(data.accounts.filter(a => a.userId === m.uid).map(a => 'b:' + a.bankId))] })) },
      { id: 'banks', label: '🏦 Banks', sub: `${data.banks.length}`, children: data.banks.map(b => ({
        id: 'b:' + b.id, label: b.name,
        children: data.accounts.filter(a => a.bankId === b.id).map(a => ({ id: 'a:' + a.id, label: `${a.type} ${a.last4 ? '…' + a.last4 : ''}`, refs: ['u:' + a.userId] })) })) },
      { id: 'inv', label: '📈 Investments', sub: `${data.investments.length}`, children: inv.types.map(t => {
        const items = data.investments.filter(i => i.instrument === t.name)
        return { id: 'it:' + t.name, label: t.name, sub: `${items.length} items`, refs: extraKeys(items),
          children: t.fields.map(f => ({ id: 'if:' + t.name + f.id, label: f.label, sub: f.type })) } }) },
      { id: 'dep', label: '🏛 Deposits & policies', sub: `${data.deposits.length}`, children: kinds.map(k => {
        const items = data.deposits.filter(d => d.kind === k)
        return { id: 'dk:' + k, label: k, sub: `${items.length} items`, refs: extraKeys(items),
          children: items.map(d => ({ id: 'd:' + d.id, label: d.name, refs: [...(d.accountId ? ['a:' + d.accountId] : []), 'u:' + d.userId] })) } }) },
      { id: 'mod', label: '🧩 Custom types', sub: `${data.models.length}`, children: data.models.map(m => ({
        id: 'm:' + m.id, label: `${m.icon} ${m.name}`, sub: `${data.records.filter(r => r.modelId === m.id).length} records`,
        children: m.fields.map(f => ({ id: 'mf:' + m.id + f.id, label: f.label, sub: f.type, refs: f.type === 'account' ? ['banks'] : [] })) })) },
      { id: 'fld', label: '🔖 Field catalog', sub: `${cat.all.length}`, children: [...new Set(cat.all.map(f => f.group))].map(g => ({
        id: 'fg:' + g, label: g, children: cat.all.filter(f => f.group === g).map(f => ({
          id: 'fld:' + f.key, label: f.label, sub: `${f.type} · used ${usedBy(data.investments, f.key) + usedBy(data.deposits, f.key)}×` })) })) },
    ] }
  }, [data, members, inv.types, cat.all])

  // highlight = selected node + ancestors + descendants + anything linked in either direction
  const hi = useMemo(() => {
    const set = new Set<string>(); if (!sel) return set
    const idx = new Map<string, { n: N; parent?: string }>()
    const walk = (n: N, parent?: string) => { idx.set(n.id, { n, parent }); n.children?.forEach(c => walk(c, n.id)) }
    walk(root)
    const up = (id?: string) => { while (id) { set.add(id); id = idx.get(id)?.parent } }
    const down = (n: N) => { set.add(n.id); n.children?.forEach(down) }
    const s = idx.get(sel); if (!s) return set
    up(sel); down(s.n)
    s.n.refs?.forEach(r => up(r))
    idx.forEach(({ n }) => { if (n.refs?.includes(sel)) up(n.id) })
    return set
  }, [sel, root])

  const row = (n: N, depth: number): JSX.Element => {
    const kids = !!n.children?.length, isOpen = open[n.id] || (!!sel && hi.has(n.id) && kids)
    const on = hi.has(n.id), dim = !!sel && !on
    return (
      <div key={n.id}>
        <div onClick={() => { setSel(sel === n.id ? '' : n.id); if (kids) setOpen({ ...open, [n.id]: !open[n.id] }) }}
          style={{ paddingLeft: depth * 18 + 6, cursor: 'pointer', opacity: dim ? .35 : 1, borderLeft: `3px solid ${on ? 'var(--brand)' : 'var(--line)'}`,
            background: n.id === sel ? 'var(--surface2)' : undefined, fontWeight: n.id === sel ? 700 : 400, padding: '.2rem .4rem .2rem ' + (depth * 18 + 6) + 'px' }}>
          {kids ? (isOpen ? '▾ ' : '▸ ') : '• '}{n.label} {n.sub && <span className="muted">· {n.sub}</span>}
          {!!n.refs?.length && <span className="muted" title="Linked to other branches"> 🔗{n.refs.length}</span>}
        </div>
        {kids && isOpen && n.children!.map(c => row(c, depth + 1))}
      </div>
    )
  }
  return <div>{row(root, 0)}<p className="muted">Click any node to highlight its branch (parents, children and 🔗 linked items). Click again to clear.</p></div>
}
