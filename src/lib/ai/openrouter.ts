/**
 * Minimal OpenRouter client (OpenAI-compatible chat completions API).
 * https://openrouter.ai/docs
 */

export const DEFAULT_MODEL = 'anthropic/claude-sonnet-5.5';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export class AiError extends Error {
  constructor(
    message: string,
    public status = 500,
  ) {
    super(message);
  }
}

export function aiConfig() {
  return {
    enabled: !!process.env.OPENROUTER_API_KEY,
    model: process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
  };
}

export async function chat(
  messages: ChatMessage[],
  opts: { json?: boolean; temperature?: number; maxTokens?: number } = {},
): Promise<string> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new AiError('AI is not configured: set OPENROUTER_API_KEY in your environment.', 503);
  const { model } = aiConfig();

  const base = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'X-Title': 'Paint Compatibility Advisor',
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: opts.temperature ?? 0.2,
      max_tokens: opts.maxTokens ?? 2000,
      ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
    }),
    signal: AbortSignal.timeout(120_000),
  });

  const body = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  } | null;
  if (!res.ok || !body) {
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    throw new AiError(`OpenRouter error: ${msg}`, res.status === 401 ? 401 : 502);
  }
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new AiError('The AI returned an empty answer.', 502);
  return content;
}

/** Parse JSON from a model answer, tolerating code fences and surrounding prose. */
export function parseJsonLoose(text: string): unknown {
  const unfenced = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(unfenced);
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(unfenced.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new AiError('Could not read the AI answer as JSON.', 502);
  }
}
