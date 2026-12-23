// components/SyncMacroDialog.tsx — one-click EverQuest Sync Macro generator dialog.
//
// Builds a ready-to-paste 5-line EverQuest Social Hotkey that runs every command
// EQ Legends Companion consumes (`/log on`, `/outputfile inventory`,
// `/outputfile achievements`, `/who <Character>`, `/pet who leader`), plus an
// optional `[Socials]` INI block for `<Character>_<server>.ini` and an optional
// second 5-line macro for the remaining raw `/outputfile` kinds.
//
// Never writes to any EverQuest game file — strictly copy-to-clipboard via main's
// `copyText` helper (`lib/clipboard.ts`).

import { type JSX, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography
} from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import TerminalIcon from '@mui/icons-material/Terminal'
import type { CharacterRef } from '@shared/types'
import { outputKind } from '@shared/outputs/kinds'
import {
  EQ_SOCIAL_MAX_BUTTON,
  EQ_SOCIAL_MAX_PAGE,
  buildExtraOutputsMacro,
  buildSyncMacro,
  characterIniFileName,
  formatMacroLines,
  formatSocialIniBlock,
  type EqSocialMacro
} from '@shared/outputs/syncMacro'
import { copyText } from '../lib/clipboard'

const COPIED_MS = 2_000
const INVENTORY_STEPS = outputKind('inventory').steps
const PAGES = Array.from({ length: EQ_SOCIAL_MAX_PAGE }, (_, i) => i + 1)
const BUTTONS = Array.from({ length: EQ_SOCIAL_MAX_BUTTON }, (_, i) => i + 1)

/** Transient copy-confirmation state keyed by copy-target id. */
function useCopiedFlag(): { copiedKey: string | null; triggerCopy: (key: string, text: string) => void } {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  const triggerCopy = useCallback((key: string, text: string) => {
    void copyText(text).then((ok) => {
      if (!ok) return
      setCopiedKey(key)
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setCopiedKey(null), COPIED_MS)
    })
  }, [])

  return { copiedKey, triggerCopy }
}

function MacroLinesCard({
  macro,
  subtitle,
  prefix,
  copiedKey,
  onCopy
}: {
  macro: EqSocialMacro
  subtitle: string
  prefix: string
  copiedKey: string | null
  onCopy: (key: string, text: string) => void
}): JSX.Element {
  const allKey = `${prefix}-all`
  const allCopied = copiedKey === allKey
  const allText = useMemo(() => formatMacroLines(macro), [macro])

  return (
    <Paper variant="outlined" sx={{ p: 1.5 }} data-testid={`sync-macro-card-${prefix}`}>
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
          <Box>
            <Typography variant="subtitle2">
              Social button name:{' '}
              <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 700 }}>
                {macro.name}
              </Box>
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {subtitle}
            </Typography>
          </Box>
          <Button
            size="small"
            variant="contained"
            startIcon={allCopied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
            onClick={() => onCopy(allKey, allText)}
            data-testid={`sync-macro-copy-${prefix}`}
          >
            {allCopied ? 'Copied!' : 'Copy all 5 lines'}
          </Button>
        </Stack>

        <Stack spacing={0.5}>
          {macro.lines.map((line, idx) => {
            const lineKey = `${prefix}-line-${idx}`
            const isCopied = copiedKey === lineKey
            return (
              <Stack
                key={line.command}
                direction="row"
                spacing={1}
                alignItems="center"
                sx={{
                  px: 1,
                  py: 0.5,
                  borderRadius: 1,
                  bgcolor: 'action.hover'
                }}
              >
                <Typography
                  variant="caption"
                  color="text.disabled"
                  sx={{ fontFamily: 'monospace', minWidth: 42, flexShrink: 0 }}
                >
                  Line {idx + 1}
                </Typography>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography
                    variant="body2"
                    sx={{ fontFamily: 'monospace', fontWeight: 600 }}
                    data-testid={`sync-macro-${prefix}-line-${idx + 1}`}
                  >
                    {line.command}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" display="block">
                    {line.purpose}
                  </Typography>
                </Box>
                <Tooltip title={isCopied ? 'Copied!' : `Copy Line ${idx + 1}`}>
                  <IconButton
                    size="small"
                    aria-label={`Copy Line ${idx + 1}`}
                    onClick={() => onCopy(lineKey, line.command)}
                  >
                    {isCopied ? <CheckIcon fontSize="small" color="success" /> : <ContentCopyIcon fontSize="small" />}
                  </IconButton>
                </Tooltip>
              </Stack>
            )
          })}
        </Stack>
      </Stack>
    </Paper>
  )
}

function IniSnippetPanel({
  macro,
  extraMacro,
  iniName,
  copiedKey,
  onCopy
}: {
  macro: EqSocialMacro
  extraMacro: EqSocialMacro | null
  iniName: string
  copiedKey: string | null
  onCopy: (key: string, text: string) => void
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(EQ_SOCIAL_MAX_PAGE)
  const [button, setButton] = useState(EQ_SOCIAL_MAX_BUTTON)

  const snippet = useMemo(() => {
    const primary = formatSocialIniBlock(macro, page, button)
    if (!extraMacro) return primary
    const nextButton = button < EQ_SOCIAL_MAX_BUTTON ? button + 1 : Math.max(1, button - 1)
    return `${primary}\n${formatSocialIniBlock(extraMacro, page, nextButton)}`
  }, [macro, extraMacro, page, button])

  const copied = copiedKey === 'ini-block'

  return (
    <Box>
      <Button size="small" variant="text" onClick={() => setOpen((v) => !v)} data-testid="sync-macro-ini-toggle">
        {open ? 'Hide .ini paste option' : `Or paste directly into ${iniName} [Socials]`}
      </Button>
      <Collapse in={open} unmountOnExit>
        <Paper variant="outlined" sx={{ p: 1.5, mt: 0.75 }} data-testid="sync-macro-ini-panel">
          <Stack spacing={1}>
            <Typography variant="caption" color="text.secondary">
              Instead of pasting line-by-line in EverQuest, you can paste this under the{' '}
              <b>[Socials]</b> section of <b>{iniName}</b> in your EverQuest folder (while logged out
              or before camping back in). The app never edits game files automatically.
            </Typography>
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
              <TextField
                select
                size="small"
                label="Social Page"
                value={page}
                onChange={(e) => setPage(Number(e.target.value))}
                sx={{ width: 120 }}
              >
                {PAGES.map((p) => (
                  <MenuItem key={p} value={p}>
                    Page {p}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Slot"
                value={button}
                onChange={(e) => setButton(Number(e.target.value))}
                sx={{ width: 120 }}
              >
                {BUTTONS.map((b) => (
                  <MenuItem key={b} value={b}>
                    Button {b}
                  </MenuItem>
                ))}
              </TextField>
              <Box sx={{ flexGrow: 1 }} />
              <Button
                size="small"
                variant="outlined"
                startIcon={copied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
                onClick={() => onCopy('ini-block', snippet)}
                data-testid="sync-macro-copy-ini"
              >
                {copied ? 'Copied INI!' : 'Copy INI block'}
              </Button>
            </Stack>
            <Box
              component="pre"
              data-testid="sync-macro-ini-text"
              sx={{
                m: 0,
                p: 1,
                borderRadius: 1,
                bgcolor: 'action.hover',
                fontFamily: 'monospace',
                fontSize: '0.75rem',
                overflowX: 'auto'
              }}
            >
              {snippet}
            </Box>
          </Stack>
        </Paper>
      </Collapse>
    </Box>
  )
}

export default function SyncMacroDialog({
  open,
  onClose,
  character
}: {
  open: boolean
  onClose: () => void
  character: CharacterRef | null
}): JSX.Element {
  const [includeExtra, setIncludeExtra] = useState(false)
  const { copiedKey, triggerCopy } = useCopiedFlag()

  const syncChar = useMemo(
    () => (character ? { name: character.name, server: character.server } : undefined),
    [character]
  )
  const primaryMacro = useMemo(() => buildSyncMacro(syncChar), [syncChar])
  const extraMacro = useMemo(() => buildExtraOutputsMacro(), [])
  const iniName = useMemo(() => characterIniFileName(syncChar), [syncChar])

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth data-testid="sync-macro-dialog">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pb: 1 }}>
        <TerminalIcon fontSize="small" />
        EverQuest Sync Macro
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">
            Create one EverQuest Social button (<b>Actions → Socials</b>, right-click an empty slot)
            with these 5 lines. Clicking it in game dumps everything EQ Legends Companion reads, and
            the app picks up the fresh files automatically.
          </Typography>

          <MacroLinesCard
            macro={primaryMacro}
            subtitle="Everything the companion consumes today (fits in one 5-line EQ Social button)"
            prefix="primary"
            copiedKey={copiedKey}
            onCopy={triggerCopy}
          />

          <Alert severity="info" variant="outlined" sx={{ py: 0.5 }}>
            <Typography variant="caption" component="div" sx={{ fontWeight: 600, mb: 0.25 }}>
              Before pressing the macro in game:
            </Typography>
            <Box component="ol" sx={{ m: 0, pl: 2.25 }}>
              {INVENTORY_STEPS.map((step) => (
                <Typography key={step} component="li" variant="caption">
                  {step}
                </Typography>
              ))}
            </Box>
          </Alert>

          <Divider />

          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={includeExtra}
                onChange={(e) => setIncludeExtra(e.target.checked)}
                data-testid="sync-macro-extra-toggle"
              />
            }
            label={
              <Typography variant="body2">
                Also generate a second macro for extra raw <code>/outputfile</code> dumps
              </Typography>
            }
          />

          <Collapse in={includeExtra} unmountOnExit>
            <MacroLinesCard
              macro={extraMacro}
              subtitle="Spellbook, AA, Factions, Guild, and Raid raw exports (not yet parsed by the app)"
              prefix="extra"
              copiedKey={copiedKey}
              onCopy={triggerCopy}
            />
          </Collapse>

          <IniSnippetPanel
            macro={primaryMacro}
            extraMacro={includeExtra ? extraMacro : null}
            iniName={iniName}
            copiedKey={copiedKey}
            onCopy={triggerCopy}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  )
}
