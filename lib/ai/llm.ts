/**
 * Minimal, provider-agnostic LLM call used for optional plain-English replay notes.
 * Set ANTHROPIC_API_KEY or OPENAI_API_KEY (Anthropic wins when both are set), or an
 * OpenAI-compatible local server with LLM_BASE_URL (for example Ollama at http://localhost:11434/v1).
 * With none configured, callLLM throws LLMNotConfiguredError and the feature stays off.
 */
export interface LLMMessage {
  role: "user" | "assistant"
  content: string
}

export interface LLMCallOptions {
  task?: string
  callerId?: string
  system?: string
  messages: LLMMessage[]
  maxTokens?: number
  temperature?: number
}

export interface LLMResponse {
  text: string
  model: string
}

export class LLMNotConfiguredError extends Error {
  constructor() {
    super("No LLM provider configured (set ANTHROPIC_API_KEY, OPENAI_API_KEY or LLM_BASE_URL)")
  }
}

export const llmConfigured = (): boolean =>
  Boolean(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY || process.env.LLM_BASE_URL)

export async function callLLM(opts: LLMCallOptions): Promise<LLMResponse> {
  const maxTokens = opts.maxTokens ?? 400
  const temperature = opts.temperature ?? 0.2
  const signal = AbortSignal.timeout(30_000)

  if (process.env.ANTHROPIC_API_KEY) {
    const model = process.env.ANTHROPIC_MODEL || "claude-haiku-5-5"
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({ model, max_tokens: maxTokens, temperature, system: opts.system, messages: opts.messages }),
      signal,
    })
    if (!res.ok) throw new Error(`Anthropic API ${res.status}`)
    const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> }
    return { text: (data.content ?? []).map((c) => c.text ?? "").join(""), model }
  }

  const base = (process.env.LLM_BASE_URL || (process.env.OPENAI_API_KEY ? "https://api.openai.com/v1" : "")).replace(/\/+$/, "")
  if (!base) throw new LLMNotConfiguredError()
  const model = process.env.LLM_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini"
  const messages = [...(opts.system ? [{ role: "system", content: opts.system }] : []), ...opts.messages]
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(process.env.OPENAI_API_KEY ? { authorization: `Bearer ${process.env.OPENAI_API_KEY}` } : {}),
    },
    body: JSON.stringify({ model, max_tokens: maxTokens, temperature, messages }),
    signal,
  })
  if (!res.ok) throw new Error(`LLM API ${res.status}`)
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
  return { text: data.choices?.[0]?.message?.content ?? "", model }
}
