// The language model used for summaries, through any OpenAI-compatible API. The settings have
// the same names as MiroFish's .env. Without them, summaries come from the template.

export type LlmClient = (system: string, user: string) => Promise<string>;

const TIMEOUT_MS = 30_000;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

export function llmFromEnv(env: Record<string, string | undefined>, send: typeof fetch = fetch): LlmClient | null {
  const key = env.LLM_API_KEY?.trim(), model = env.LLM_MODEL_NAME?.trim();
  if (!key || !model) return null;
  const base = URL.parse((env.LLM_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, ''));
  if (!base || (base.protocol !== 'https:' && !(base.protocol === 'http:' && LOCAL.has(base.hostname)))) {
    throw new Error('LLM_BASE_URL must start with https://, or http:// on this computer.');
  }
  return async (system, user) => {
    const res = await send(`${base.href.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`The language model answered ${res.status}.`);
    const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new Error('The language model sent no text.');
    return text;
  };
}
