// features/loot/LiveLootAlertBanner.tsx — global live Duplicate & Out-of-Era loot alert watcher.

import { type JSX, useEffect, useRef, useState } from 'react'
import { Alert, Button, Snackbar } from '@mui/material'
import {
  formatLiveLootAlertText,
  parseLootedItemFromRawLine,
  type LootAuditItemReport,
  type LootAuditPrefs
} from '@shared/lootAudit'
import { loadLootAuditPrefs } from './lootAuditPrefs'

function shouldNotifyReport(report: LootAuditItemReport, prefs: LootAuditPrefs): boolean {
  const hasDup = report.flags.includes('duplicate')
  const hasEra = report.flags.includes('out-of-era') || report.flags.includes('dead-quest')
  return (prefs.duplicateAlert && hasDup) || (prefs.outOfEraAlert && hasEra)
}

function speakShortAlert(report: LootAuditItemReport): void {
  try {
    if (typeof window.speechSynthesis === 'undefined') return
    const prefix = report.flags.includes('out-of-era')
      ? 'Out of era'
      : report.flags.includes('dead-quest')
        ? 'Unused quest item'
        : 'Duplicate item'
    const utter = new SpeechSynthesisUtterance(`${prefix}: ${report.itemName}`)
    utter.rate = 1.05
    window.speechSynthesis.speak(utter)
  } catch {
    // Ignore speech synthesis errors on headless/muted systems.
  }
}

export default function LiveLootAlertBanner({
  onOpenLoot
}: {
  onOpenLoot: (item: string) => void
}): JSX.Element {
  const [active, setActive] = useState<LootAuditItemReport | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    const off = window.eq.onLine((line) => {
      const prefs = loadLootAuditPrefs()
      if (!prefs.duplicateAlert && !prefs.outOfEraAlert) return
      const parsed = parseLootedItemFromRawLine(line.raw)
      if (!parsed) return
      void window.eq.lootAuditCheck(parsed.item).then((report) => {
        if (!mountedRef.current || !report || !shouldNotifyReport(report, prefs)) return
        setActive(report)
        if (prefs.speakAlert) speakShortAlert(report)
      })
    })
    return () => {
      mountedRef.current = false
      off()
    }
  }, [])

  const isEra = active ? active.flags.includes('out-of-era') || active.flags.includes('dead-quest') : false

  return (
    <Snackbar
      open={active !== null}
      autoHideDuration={7000}
      onClose={() => setActive(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
    >
      {active ? (
        <Alert
          severity={isEra ? 'warning' : 'info'}
          variant="filled"
          onClose={() => setActive(null)}
          action={
            <Button
              size="small"
              color="inherit"
              onClick={() => {
                const name = active.itemName
                setActive(null)
                onOpenLoot(name)
              }}
            >
              Inspect
            </Button>
          }
          data-testid="live-loot-audit-alert"
        >
          {formatLiveLootAlertText(active)}
        </Alert>
      ) : undefined}
    </Snackbar>
  )
}
