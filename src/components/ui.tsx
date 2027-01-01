import { lockApp } from './PinLock'
import { hasPin } from '../lib/pin'
import { isCodeLogin, syncDirectory } from '../lib/memberLogin'
import { sessionNumber } from '../lib/sessions'
import React, { ReactNode, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useSyncPrefs } from '../lib/syncPrefs'
import { clearError, dirtyCount, getState, push, refresh, useStore } from '../lib/store'
import { autoPostEmis } from '../pages/Emis'
import { autoPostRecurring } from './Recurring'
import { accLabel, addDays, daysUntil, Filters, nextDueOf, noFilters, today } from '../lib/utils'
import { TXN_TYPES } from '../lib/types'
import { useTableSort } from '../lib/tableSort'
import { Alert, beep, computeAlerts, prefs, setAlertState, useAlertWatcher, whenText } from '../lib/alerts'
import { inr } from '../lib/utils'

const groups: [string, [string, string, string][]][] = [
  ['Overview', [['/home', '🏠', 'Home'], ['/', '📊', 'Dashboard'], ['/insights', '🔮', 'Insights'], ['/networth', '💎', 'Net worth'], ['/reports', '📈', 'Reports']]],
  ['Money', [['/passbook', '📒', 'Passbook & transactions'], ['/cashflow', '💰', 'Income & expenses']]],
  ['Accounts', [['/accounts', '🏦', 'Accounts & banks'], ['/wealth', '🏧', 'FD / RD & investments']]],
  ['Bills & EMIs', [['/bills', '🗓️', 'Calendar & bills']]],
  ['Privacy', [['/privacy', '🔒', 'Privacy & access']]],
  ['Admin', [['/changes', '📝', 'Changes'], ['/history', '🕘', 'Login & update history'], ['/models', '🧩', 'Data models'], ['/family', '👨‍👩‍👧', 'Family']]],
]

const AUTO_KEY = 'passbook:autosave'
const OPTIONS: [string, string][] = [['0', 'Manual'], ['10', 'Every 10s'], ['30', 'Every 30s'], ['60', 'Every 1m'], ['300', 'Every 5m'], ['custom', 'Custom…']]

/** Admin: keeps the public "login by family name" list current from any page, so everyone is listed. */
function DirectorySync() {
  const { me } = useAuth()
  const { members, family } = useStore()
  useEffect(() => {
    if (me?.role !== 'admin' || !family?.name || !me.familyKey || !navigator.onLine) return
    const sig = JSON.stringify(members.filter(x => !x.managed).map(x => [x.name, isCodeLogin(x) ? x.email : '']))
    const k = `passbook:dirsig2:${me.familyKey}:${family.name}`
    if (sessionStorage.getItem(k) === sig) return
    syncDirectory(me.familyKey, family.name, members).then(() => sessionStorage.setItem(k, sig)).catch(e => console.warn('directory sync failed', e))
  }, [me?.role, me?.familyKey, family?.name, members])
  return null
}

function AutoSave() {
  const { me } = useAuth()
  const prefs = useSyncPrefs(me?.uid)
  const [local, setLocal] = useState(() => localStorage.getItem(AUTO_KEY) || '')
  const [custom, setCustom] = useState(() => localStorage.getItem(AUTO_KEY + ':custom') ?? '45')
  const famMode = OPTIONS.some(o => o[0] === String(prefs.save)) ? String(prefs.save) : 'custom'
  const mode = local || famMode
  const customV = local ? custom : String(prefs.save)
  const secs = mode === 'custom' ? Math.max(5, Number(customV) || 0) : Number(mode)
  const setMode = (v: string) => { setLocal(v); localStorage.setItem(AUTO_KEY, v) }
  useEffect(() => { localStorage.setItem(AUTO_KEY + ':custom', custom) }, [custom])
  useEffect(() => {
    if (!secs) return
    const id = setInterval(() => {
      const st = getState()
      if (navigator.onLine && !st.busy && dirtyCount(st) > 0) refresh().then(() => push())
    }, secs * 1000)
    return () => clearInterval(id)
  }, [secs])
  return (
    <span className="row" title="Automatically save local changes to the cloud">
      <select value={local} onChange={e => setMode(e.target.value)}>
        <option value="">Auto-save: my default</option>
        {OPTIONS.map(([v, l]) => <option key={v} value={v}>{v === '0' ? 'Auto-save: Manual' : l}</option>)}
      </select>
      {mode === 'custom' && <input type="number" min={5} style={{ width: 70 }} value={custom} onChange={e => setCustom(e.target.value)} aria-label="Seconds" />}
      {mode === 'custom' && <span className="muted">sec</span>}
    </span>
  )
}

function Bell({ alerts: base }: { alerts: Alert[] }) {
  const store = useStore()
  const [win, setWin] = useState(() => Number(localStorage.getItem('passbook:bell-window')) || 3)
  const alerts = win === 3 ? base : computeAlerts(store.data, win)
  const list = alerts
  const overdue = list.filter(a => a.days < 0), todayN = list.filter(a => a.days === 0)
  const [open, setOpen] = useState(false)
  const [sound, setSound] = useState(prefs.sound())
  const [notify, setNotify] = useState(prefs.notify())
  const urgent = alerts.filter(a => a.days <= 1).length
  const sig = (a: Alert) => `${a.id}|${a.days < 0 ? 'o' : a.days <= 1 ? a.days : 3}`
  const [seen, setSeen] = useState<string[]>(() => JSON.parse(localStorage.getItem('passbook:bell-seen') ?? '[]'))
  const unread = alerts.filter(a => !seen.includes(sig(a))).length
  const markRead = () => { const v = alerts.map(sig); localStorage.setItem('passbook:bell-seen', JSON.stringify(v)); setSeen(v) }
  const muted = !sound && !notify
  async function toggleNotify() {
    if (notify) { prefs.setNotify(false); setNotify(false); return }
    if (typeof Notification === 'undefined') return window.alert('This browser does not support notifications.')
    const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (p === 'granted') { prefs.setNotify(true); setNotify(true) } else window.alert('Notifications are blocked in browser settings.')
  }
  return (
    <span className="bellwrap">
      <button className={`ghost bell ${unread ? 'unread' : ''} ${unread && urgent ? 'ring' : ''}`} aria-label="Alerts" onClick={() => { if (!open) markRead(); setOpen(o => !o) }} title={unread ? `${unread} new alert${unread > 1 ? 's' : ''}` : alerts.length ? 'No new alerts' : 'All clear'}>
        {muted ? '🔕' : '🔔'}{alerts.length > 0 && <span className={`badge ${unread ? 'hot' : 'quiet'}`}>{alerts.length}</span>}{unread > 0 && <i className="dot" />}
      </button>
      {open && <div className="bellpanel">
        <div className="bp-head">
          <b>🔔 Reminders</b>
          <button className="link" aria-label="Close" onClick={() => setOpen(false)}>✕</button>
        </div>
        <div className="bp-chips">
          {([[3, '3d'], [7, '7d'], [14, '14d'], [30, '30d']] as const).map(([d, l]) => <button key={d} className={`chip ${win === d ? 'on' : ''}`} onClick={() => { setWin(d); localStorage.setItem('passbook:bell-window', String(d)) }}>{l}</button>)}
          <span className="muted" style={{ marginLeft: 'auto' }}>next {win} days</span>
        </div>
        {list.length > 0 && <div className="bp-sum">
          <div className="over"><b>{overdue.length}</b><small>overdue</small></div>
          <div className="soon"><b>{todayN.length}</b><small>today</small></div>
          <div><b>{list.length - overdue.length - todayN.length}</b><small>upcoming</small></div>
          <div className="amt"><b>{inr(list.filter(a => a.kind !== 'Low balance').reduce((s, a) => s + (a.amount || 0), 0))}</b><small>total</small></div>
        </div>}
        <div className="bp-list">
          {list.length === 0 && <p className="muted" style={{ textAlign: 'center', padding: '1rem 0' }}>All clear 🎉<br /><small>Nothing due in the next {win} days.</small></p>}
          {list.map(a => (
            <div key={a.id} className={`alertrow ${a.days < 0 ? 'over' : a.days <= 1 ? 'soon' : ''}`}>
              <NavLink to={a.to} onClick={() => setOpen(false)} style={{ display: 'flex', gap: '.6rem', alignItems: 'center', flex: 1, color: 'inherit', textDecoration: 'none', minWidth: 0 }}>
                <span style={{ fontSize: '1.3rem' }}>{a.icon}</span>
                <span style={{ flex: 1, minWidth: 0 }}><b>{a.title}</b><br /><small>{a.kind} · {a.date}</small></span>
                <span style={{ textAlign: 'right' }}><b>{a.amount ? inr(a.amount) : ''}</b><br /><small className="when">{whenText(a.days)}</small></span>
              </NavLink>
              <span className="bp-act">
                <button title="Remind me tomorrow" onClick={() => setAlertState(a.id, addDays(today(), 1))}>⏰</button>
                <button title="Mark as handled" onClick={() => setAlertState(a.id, '9999-12-31')}>✓</button>
              </span>
            </div>))}
        </div>
        <div className="bp-foot">
          <label className="switch"><input type="checkbox" checked={sound} onChange={e => { prefs.setSound(e.target.checked); setSound(e.target.checked); if (e.target.checked) beep() }} /><i /> 🔊 Sound</label>
          <label className="switch"><input type="checkbox" checked={notify} onChange={toggleNotify} /><i /> 🖥 Browser alerts</label>
          <NavLink to="/reminders" className="link" onClick={() => setOpen(false)} style={{ marginLeft: 'auto' }}>See all →</NavLink>
        </div>
      </div>}
    </span>
  )
}

import { requestsOf } from '../lib/requests'
import { useTheme, useZoom, ZOOM_MAX, ZOOM_MIN } from '../lib/theme'

export function useOnline() {
  const [on, setOn] = useState(navigator.onLine)
  useEffect(() => {
    const f = () => setOn(navigator.onLine)
    window.addEventListener('online', f); window.addEventListener('offline', f)
    return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f) }
  }, [])
  return on
}

/** Refresh + Update buttons with status, reused in the drawer, the floating pill and Family settings. */
export function SyncPanel() {
  const s = useStore()
  const online = useOnline()
  const n = dirtyCount(s)
  return (
    <div className="syncpanel">
      <span className="muted small">{!online ? '📴 Offline' : s.lastSync ? `Synced ${new Date(s.lastSync).toLocaleTimeString()}` : 'Not synced'}{n ? ` · ${n} unsaved` : ''}</span>
      <span className="row" style={{ gap: 6 }}>
        <button className="ghost" disabled={s.busy || !online} onClick={() => refresh()}>🔄 Refresh</button>
        <button className={n > 0 ? 'pending' : ''} disabled={s.busy || n === 0 || !online} onClick={async () => { await refresh(); await push() }}>☁ Update{n ? ` (${n})` : ''}</button>
      </span>
    </div>
  )
}

/** Pulls the latest data according to the member's fetch behaviour. */
function FetchRunner() {
  const { me } = useAuth()
  const p = useSyncPrefs(me?.uid)
  useEffect(() => {
    const go = () => { const st = getState(); if (navigator.onLine && !st.busy) refresh() }
    if (p.fetchOpen) go()
    let last = Date.now()
    const vis = () => { if (document.visibilityState === 'visible' && Date.now() - last > 60_000) { last = Date.now(); go() } }
    if (p.fetchFocus) document.addEventListener('visibilitychange', vis)
    const id = p.fetchEvery > 0 ? setInterval(go, Math.max(30, p.fetchEvery) * 1000) : undefined
    return () => { document.removeEventListener('visibilitychange', vis); if (id) clearInterval(id) }
  }, [p.fetchOpen, p.fetchFocus, p.fetchEvery])
  return null
}

export function Layout() {
  const { me, logout, user } = useAuth()
  const pinned = !!user && hasPin(user.uid)
  const lock = () => (pinned ? lockApp() : logout())
  const s = useStore()
  const online = useOnline()
  const n = dirtyCount(s)
  const dueSoon = s.data.emis.filter(e => (e.status ?? 'active') === 'active' && e.paid < e.tenure && !(e.snooze && e.snooze > today()) && daysUntil(nextDueOf(e)) <= 3).length
  const alerts = computeAlerts(s.data)
  const { toast, dismiss } = useAlertWatcher(alerts)
  useEffect(() => { if (!s.error) return; const t = setTimeout(clearError, 3500); return () => clearTimeout(t) }, [s.error])
  const reqCount = requestsOf(s.data).filter(r => (r.owner === me?.uid && r.status === 'pending') || (r.requester === me?.uid && r.status === 'approved' && (r.exp ?? 0) > Date.now())).length
  const billCount = alerts.filter(a => a.to === '/bills').length
  const [open, setOpen] = useState(false)
  useTableSort()
  const [theme, toggleTheme] = useTheme()
  const [zoom, setZoom] = useZoom()
  useEffect(() => { if (s.lastSync && !s.busy) autoPostEmis(s.data.emis); autoPostRecurring(s.data.recurring) }, [s.lastSync, s.busy, s.data.emis, s.data.recurring])
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])
  return (
    <div className="shell">
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="brand">{s.family?.name ?? 'Family Passbook'}</div>
        <nav>{groups.map(([g, items]) => (
          <div key={g} className="navgroup"><div className="navhead">{g}</div>
            {items.map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/'} title={label} data-label={label}><span className="ico">{icon}</span><span className="nl">{label}</span>{to === '/bills' && billCount > 0 && <span className="badge hot">{billCount}</span>}{to === '/accounts' && reqCount > 0 && <span className="badge hot">{reqCount}</span>}</NavLink>)}
          </div>))}</nav>
        <div className="side-tools">
          <SyncPanel />
          <span className="muted">Text size</span>
          <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
            <button className="ghost" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom(-10)}>A−</button>
            <button className="ghost" onClick={() => setZoom('reset')}>{zoom}%</button>
            <button className="ghost" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom(10)}>A+</button>
            <button className="ghost" onClick={lock}>{pinned ? '🔒 Lock' : '🚪 Logout'}</button>
          </span>
        </div>
        <NavLink to={me ? `/family/${me.uid}` : '/family'} className="side-foot" title="My profile"><span className="avatar-sm">{(me?.name ?? '?').slice(0, 1).toUpperCase()}</span><span className="nl"><b>{me?.name}</b><small>{s.family?.name ? `${s.family.name} · ` : ''}{me?.role}</small></span></NavLink>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <div className="content">
      <header className="top">
        <button className="burger ghost" aria-label="Menu" onClick={() => setOpen(o => !o)}>☰</button>
        <h1 className="page-title">{groups.flatMap(g => g[1]).find(([to]) => to === loc.pathname)?.[2] ?? s.family?.name ?? 'Family Passbook'}</h1>
        <div className="actions">
          <NavLink to={me ? `/family/${me.uid}` : '/family'} className="whoami" title="Signed in as — open my profile">
            <span className="avatar-sm">{(me?.name ?? '?').slice(0, 1).toUpperCase()}</span>
            <span className="who-t"><b>{me?.name ?? '—'}{sessionNumber() && <span className="sn"> #{sessionNumber()}</span>}</b><small>{s.family?.name ?? ''}{me?.role ? ` · ${me.role}` : ''}</small></span>
          </NavLink>
          <span className="muted lbl">
            {s.lastSync ? `Synced ${new Date(s.lastSync).toLocaleTimeString()}` : 'Not synced'}
          </span>
          <span className="row zoomgrp" style={{ gap: 2 }}>
            <button className="ghost" title="Smaller text" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom(-10)}>A−</button>
            <button className="ghost" title="Reset text size" onClick={() => setZoom('reset')}>{zoom}%</button>
            <button className="ghost" title="Bigger text" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom(10)}>A+</button>
          </span>
          <button className="ghost" title="Switch light / dark mode (press Update to save it)" onClick={toggleTheme}>{theme === 'dark' ? '☀️' : '🌙'}</button>
          <Bell alerts={alerts} />
          <button className="ghost" disabled={s.busy || !online} title={online ? undefined : 'Offline — reconnect to refresh'} onClick={() => refresh()}>🔄<span className="lbl"> Refresh</span></button>
          <AutoSave />
          <button className={n > 0 ? 'pending' : ''} disabled={s.busy || n === 0 || !online} title={online ? undefined : 'Offline — changes are kept on this device'} onClick={async () => { await refresh(); await push() }}>
            ☁<span className="lbl"> Update</span>{n ? ` (${n})` : ''}{n > 0 && <i className="dot" />}
          </button>
          <button className="ghost hdr-logout" onClick={lock}>{pinned ? '🔒' : '🚪'}<span className="lbl">{pinned ? ' Lock' : ' Logout'}</span></button>
        </div>
      </header>
      {toast.length > 0 && <div className="toast" onClick={dismiss}>{toast.slice(0, 4).map(a => <div key={a.id}>{a.icon} <b>{a.title}</b> — {whenText(a.days)}{a.amount ? ` · ${inr(a.amount)}` : ''}</div>)}{toast.length > 4 && <div>+{toast.length - 4} more…</div>}</div>}
      {s.error && <div key={s.error} className="banner err alert-pop" role="alert" onClick={clearError}>🚫 {s.error}</div>}
      {dueSoon > 0 && <div className="banner"><NavLink to="/bills">⏰ {dueSoon} EMI / bill{dueSoon > 1 ? 's' : ''} due within 3 days or overdue — review</NavLink></div>}
      {s.conflicts.length > 0 && <div className="banner err"><NavLink to="/changes">⚠ {s.conflicts.length} conflict{s.conflicts.length > 1 ? 's' : ''} with changes from someone else — review</NavLink></div>}
      {!online && <div className="banner">📴 You're offline — everything works from this device. Changes are saved locally; press Update when you're back online.</div>}
      {n > 0 && <div className="banner">You have unsynced changes stored on this device. <NavLink to="/changes">Review them</NavLink>, then press Update to save to the cloud.</div>}
      {n > 0 && <button className="syncfab pending" disabled={s.busy || !online} onClick={async () => { await refresh(); await push() }}>☁ Update ({n})</button>}
      <FetchRunner />
      <DirectorySync />
      <main><Outlet /></main>
      </div>
      <nav className="bottombar">{[['/', '📊', 'Dash'], ['/passbook', '📒', 'Passbook'], ['/bills', '🗓️', 'Bills'], ['/accounts', '🏦', 'Accounts']].map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/'}><span>{icon}{to === '/bills' && billCount > 0 && <i className="badge hot">{billCount}</i>}</span><small>{label}</small></NavLink>)}<button className="ghost" onClick={() => setOpen(true)}><span>☰</span><small>More</small></button></nav>
    </div>
  )
}

export function Card({ title, children, actions, id }: { title?: string; children: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <section className="panel" id={id}>
      {(title || actions) && <div className="row between"><h3>{title}</h3>{actions}</div>}
      {children}
    </section>
  )
}

export function Stat({ label, value, tone, onClick, active }: { label: string; value: string; tone?: 'good' | 'bad'; onClick?: () => void; active?: boolean }) {
  const [big, setBig] = useState(false)
  const pop = big && (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) setBig(false) }}>
      <div className="modal statpop" role="dialog" aria-label={label}>
        <div className="modal-head"><h3>{label}</h3><button className="ghost" onClick={() => setBig(false)}>✕</button></div>
        <div className="modal-body"><b className={`statbig ${tone ?? ''}`}>{value}</b></div>
      </div>
    </div>
  )
  if (onClick) return (
    <div className="statwrap">
      <button type="button" className={`stat pick ${tone ?? ''} ${active ? 'on' : ''}`} onClick={onClick}><span>{label}</span><b>{value}</b></button>
      <button type="button" className="statexp" title="Show full number" aria-label="Show full number" onClick={() => setBig(true)}>⤢</button>
      {pop}
    </div>
  )
  return <><div className={`stat pick ${tone ?? ''}`} role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => setBig(true)} onKeyDown={e => { if (e.key === 'Enter') setBig(true) }}><span>{label}</span><b>{value}</b></div>{pop}</>
}

export function FilterBar({ f, set }: { f: Filters; set: (f: Filters) => void }) {
  const { data, members } = useStore()
  const [more, setMore] = useState(false)
  const extra = (['from', 'to', 'userId', 'bankId', 'accountId', 'type', 'category', 'direction', 'min', 'max'] as (keyof Filters)[]).filter(k => f[k]).length
  const used = new Set(data.txns.map(t => t.accountId))
  const cats = [...new Set(data.txns.map(t => t.category).filter(Boolean))].sort()
  const up = (k: keyof Filters) => (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value })
  const sel = (k: keyof Filters, label: string, opts: [string, string][]) => (
    <label>{label}
      <select value={f[k]} onChange={up(k)}>
        <option value="">All</option>
        {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  )
  const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const preset = (v: string) => {
    const n = new Date(), day = (off: number) => iso(new Date(n.getFullYear(), n.getMonth(), n.getDate() + off))
    const R: Record<string, [string, string]> = {
      today: [day(0), day(0)], '7': [day(-6), day(0)], '30': [day(-29), day(0)],
      month: [iso(new Date(n.getFullYear(), n.getMonth(), 1)), day(0)],
      last: [iso(new Date(n.getFullYear(), n.getMonth() - 1, 1)), iso(new Date(n.getFullYear(), n.getMonth(), 0))],
      year: [iso(new Date(n.getFullYear(), 0, 1)), day(0)], fy: [iso(new Date(n.getMonth() < 3 ? n.getFullYear() - 1 : n.getFullYear(), 3, 1)), day(0)],
    }
    const r = R[v]; set({ ...f, from: r?.[0] ?? '', to: r?.[1] ?? '' })
  }
  return (
    <div className={`filters ${more ? 'open' : ''}`}>
      <label>Period
        <select value="" onChange={e => preset(e.target.value)}>
          <option value="">Quick range…</option><option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
          <option value="month">This month</option><option value="last">Last month</option><option value="year">This calendar year</option><option value="fy">This financial year</option><option value="all">All time</option>
        </select>
      </label>
      <label>Search<input value={f.text} onChange={up('text')} placeholder="note, tag…" /></label>
      <button type="button" className={`ghost fbtn ${more ? 'on' : ''} ${extra ? 'has' : ''}`} onClick={() => setMore(!more)}>⚙ {more ? 'Fewer' : 'More'} filters{extra ? ` (${extra})` : ''}</button>
      {more && <>
      <label>From<DateInput value={f.from} onChange={up('from')} /></label>
      <label>To<DateInput value={f.to} onChange={up('to')} /></label>
      {sel('userId', 'Person', members.map(m => [m.uid, m.name]))}
      {sel('bankId', 'Bank', data.banks.map(b => [b.id, b.name]))}
      {sel('accountId', 'Account', data.accounts.filter(a => used.has(a.id)).map(a => [a.id, accLabel(a, data.banks)]))}
      {sel('type', 'Type', [...TXN_TYPES, 'adjustment' as const].map(t => [t, t]))}
      {sel('category', 'Category', cats.map(c => [c, c]))}
      {sel('direction', 'Flow', [['in', 'Incoming'], ['out', 'Outgoing']])}
      <label>Min ₹<input type="number" value={f.min} onChange={up('min')} /></label>
      <label>Max ₹<input type="number" value={f.max} onChange={up('max')} /></label>
      </>}
      <button className="ghost" onClick={() => set(noFilters)}>Clear</button>
    </div>
  )
}

export const LIMITS: [string, string][] = [['10', 'Last 10'], ['25', 'Last 25'], ['50', 'Last 50'], ['100', 'Last 100'], ['0', 'All']]
export function LimitSelect({ value, set }: { value: string; set: (v: string) => void }) {
  return <select value={value} onChange={e => set(e.target.value)} title="How many rows to show">{LIMITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
}

/** Instalment broken into principal and interest: a stacked bar with two labelled chips. */
export function SplitBar({ principal, interest, est }: { principal: number; interest: number; est?: boolean }) {
  const t = principal + interest, pp = t ? Math.round(principal / t * 100) : 0
  const f = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN')
  return <div className="split">
    <div className="split-bar"><i className="sp-p" style={{ width: pp + '%' }} /><i className="sp-i" style={{ width: 100 - pp + '%' }} /></div>
    <div className="split-lbl"><span className="sp-chip p">● Principal {f(principal)} <em>{pp}%</em></span><span className="sp-chip i">● Interest {f(interest)} <em>{100 - pp}%</em></span>{est && <span className="muted">estimated</span>}</div>
  </div>
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** Drop-in replacement for <input type="date">: day / month / year pickers, easy for old dates. */
export function DateInput({ value, onChange, min, max, disabled, required, title, className, style }: {
  value?: string; onChange: (e: any) => void; min?: string; max?: string; disabled?: boolean; required?: boolean; title?: string; className?: string; style?: React.CSSProperties
}) {
  const [y0, m0, d0] = (value || '').split('-')
  const [p, setP] = useState({ y: y0 || '', m: m0 || '', d: d0 || '' })
  useEffect(() => { if (value) { const [y, m, d] = value.split('-'); setP({ y, m, d }) } else setP(q => (q.y && q.m && q.d ? { y: '', m: '', d: '' } : q)) }, [value])
  const now = new Date().getFullYear()
  const lo = min ? Number(min.slice(0, 4)) : now - 60, hi = max ? Number(max.slice(0, 4)) : now + 30
  const years: number[] = []; for (let y = hi; y >= lo; y--) years.push(y)
  const upd = (k: 'y' | 'm' | 'd', v: string) => {
    const n = { ...p, [k]: v }; setP(n)
    if (!n.y && !n.m && !n.d) { onChange({ target: { value: '' } }); return }
    if (n.y && n.m && n.d) {
      const dim = new Date(Number(n.y), Number(n.m), 0).getDate()
      const dd = String(Math.min(Number(n.d), dim)).padStart(2, '0')
      onChange({ target: { value: `${n.y}-${n.m}-${dd}` } })
    }
  }
  const sel: React.CSSProperties = { width: 'auto', flex: '1 1 auto', padding: '.55rem 1.5rem .55rem .55rem', backgroundPosition: 'right .45rem center' }
  return <span className={className} title={title} style={{ display: 'flex', flexWrap: 'wrap', gap: '.25rem', width: '100%', ...style }}>
    <select style={{ ...sel, minWidth: '4.3rem' }} disabled={disabled} required={required} value={p.d} onChange={e => upd('d', e.target.value)}><option value="">Day</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={String(i + 1).padStart(2, '0')}>{i + 1}</option>)}</select>
    <select style={{ ...sel, minWidth: '5.6rem' }} disabled={disabled} required={required} value={p.m} onChange={e => upd('m', e.target.value)}><option value="">Month</option>{MONTHS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>)}</select>
    <select style={{ ...sel, minWidth: '5.8rem' }} disabled={disabled} required={required} value={p.y} onChange={e => upd('y', e.target.value)}><option value="">Year</option>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
  </span>
}

/** A form that stays tucked away behind an "+ Add" button until needed. */
export function FormCard({ title, addLabel, open, onAdd, onClose, children }: { title: string; addLabel: string; open: boolean; onAdd: () => void; onClose: () => void; children: React.ReactNode }) {
  if (!open) return <div className="row" style={{ margin: '.2rem 0 .9rem' }}><button onClick={onAdd}>{addLabel}</button></div>
  return <Card title={title} actions={<button className="ghost" onClick={onClose}>✕ Close</button>}>{children}</Card>
}

/** Month + year picker; value is YYYY-MM. */
export function MonthInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [y, m] = (value || '').split('-')
  const now = new Date().getFullYear(), years: number[] = []
  for (let k = now + 30; k >= now - 40; k--) years.push(k)
  const st: React.CSSProperties = { width: 'auto', flex: '1 1 auto', padding: '.55rem 1.5rem .55rem .55rem', backgroundPosition: 'right .45rem center' }
  const set = (yy: string, mm: string) => onChange(yy && mm ? `${yy}-${mm}` : '')
  return <span style={{ display: 'flex', gap: '.25rem', width: '100%' }}>
    <select style={{ ...st, minWidth: '5.6rem' }} value={m || ''} onChange={e => set(y || String(now), e.target.value)}><option value="">Month</option>{MONTHS.map((n, i) => <option key={n} value={String(i + 1).padStart(2, '0')}>{n}</option>)}</select>
    <select style={{ ...st, minWidth: '5.8rem' }} value={y || ''} onChange={e => set(e.target.value, m || '01')}><option value="">Year</option>{years.map(k => <option key={k} value={k}>{k}</option>)}</select>
  </span>
}
