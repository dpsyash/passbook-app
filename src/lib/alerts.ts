import { useEffect, useRef, useState } from 'react'
import type { Data } from './types'
import { addMonths, daysUntil, inr, nextDueOf, premiumDates, today } from './utils'
import { lowBalances } from './forecast'
import { getState, upsert } from './store'
import { dueOf } from '../components/Recurring'

export interface Alert { id: string; icon: string; kind: string; title: string; date: string; days: number; amount: number; to: string }

const SOUND_KEY = 'passbook:alert-sound'
const NOTIF_KEY = 'passbook:alert-notify'
const SEEN_KEY = 'passbook:alert-seen'

/** Everything due within `window` days (or overdue). */
export function computeAlerts(data: Data, window = 3): Alert[] {
  const out: Alert[] = []
  const add = (id: string, icon: string, kind: string, title: string, date: string, amount: number, to: string) => {
    const days = daysUntil(date)
    if (days <= window) out.push({ id: `${id}:${date}`, icon, kind, title, date, days, amount, to })
  }
  data.emis.filter(e => (e.status ?? 'active') === 'active' && e.paid < e.tenure && !(e.snooze && e.snooze > today()))
    .forEach(e => add(`emi-${e.id}`, '📅', 'EMI / bill', e.title, nextDueOf(e), e.monthly, '/bills'))
  data.deposits.filter(d => (d.status ?? 'active') === 'active').forEach(d => {
    add(`mat-${d.id}`, '🏧', `${d.kind} maturity`, d.name, d.maturityDate, d.maturityAmount, '/wealth')
    ;(d.payouts ?? []).filter(p => !p.paid).forEach(p => add(`pay-${d.id}-${p.id}`, '💰', p.date < today() ? `${d.kind} payout overdue` : `${d.kind} payout`, d.name, p.date, p.interest + p.principal, '/deposits'))
    premiumDates(d, today(), addMonths(today(), 12)).slice(0, 1).forEach(dt => add(`prem-${d.id}`, '🛡', 'Policy premium', d.name, dt, d.premium ?? 0, '/deposits'))
    if (d.kind === 'RD' && d.maturityDate >= today()) {
      const day = Number(d.startDate.slice(8, 10))
      let dt = today().slice(0, 8) + String(day).padStart(2, '0')
      if (dt < today()) dt = addMonths(dt, 1)
      add(`rd-${d.id}`, '🏦', 'RD instalment', d.name, dt, d.monthly, '/wealth')
    }
  })
  data.accounts.filter(a => a.type === 'credit_card' && a.dueDay && !a.closedOn).forEach(a => {
    const t = today(); const dd = String(Math.min(28, a.dueDay!)).padStart(2, '0')
    let dt = t.slice(0, 8) + dd
    if (dt < t) dt = addMonths(dt, 1)
    add(`card-${a.id}`, '💳', 'Card bill', a.name, dt, 0, '/accounts/' + a.id)
  })
  data.recurring.filter(r => r.active && r.direction === 'out').forEach(r =>
    add(`rec-${r.id}`, '🔁', 'Recurring', r.title, dueOf(r, r.posted), r.revisions[r.revisions.length - 1]?.amount ?? 0, '/bills'))
  const snz = (data.settings.find(x => x.id === 'family') as { alertSnooze?: Record<string, string> } | undefined)?.alertSnooze ?? {}
  lowBalances(data, 14).forEach(l => out.push({ id: `low-${l.accountId}:${l.date}`, icon: '⚠️', kind: 'Low balance', title: `${l.name} short by ${inr(l.short)} (${l.trigger})`, date: l.date, days: daysUntil(l.date), amount: l.short, to: '/accounts/' + l.accountId }))
  return out.filter(a => !(snz[a.id] && snz[a.id] > today())).sort((a, b) => a.days - b.days)
}

/** Snooze (until a date) or mark done (forever) one reminder occurrence; stored in the database, so it follows you across devices. */
export function setAlertState(id: string, until: string | null) {
  const fam = getState().data.settings.find(x => x.id === 'family') ?? { id: 'family' }
  const cur = { ...((fam as { alertSnooze?: Record<string, string> }).alertSnooze ?? {}) }
  if (until) cur[id] = until; else delete cur[id]
  upsert('settings', { ...fam, alertSnooze: cur, updatedAt: new Date().toISOString() })
}

export const whenText = (d: number) => d < 0 ? `overdue by ${-d}d` : d === 0 ? 'due today' : d === 1 ? 'due tomorrow' : `due in ${d} days`

export const prefs = {
  sound: () => localStorage.getItem(SOUND_KEY) !== '0',
  setSound: (v: boolean) => localStorage.setItem(SOUND_KEY, v ? '1' : '0'),
  notify: () => localStorage.getItem(NOTIF_KEY) === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted',
  setNotify: (v: boolean) => localStorage.setItem(NOTIF_KEY, v ? '1' : '0'),
}

export function beep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx(); const t = ctx.currentTime
    ;[880, 1175].forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination)
      g.gain.setValueAtTime(0.0001, t + i * .18); g.gain.exponentialRampToValueAtTime(.25, t + i * .18 + .02); g.gain.exponentialRampToValueAtTime(.0001, t + i * .18 + .16)
      o.start(t + i * .18); o.stop(t + i * .18 + .17)
    })
    setTimeout(() => ctx.close(), 800)
  } catch { /* audio blocked until user interacts */ }
}

/** Fires sound + toast + browser notification once per item at 3 days, 1 day, due-today and overdue. */
export function useAlertWatcher(alerts: Alert[]) {
  const [toast, setToast] = useState<Alert[]>([])
  const key = alerts.map(a => a.id + a.days).join('|')
  const first = useRef(true)
  useEffect(() => {
    const seen: Record<string, number> = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}')
    const bucket = (d: number) => d < 0 ? 0 : d <= 1 ? d : 3
    const fresh = alerts.filter(a => seen[a.id] === undefined || bucket(a.days) < seen[a.id])
    if (!fresh.length) return
    fresh.forEach(a => { seen[a.id] = bucket(a.days) })
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen))
    setToast(fresh)
    if (prefs.sound()) beep()
    if (prefs.notify()) fresh.slice(0, 5).forEach(a => new Notification(`${a.icon} ${a.title} ${whenText(a.days)}`, { body: `${a.kind}${a.amount ? ' · ' + inr(a.amount) : ''} · ${a.date}`, tag: a.id }))
    first.current = false
    const t = setTimeout(() => setToast([]), 9000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { toast, dismiss: () => setToast([]) }
}
