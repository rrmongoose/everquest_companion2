// ============================================================================
// main/coach/llm.ts — zero-dependency multi-provider LLM client (opt-in only).
// ============================================================================
//
// Supports:
//   - Ollama / LM Studio (OpenAI-compatible /chat/completions, free & local)
//   - Google Gemini (/models/<model>:generateContent)
//   - OpenAI (/chat/completions)
//   - Anthropic Claude (/messages)
//
// Only ever sends compact, scrubbed prompt packets built by shared/coach/prompts.ts.

import { coachProviderMeta, type CoachChatTurn, type CoachProvider } from '../../shared/coach/types'
import { getCoachApiKey, getCoachPrefs } from './store'

const REQUEST_TIMEOUT_MS = 45_000

export type LlmCallResult =
  | { ok: true; text: string; provider: CoachProvider; model: string }
  | { ok: false; error: string }

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '')
}

async function fetchJson(
  url: string,
  headers: Record<string, string>,
  body: unknown
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal
    })
    const text = await res.text()
    if (!res.ok) {
      const snippet = text.slice(0, 220).replace(/\s+/g, ' ').trim()
      return { ok: false, error: `HTTP ${res.status}: ${snippet || res.statusText}` }
    }
    try {
      return { ok: true, data: JSON.parse(text) as unknown }
    } catch {
      return { ok: false, error: 'Provider returned invalid JSON.' }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      error: msg.includes('abort') ? 'Request timed out after 45s.' : `Network error: ${msg}`
    }
  } finally {
    clearTimeout(timer)
  }
}

interface ProviderCallParams {
  baseUrl: string
  model: string
  apiKey: string
  system: string
  user: string
  history: readonly CoachChatTurn[]
  jsonMode?: boolean
}

async function callOpenAiCompat(
  p: ProviderCallParams
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const headers: Record<string, string> = {}
  if (p.apiKey) headers.Authorization = `Bearer ${p.apiKey}`
  const messages = [
    { role: 'system', content: p.system },
    ...p.history.map((h) => ({ role: h.role, content: h.text })),
    { role: 'user', content: p.user }
  ]
  const res = await fetchJson(`${trimTrailingSlash(p.baseUrl)}/chat/completions`, headers, {
    model: p.model,
    temperature: 0.3,
    messages
  })
  if (!res.ok) return res
  const data = res.data as { choices?: { message?: { content?: string } }[] }
  const text = data.choices?.[0]?.message?.content?.trim() ?? ''
  return text ? { ok: true, text } : { ok: false, error: 'Provider returned an empty response.' }
}

async function callGemini(
  p: ProviderCallParams
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const url = `${trimTrailingSlash(p.baseUrl)}/models/${encodeURIComponent(p.model)}:generateContent?key=${encodeURIComponent(p.apiKey)}`
  const contents = [
    ...p.history.map((h) => ({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.text }]
    })),
    { role: 'user', parts: [{ text: p.user }] }
  ]
  const generationConfig: Record<string, unknown> = { temperature: 0.3 }
  if (p.jsonMode) generationConfig.responseMimeType = 'application/json'
  const res = await fetchJson(
    url,
    {},
    {
      systemInstruction: { parts: [{ text: p.system }] },
      contents,
      generationConfig
    }
  )
  if (!res.ok) return res
  const data = res.data as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
  const parts = data.candidates?.[0]?.content?.parts ?? []
  const text = parts.map((x) => x.text ?? '').join('\n').trim()
  return text ? { ok: true, text } : { ok: false, error: 'Gemini returned an empty response.' }
}

async function callAnthropic(
  p: ProviderCallParams
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const messages = [
    ...p.history.map((h) => ({ role: h.role, content: h.text })),
    { role: 'user', content: p.user }
  ]
  const res = await fetchJson(
    `${trimTrailingSlash(p.baseUrl)}/messages`,
    {
      'x-api-key': p.apiKey,
      'anthropic-version': '2023-06-01'
    },
    {
      model: p.model,
      max_tokens: 1800,
      temperature: 0.3,
      system: p.system,
      messages
    }
  )
  if (!res.ok) return res
  const data = res.data as { content?: { type?: string; text?: string }[] }
  const text = (data.content ?? [])
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text ?? '')
    .join('\n')
    .trim()
  return text ? { ok: true, text } : { ok: false, error: 'Claude returned an empty response.' }
}

/** Invoke whichever AI Coach provider the user configured in Preferences (or Buddy default). */
export async function invokeCoachLlm(
  system: string,
  user: string,
  history: readonly CoachChatTurn[] = [],
  jsonMode = false
): Promise<LlmCallResult> {
  const prefs = getCoachPrefs()
  if (prefs.provider === 'none') {
    return {
      ok: false,
      error: 'In-app AI is turned off. Configure a provider in Preferences -> AI Coach, or use "Copy AI Prompt".'
    }
  }

  const meta = coachProviderMeta(prefs.provider)
  const apiKey = getCoachApiKey()
  if (meta.needsApiKey && !apiKey) {
    return {
      ok: false,
      error: `Missing API key for ${meta.label}. Add your key in Preferences -> AI Coach.`
    }
  }

  const params: ProviderCallParams = {
    baseUrl: prefs.baseUrl || meta.defaultBaseUrl,
    model: prefs.model || meta.defaultModel,
    apiKey,
    system,
    user,
    history: history.slice(-10),
    jsonMode
  }

  let res: { ok: true; text: string } | { ok: false; error: string }
  if (prefs.provider === 'gemini') res = await callGemini(params)
  else if (prefs.provider === 'anthropic') res = await callAnthropic(params)
  else res = await callOpenAiCompat(params)

  if (!res.ok) return res
  return { ok: true, text: res.text, provider: prefs.provider, model: params.model }
}
