// features/loot/lootAuditPrefs.ts — localStorage prefs for live Duplicate & Out-of-Era loot alerts.

import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_LOOT_AUDIT_PREFS, type LootAuditPrefs } from '@shared/lootAudit'

const STORAGE_KEY = 'eq.lootAuditPrefs.v1'
const SYNC_EVENT = 'eq:loot-audit-prefs-changed'

export function loadLootAuditPrefs(): LootAuditPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_LOOT_AUDIT_PREFS
    const p = JSON.parse(raw) as Partial<LootAuditPrefs>
    return {
      duplicateAlert: typeof p.duplicateAlert === 'boolean' ? p.duplicateAlert : true,
      outOfEraAlert: typeof p.outOfEraAlert === 'boolean' ? p.outOfEraAlert : true,
      speakAlert: typeof p.speakAlert === 'boolean' ? p.speakAlert : false
    }
  } catch {
    return DEFAULT_LOOT_AUDIT_PREFS
  }
}

export function saveLootAuditPrefs(next: LootAuditPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    window.dispatchEvent(new Event(SYNC_EVENT))
  } catch {
    // Ignore storage quota issues.
  }
}

export function useLootAuditPrefs(): [LootAuditPrefs, (patch: Partial<LootAuditPrefs>) => void] {
  const [prefs, setPrefs] = useState<LootAuditPrefs>(loadLootAuditPrefs)

  useEffect(() => {
    const onSync = (): void => setPrefs(loadLootAuditPrefs())
    window.addEventListener(SYNC_EVENT, onSync)
    return () => window.removeEventListener(SYNC_EVENT, onSync)
  }, [])

  const update = useCallback((patch: Partial<LootAuditPrefs>) => {
    const next = { ...loadLootAuditPrefs(), ...patch }
    saveLootAuditPrefs(next)
    setPrefs(next)
  }, [])

  return [prefs, update]
}
