import { collection, doc, getDocs, runTransaction } from 'firebase/firestore/lite'
import { db } from './firebase'
import { getState, refresh } from './store'

export interface BackupFile {
  app: 'passbook'
  version: 1
  exportedAt: string
  familyKey: string
  familyName?: string
  docs: Record<string, { items: unknown[]; rev: number }>
}

const need = () => {
  const s = getState()
  if (s.role !== 'admin' || !s.familyKey) throw new Error('Only the family admin can back up or restore data.')
  return s.familyKey
}

/** Read every data document straight from the database (not the local cache). */
export async function buildBackup(): Promise<BackupFile> {
  const fk = need()
  const snap = await getDocs(collection(db, 'families', fk, 'data'))
  const docs: BackupFile['docs'] = {}
  snap.docs.forEach(d => { const v = d.data(); docs[d.id] = { items: (v.items as unknown[]) ?? [], rev: Number(v.rev) || 0 } })
  return { app: 'passbook', version: 1, exportedAt: new Date().toISOString(), familyKey: fk, familyName: getState().family?.name, docs }
}

export function downloadBackup(b: BackupFile, prefix = 'passbook-backup') {
  const url = URL.createObjectURL(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${prefix}-${b.exportedAt.slice(0, 19).replace(/[:T]/g, '-')}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function parseBackup(text: string): BackupFile {
  let b: BackupFile
  try { b = JSON.parse(text) } catch { throw new Error('That file is not valid JSON.') }
  if (b?.app !== 'passbook' || b.version !== 1 || !b.docs || typeof b.docs !== 'object') throw new Error('That is not a Passbook backup file.')
  for (const [id, d] of Object.entries(b.docs)) if (!/^[A-Za-z0-9_]+$/.test(id) || !Array.isArray(d?.items)) throw new Error(`Backup document "${id}" is malformed.`)
  return b
}

export const summarize = (b: BackupFile) => {
  const n = (id: string) => b.docs[id]?.items.length ?? 0
  const tx = Object.keys(b.docs).filter(k => k.startsWith('tx_')).reduce((t, k) => t + b.docs[k].items.length, 0)
  return `${n('accounts')} accounts · ${tx} transactions · ${n('emis')} EMIs · ${n('investments')} investments · ${n('banks')} banks`
}

/** Replace the family's data documents with the backup's. Writes each doc with a bumped revision. */
export async function restoreBackup(b: BackupFile) {
  const fk = need()
  const snap = await getDocs(collection(db, 'families', fk, 'data'))
  const existing = new Map(snap.docs.map(d => [d.id, Number(d.data().rev) || 0]))
  for (const [id, d] of Object.entries(b.docs)) {
    const ref = doc(db, 'families', fk, 'data', id)
    await runTransaction(db, async tx => {
      const cur = await tx.get(ref)
      tx.set(ref, { items: JSON.parse(JSON.stringify(d.items)), rev: (cur.exists() ? Number(cur.data().rev) || 0 : existing.get(id) ?? 0) + 1, updatedAt: Date.now() })
    })
  }
  await refresh(true)
}
