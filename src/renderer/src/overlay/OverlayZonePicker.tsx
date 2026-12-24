// ============================================================================
// overlay/OverlayZonePicker.tsx — searchable MUI-free zone selector popover.
// ============================================================================

import { type CSSProperties, type JSX, useEffect, useMemo, useRef, useState } from 'react'
import type { ZoneShort } from '@shared/maps'
import { filterOverlayZones, friendlyZoneName } from '../features/maps/mapZoneResolve'

const ACCENT = '#22d3ee'

export interface OverlayZonePickerProps {
  manualZone: ZoneShort | null
  availableZones: readonly ZoneShort[]
  onSelectZone: (zone: ZoneShort | null) => void
  triggerStyle: CSSProperties
}

function PickerRow({
  label,
  sub,
  active,
  onPick
}: {
  label: string
  sub?: string
  active: boolean
  onPick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onPick}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 6,
        width: '100%',
        padding: '4px 7px',
        border: 'none',
        borderRadius: 4,
        background: active ? 'rgba(34, 211, 238, 0.22)' : 'transparent',
        color: active ? '#e0f2fe' : '#e2e8f0',
        fontSize: 10.5,
        fontWeight: active ? 700 : 500,
        textAlign: 'left',
        cursor: 'pointer',
        fontFamily: 'inherit'
      }}
    >
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      {sub && (
        <span style={{ fontSize: 9.5, color: '#94a3b8', flexShrink: 0 }}>{sub}</span>
      )}
    </button>
  )
}

function PickerPopup({
  inputRef,
  query,
  matches,
  manualZone,
  onQuery,
  onClose,
  onChoose
}: {
  inputRef: React.RefObject<HTMLInputElement>
  query: string
  matches: readonly ZoneShort[]
  manualZone: ZoneShort | null
  onQuery: (q: string) => void
  onClose: () => void
  onChoose: (z: ZoneShort | null) => void
}): JSX.Element {
  return (
    <div
      style={{
        position: 'fixed', left: 8, right: 8, bottom: 68, zIndex: 50,
        display: 'flex', flexDirection: 'column', gap: 4, padding: 6, borderRadius: 6,
        border: `1px solid ${ACCENT}88`, background: 'rgba(10, 15, 25, 0.97)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.65)', maxHeight: 210
      }}
    >
      <input
        ref={inputRef}
        type="text"
        value={query}
        aria-label="Filter map zones"
        placeholder="Search zone (e.g. sebilis, cabilis east)..."
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          else if (e.key === 'Enter' && matches.length > 0) onChoose(matches[0])
        }}
        style={{
          width: '100%', boxSizing: 'border-box', padding: '4px 7px', borderRadius: 4,
          border: '1px solid rgba(255,255,255,0.2)', background: '#0f172a',
          color: '#f8fafc', fontSize: 10.5, outline: 'none', fontFamily: 'inherit'
        }}
      />
      <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1 }}>
        <PickerRow label="Auto zone (follow live)" active={manualZone === null} onPick={() => onChoose(null)} />
        {matches.length === 0 ? (
          <div style={{ padding: '6px 7px', fontSize: 10, color: '#94a3b8' }}>No matching maps found.</div>
        ) : (
          matches.map((z) => {
            const name = friendlyZoneName(z)
            return (
              <PickerRow
                key={z}
                label={name}
                sub={name !== z ? z : undefined}
                active={manualZone === z}
                onPick={() => onChoose(z)}
              />
            )
          })
        )}
      </div>
    </div>
  )
}

export default function OverlayZonePicker(p: OverlayZonePickerProps): JSX.Element | null {
  const { manualZone, availableZones, onSelectZone, triggerStyle } = p
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const hostRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const matches = useMemo(
    () => (open ? filterOverlayZones(availableZones, query, 50) : []),
    [open, availableZones, query]
  )

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onDown = (e: MouseEvent): void => {
      if (hostRef.current && !hostRef.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  if (availableZones.length === 0) return null

  const choose = (z: ZoneShort | null): void => {
    onSelectZone(z)
    setOpen(false)
    setQuery('')
  }

  return (
    <div ref={hostRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        aria-label="Search and select map zone"
        onClick={() => setOpen((v) => !v)}
        style={{ ...triggerStyle, maxWidth: 136, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
      >
        {manualZone ? friendlyZoneName(manualZone) : 'Auto zone'} ▾
      </button>
      {open && (
        <PickerPopup
          inputRef={inputRef}
          query={query}
          matches={matches}
          manualZone={manualZone}
          onQuery={setQuery}
          onClose={() => setOpen(false)}
          onChoose={choose}
        />
      )}
    </div>
  )
}
