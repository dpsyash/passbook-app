import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

type Sort = { col: number; dir: 1 | -1 }
const saved = new Map<string, Sort>()

const cellValue = (td: Element | undefined): number | string => {
  const t = (td?.getAttribute('data-sort') ?? td?.textContent ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10)
  const m = /^(owes\s*)?([−+-])?\s*₹?\s*([\d,]+(?:\.\d+)?)\s*(?:\/mo|%|d|m)?$/.exec(t)
  if (m) return (m[2] === '−' || m[2] === '-' ? -1 : 1) * Number(m[3].replace(/,/g, ''))
  return t.toLowerCase()
}

function apply(table: HTMLTableElement, s: Sort) {
  const body = table.tBodies[0]; if (!body) return
  const rows = [...body.rows]
  const sorted = rows.map((r, i) => ({ r, i, v: cellValue(r.cells[s.col]) })).sort((a, b) => {
    const x = a.v, y = b.v
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : typeof x === 'number' ? -1 : typeof y === 'number' ? 1 : String(x).localeCompare(String(y), undefined, { numeric: true })
    return (c || a.i - b.i) * s.dir
  })
  if (sorted.every((e, k) => e.r === rows[k])) return
  sorted.forEach(e => body.appendChild(e.r))
}

function mark(table: HTMLTableElement, s?: Sort) {
  [...(table.tHead?.rows[0]?.cells ?? [])].forEach((th, i) => th.setAttribute('data-sorted', s && s.col === i ? (s.dir === 1 ? 'asc' : 'desc') : ''))
}

/** Click any column header to sort that table (click again to reverse). Sorting survives re-renders. */
export function useTableSort() {
  const { pathname } = useLocation()
  useEffect(() => {
    const key = (t: HTMLTableElement) => `${pathname}#${[...document.querySelectorAll('table')].indexOf(t)}`
    const prep = () => document.querySelectorAll<HTMLTableElement>('table').forEach(t => {
      t.querySelectorAll<HTMLButtonElement>('td button').forEach(b => b.classList.toggle('del', /delete|remove|erase|close|reverse|block/i.test(b.textContent ?? '') && !/unblock|reopen/i.test(b.textContent ?? '')))
      const heads = t.tHead?.rows[0]?.cells; if (!heads || t.dataset.nosort !== undefined) return
      ;[...heads].forEach(th => { if (th.textContent?.trim()) th.classList.add('sortable') })
      const s = saved.get(key(t)); if (s) { apply(t, s); mark(t, s) }
    })
    const onClick = (e: MouseEvent) => {
      const th = (e.target as HTMLElement).closest('th'); if (!th || (e.target as HTMLElement).closest('button,a,input,select')) return
      const t = th.closest('table'); if (!t || t.dataset.nosort !== undefined || !th.classList.contains('sortable')) return
      const col = (th as HTMLTableCellElement).cellIndex, k = key(t), prev = saved.get(k)
      const s: Sort = { col, dir: prev && prev.col === col ? (prev.dir === 1 ? -1 : 1) : 1 }
      saved.set(k, s); apply(t, s); mark(t, s)
    }
    let busy = false
    const obs = new MutationObserver(() => { if (busy) return; busy = true; requestAnimationFrame(() => { prep(); busy = false }) })
    obs.observe(document.body, { childList: true, subtree: true })
    document.addEventListener('click', onClick)
    prep()
    return () => { obs.disconnect(); document.removeEventListener('click', onClick) }
  }, [pathname])
}
