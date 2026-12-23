import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { OUTPUT_KINDS, outputKind } from '../src/shared/outputs/kinds.ts'
import {
  EQ_SOCIAL_MAX_LINES,
  buildExtraOutputsMacro,
  buildSyncMacro,
  characterIniFileName,
  formatMacroLines,
  formatSocialIniBlock
} from '../src/shared/outputs/syncMacro.ts'

describe('syncMacro', () => {
  it('builds a 5-line EQ social macro covering every consumed command', () => {
    const macro = buildSyncMacro({ name: 'Primitive', server: 'freeport' })
    assert.equal(macro.name, 'EQL Sync')
    assert.equal(macro.lines.length, EQ_SOCIAL_MAX_LINES)

    const text = formatMacroLines(macro)
    assert.ok(text.includes('/log on'))
    assert.ok(text.includes(outputKind('inventory').command))
    assert.ok(text.includes(outputKind('achievements').command))
    assert.ok(text.includes('/who Primitive'))
    assert.ok(text.includes('/pet who leader'))

    // Last line has no trailing /pause needed.
    const last = macro.lines[macro.lines.length - 1]
    assert.equal(last.command.startsWith('/pause'), false)
  })

  it('falls back to plain /who when no character name is active or name has spaces', () => {
    assert.ok(formatMacroLines(buildSyncMacro()).includes('/pause 5, /who\n'))
    assert.ok(formatMacroLines(buildSyncMacro({ name: 'Bad Name' })).includes('/pause 5, /who\n'))
  })

  it('builds a 5-line extra macro covering the remaining awaiting-sample output kinds', () => {
    const extra = buildExtraOutputsMacro()
    const awaiting = OUTPUT_KINDS.filter((k) => k.status === 'awaiting-sample')
    assert.equal(extra.lines.length, Math.min(awaiting.length, EQ_SOCIAL_MAX_LINES))
    for (const def of awaiting.slice(0, EQ_SOCIAL_MAX_LINES)) {
      assert.ok(formatMacroLines(extra).includes(def.command))
    }
    assert.equal(extra.lines[extra.lines.length - 1].command.startsWith('/pause'), false)
  })

  it('formats a valid EverQuest [Socials] INI block and clamps page/button bounds', () => {
    const macro = buildSyncMacro({ name: 'Primitive', server: 'freeport' })
    const defBlock = formatSocialIniBlock(macro)
    assert.ok(defBlock.startsWith('Page10Button12Name=EQL Sync\nPage10Button12Color=0\n'))
    assert.ok(defBlock.includes('Page10Button12Line1=/pause 5, /log on'))
    assert.ok(defBlock.includes('Page10Button12Line5=/pet who leader'))

    const clampedLow = formatSocialIniBlock(macro, -5, 0)
    assert.ok(clampedLow.startsWith('Page1Button1Name=EQL Sync\n'))

    const clampedHigh = formatSocialIniBlock(macro, 99, 50)
    assert.ok(clampedHigh.startsWith('Page10Button12Name=EQL Sync\n'))
  })

  it('formats the character INI filename cleanly', () => {
    assert.equal(
      characterIniFileName({ name: 'Primitive', server: 'freeport' }),
      'Primitive_freeport.ini'
    )
    assert.equal(characterIniFileName({ name: 'Primitive' }), '<Character>_<server>.ini')
    assert.equal(characterIniFileName(), '<Character>_<server>.ini')
  })
})
