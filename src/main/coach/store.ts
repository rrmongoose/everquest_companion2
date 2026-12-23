// ============================================================================
// main/coach/store.ts — encrypted persistence for optional AI Coach settings.
// ============================================================================
//
// Additive optional key (`coach`) in electron-store — no schema migration needed.
// API keys are encrypted via Electron's OS-backed `safeStorage` (Windows DPAPI)
// whenever available, and the raw key is NEVER returned across IPC to the renderer.

import { safeStorage } from 'electron'
import {
  coachProviderMeta,
  isCoachProvider,
  type CoachPrefs,
  type CoachPrefsUpdate,
  type CoachProvider
} from '../../shared/coach/types'
import { settingsStore } from '../store'

declare const __EQ_BUDDY_AI_PROVIDER__: string | undefined
declare const __EQ_BUDDY_AI_MODEL__: string | undefined
declare const __EQ_BUDDY_AI_BASE_URL__: string | undefined
declare const __EQ_BUDDY_AI_KEY__: string | undefined

interface BuddyBuildDefaults {
  provider: CoachProvider
  model: string
  baseUrl: string
  apiKey: string
}

function readBuddyDefaults(): BuddyBuildDefaults | null {
  const rawProv = typeof __EQ_BUDDY_AI_PROVIDER__ === 'string' ? __EQ_BUDDY_AI_PROVIDER__.trim() : ''
  if (!isCoachProvider(rawProv) || rawProv === 'none') return null
  const meta = coachProviderMeta(rawProv)
  const key = typeof __EQ_BUDDY_AI_KEY__ === 'string' ? __EQ_BUDDY_AI_KEY__.trim() : ''
  if (meta.needsApiKey && !key) return null
  const model =
    typeof __EQ_BUDDY_AI_MODEL__ === 'string' && __EQ_BUDDY_AI_MODEL__.trim()
      ? __EQ_BUDDY_AI_MODEL__.trim()
      : meta.defaultModel
  const baseUrl =
    typeof __EQ_BUDDY_AI_BASE_URL__ === 'string' && __EQ_BUDDY_AI_BASE_URL__.trim()
      ? __EQ_BUDDY_AI_BASE_URL__.trim()
      : meta.defaultBaseUrl
  return { provider: rawProv, model, baseUrl, apiKey: key }
}

export interface StoredCoachPrefs {
  provider: CoachProvider
  model: string
  baseUrl: string
  /** Base64 safeStorage ciphertext (prefixed `enc:`) or fallback `raw:` if unavailable. */
  apiKeyStored?: string
}

function encryptKey(plain: string): string {
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return `enc:${safeStorage.encryptString(plain).toString('base64')}`
    }
  } catch {
    // Fall through to base64 fallback only when OS keyring is unavailable (e.g. headless CI).
  }
  return `b64:${Buffer.from(plain, 'utf8').toString('base64')}`
}

function decryptKey(stored: string | undefined): string {
  if (!stored) return ''
  try {
    if (stored.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'))
    }
    if (stored.startsWith('b64:')) {
      return Buffer.from(stored.slice(4), 'base64').toString('utf8')
    }
  } catch {
    return ''
  }
  return ''
}

function readStored(): StoredCoachPrefs {
  const raw = settingsStore.get('coach') as Partial<StoredCoachPrefs> | undefined
  const provider: CoachProvider = isCoachProvider(raw?.provider) ? raw.provider : 'none'
  const meta = coachProviderMeta(provider)
  return {
    provider,
    model: typeof raw?.model === 'string' && raw.model.trim() ? raw.model.trim() : meta.defaultModel,
    baseUrl:
      typeof raw?.baseUrl === 'string' && raw.baseUrl.trim()
        ? raw.baseUrl.trim()
        : meta.defaultBaseUrl,
    apiKeyStored: typeof raw?.apiKeyStored === 'string' && raw.apiKeyStored ? raw.apiKeyStored : undefined
  }
}

export function getCoachPrefs(): CoachPrefs {
  const s = readStored()
  if (s.provider === 'none') {
    const buddy = readBuddyDefaults()
    if (buddy) {
      return {
        provider: buddy.provider,
        model: buddy.model,
        baseUrl: buddy.baseUrl,
        hasApiKey: Boolean(buddy.apiKey),
        usingBuddyDefault: true
      }
    }
  }
  return {
    provider: s.provider,
    model: s.model,
    baseUrl: s.baseUrl,
    hasApiKey: Boolean(s.apiKeyStored)
  }
}

export function getCoachApiKey(): string {
  const s = readStored()
  if (s.provider === 'none') {
    return readBuddyDefaults()?.apiKey ?? ''
  }
  return decryptKey(s.apiKeyStored)
}

function resolveTextField(
  patchVal: string | undefined,
  curVal: string,
  defaultVal: string,
  providerChanged: boolean
): string {
  if (typeof patchVal === 'string') return patchVal.trim() || defaultVal
  return providerChanged ? defaultVal : curVal
}

function resolveKeyPatch(
  patchKey: string | null | undefined,
  curStored: string | undefined
): string | undefined {
  if (patchKey === null) return undefined
  if (typeof patchKey === 'string' && patchKey.trim()) return encryptKey(patchKey.trim())
  return curStored
}

export function updateCoachPrefs(patch: CoachPrefsUpdate): CoachPrefs {
  const cur = readStored()
  const provider: CoachProvider =
    patch.provider !== undefined && isCoachProvider(patch.provider) ? patch.provider : cur.provider
  const providerChanged = provider !== cur.provider
  const meta = coachProviderMeta(provider)

  const nextModel = resolveTextField(patch.model, cur.model, meta.defaultModel, providerChanged)
  const nextBaseUrl = resolveTextField(patch.baseUrl, cur.baseUrl, meta.defaultBaseUrl, providerChanged)
  const nextKey = resolveKeyPatch(patch.apiKey, cur.apiKeyStored)

  const next: StoredCoachPrefs = {
    provider,
    model: nextModel,
    baseUrl: nextBaseUrl,
    ...(nextKey ? { apiKeyStored: nextKey } : {})
  }
  settingsStore.set('coach', next)
  return getCoachPrefs()
}
