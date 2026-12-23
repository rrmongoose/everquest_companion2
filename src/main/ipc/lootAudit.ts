// main/ipc/lootAudit.ts — IPC handlers for Out-of-Era & Duplicate Loot Audits.

import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc'
import type { BagAuditSummary, LootAuditItemReport } from '../../shared/lootAudit'
import { checkLiveLootedItem, runActiveBagAudit } from '../lootAudit'

export function registerLootAuditIpc(): void {
  ipcMain.handle(IPC.lootAuditRun, (): BagAuditSummary => runActiveBagAudit())

  ipcMain.handle(IPC.lootAuditCheck, (_e, itemName: unknown): LootAuditItemReport | null => {
    if (typeof itemName !== 'string' || !itemName.trim()) return null
    return checkLiveLootedItem(itemName.trim())
  })
}
