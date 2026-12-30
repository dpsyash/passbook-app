import { useEffect } from 'react'
import { upsert, useStore } from './store'
import type { ThemeMode } from './types'

const KEY = 'passbook:theme'

export const localTheme = (): ThemeMode => {
  const v = localStorage.getItem(KEY)
  return v === 'dark' || v === 'light' ? v : (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
}
export const applyTheme = (t: ThemeMode) => { document.documentElement.dataset.theme = t }

/** Theme comes from the user's saved settings blob (synced to the DB only by the Update button), falling back to this device's last choice. */
export function useTheme(): [ThemeMode, () => void] {
  const s = useStore()
  const mine = s.data.settings.find(x => x.id === s.uid)
  const theme = mine?.theme ?? localTheme()
  useEffect(() => { applyTheme(theme); localStorage.setItem(KEY, theme) }, [theme])
  const toggle = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark'
    applyTheme(next); localStorage.setItem(KEY, next)
    if (s.uid && s.role !== 'viewer') upsert('settings', { ...(mine ?? { id: s.uid }), theme: next, updatedAt: new Date().toISOString() })
  }
  return [theme, toggle]
}
