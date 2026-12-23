// lib/syncMacroContext.tsx — app-level host & opener for the EverQuest Sync Macro dialog.
//
// Hosting the open state + dialog inside the provider keeps App.tsx lean and lets any surface
// (NavDrawer, OutputFileLine, CharacterView) open the generator with one hook call and zero prop
// threading. Default context is `undefined`, so isolated tests rendering OutputFileLine outside
// App cleanly omit the Macro control.

import { createContext, type JSX, type ReactNode, useCallback, useContext, useState } from 'react'
import type { CharacterRef } from '@shared/types'
import SyncMacroDialog from '../components/SyncMacroDialog'

const SyncMacroContext = createContext<(() => void) | undefined>(undefined)

export function SyncMacroProvider({
  character,
  children
}: {
  character: CharacterRef | null
  children: ReactNode
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const openDialog = useCallback(() => setOpen(true), [])
  const closeDialog = useCallback(() => setOpen(false), [])

  return (
    <SyncMacroContext.Provider value={openDialog}>
      {children}
      <SyncMacroDialog open={open} onClose={closeDialog} character={character} />
    </SyncMacroContext.Provider>
  )
}

export function useOpenSyncMacro(): (() => void) | undefined {
  return useContext(SyncMacroContext)
}
