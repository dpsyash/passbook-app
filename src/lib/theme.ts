import { useEffect, useState } from 'react'
import { upsert, useStore } from './store'
import type { ThemeMode } from './types'

const KEY = 'passbook:theme'

export const localTheme = (): ThemeMode => {
  const v = localStorage.getItem(KEY)
  return v === 'dark' || v === 'light' ? v : (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
}
const ZKEY = 'passbook:zoom'
export const ZOOM_MIN = 70, ZOOM_MAX = 170
export const localZoom = () => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(localStorage.getItem(ZKEY)) || 100))
export const applyZoom = (z: number) => { document.documentElement.style.fontSize = z + '%' }

/** Text size for this device (percent of the default), remembered locally. */
export function useZoom(): [number, (delta: number | 'reset') => void] {
  const [z, setZ] = useState(localZoom)
  useEffect(() => { applyZoom(z); localStorage.setItem(ZKEY, String(z)) }, [z])
  return [z, d => setZ(cur => d === 'reset' ? 100 : Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, cur + d)))]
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
