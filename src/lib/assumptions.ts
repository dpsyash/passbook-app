import { deny, getState, set, useStore } from './store'

export type Assumptions = { inflation: number; EPF: number; NPS: number; PPF: number }
export const DEFAULT_ASSUMPTIONS: Assumptions = { inflation: 6, EPF: 8.25, NPS: 10, PPF: 7.1 }

type Fam = { id: string; assumptions?: Partial<Assumptions> }
const fromData = (settings: { id: string }[]): Assumptions => ({ ...DEFAULT_ASSUMPTIONS, ...((settings.find(x => x.id === 'family') as Fam | undefined)?.assumptions ?? {}) })

/** Family-wide assumptions (inflation and long-term scheme rates) with sensible defaults. */
export function useAssumptions(): Assumptions {
  return fromData(useStore().data.settings)
}

/** Admin: save changed assumptions (stored in the shared family settings item). */
export function saveAssumptions(a: Partial<Assumptions> | null) {
  const s = getState()
  if (s.role !== 'admin') { deny('Only a family admin can change assumptions.'); return }
  const cur = (s.data.settings.find(x => x.id === 'family') ?? { id: 'family' }) as Fam
  const next = { ...cur, assumptions: a === null ? undefined : { ...(cur.assumptions ?? {}), ...a }, updatedAt: new Date().toISOString() }
  set({ data: { ...s.data, settings: [...s.data.settings.filter(x => x.id !== 'family'), next as never] }, dirty: { ...s.dirty, settings: true } })
}
