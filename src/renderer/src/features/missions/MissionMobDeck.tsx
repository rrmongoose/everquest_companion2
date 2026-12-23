// features/missions/MissionMobDeck.tsx — clickable Mob Target Cards with hydrated
// local drops, worn gear comparisons, clicky badges, and deep links to Mobs & Loot.

import { type JSX, useState } from 'react'
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Button,
  Chip,
  Paper,
  Stack,
  Typography
} from '@mui/material'
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import type { MissionDropItem, MissionMobCard } from '@shared/missions/types'
import type { MobTarget } from '../mobs/mobTarget'

function DropRow({
  drop,
  onOpenLoot
}: {
  drop: MissionDropItem
  onOpenLoot: (item?: string) => void
}): JSX.Element {
  return (
    <Paper
      variant="outlined"
      sx={{
        px: 1.25,
        py: 0.75,
        borderColor: drop.lootedInSession ? 'success.main' : 'divider'
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
        <Stack spacing={0.25} sx={{ minWidth: 0, flexGrow: 1 }}>
          <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {drop.name}
            </Typography>
            {drop.slot && <Chip size="small" label={drop.slot} sx={{ height: 20, fontSize: 11 }} />}
            {drop.clickyEffect && (
              <Chip
                size="small"
                icon={<AutoFixHighIcon sx={{ fontSize: 13 }} />}
                label={`Click: ${drop.clickyEffect}`}
                color="info"
                variant="outlined"
                sx={{ height: 20, fontSize: 11 }}
              />
            )}
            {drop.lootedInSession && <Chip size="small" label="Looted!" color="success" sx={{ height: 20, fontSize: 11 }} />}
            {drop.owned && !drop.lootedInSession && (
              <Chip size="small" label="Owned" variant="outlined" sx={{ height: 20, fontSize: 11 }} />
            )}
          </Stack>
          {drop.statSummary && (
            <Typography variant="caption" color="text.secondary">
              {drop.statSummary}
            </Typography>
          )}
          {drop.wornItemName && (
            <Typography variant="caption" color="warning.main">
              Currently wearing: {drop.wornItemName}
            </Typography>
          )}
        </Stack>
        <Button
          size="small"
          variant="text"
          endIcon={<OpenInNewIcon sx={{ fontSize: 14 }} />}
          onClick={() => onOpenLoot(drop.name)}
        >
          Item
        </Button>
      </Stack>
    </Paper>
  )
}

export default function MissionMobDeck({
  cards,
  onOpenMob,
  onOpenLoot
}: {
  cards: readonly MissionMobCard[]
  onOpenMob: (target: MobTarget) => void
  onOpenLoot: (item?: string) => void
}): JSX.Element | null {
  const [expandedId, setExpandedId] = useState<string | null>(cards[0]?.id ?? null)
  if (cards.length === 0) return null

  return (
    <Stack spacing={1} data-testid="mission-mob-deck">
      <Typography variant="subtitle2">Target Mob Deck ({cards.length} mobs)</Typography>
      {cards.map((card) => {
        const hasClicky = card.drops.some((d) => Boolean(d.clickyEffect))
        return (
          <Accordion
            key={card.id}
            variant="outlined"
            disableGutters
            expanded={expandedId === card.id}
            onChange={(_e, isOpen) => setExpandedId(isOpen ? card.id : null)}
          >
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ width: '100%', pr: 1 }}>
                <Typography variant="subtitle2">{card.mobName}</Typography>
                {card.camp && <Chip size="small" label={card.camp} color="secondary" variant="outlined" />}
                <Chip size="small" label={card.zone} variant="outlined" />
                <Chip size="small" label={`${card.drops.length} drop${card.drops.length === 1 ? '' : 's'}`} />
                {hasClicky && <Chip size="small" label="Clicky" color="info" variant="outlined" />}
              </Stack>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={1}>
                <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
                  <Typography variant="body2" color="text.secondary">
                    {card.why}
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    endIcon={<OpenInNewIcon sx={{ fontSize: 14 }} />}
                    onClick={() => onOpenMob({ mob: card.mobName })}
                  >
                    Open in Mobs tab
                  </Button>
                </Stack>
                <Stack spacing={0.75}>
                  {card.drops.map((d) => (
                    <DropRow key={`${card.id}-${d.name}`} drop={d} onOpenLoot={onOpenLoot} />
                  ))}
                </Stack>
              </Stack>
            </AccordionDetails>
          </Accordion>
        )
      })}
    </Stack>
  )
}
