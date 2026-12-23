// preload/lootAudit.ts — renderer bridge for Out-of-Era & Duplicate Loot Audits.

import { ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type { BagAuditSummary, LootAuditItemReport } from '../shared/lootAudit'

export const lootAuditApi = {
  lootAuditRun: (): Promise<BagAuditSummary> => ipcRenderer.invoke(IPC.lootAuditRun),
  lootAuditCheck: (itemName: string): Promise<LootAuditItemReport | null> =>
    ipcRenderer.invoke(IPC.lootAuditCheck, itemName)
}
