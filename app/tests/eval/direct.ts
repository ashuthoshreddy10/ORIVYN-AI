/** Model servers of llama.cpp without a hub in between, for comparing models. */
import type { ChatMessage, EmbeddingProvider, LLMProvider } from '../../core/ai';
import { encodeVector } from '../../core/vector';

const post = async (port: string, path: string, body: object, signal?: AbortSignal) => {
  const r = await fetch(`http://127.0.0.1:${port}/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json() as Promise<unknown>;
};
const chat = async (port: string, messages: ChatMessage[], max: number, schema?: object, signal?: AbortSignal) =>
  ((await post(port, '/chat/completions', { messages, max_tokens: max, temperature: 0, chat_template_kwargs: { enable_thinking: false }, ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'out', strict: true, schema } } } : {}) }, signal)) as { choices: { message: { content: string } }[] }).choices[0]!.message.content;
export const directLlm = (port: string, label: string): LLMProvider => ({
  place: 'hub', label, budget: 7000,
  async *stream(m, max, signal) { yield await chat(port, m, max, undefined, signal); },
  json: async (m, schema, max) => JSON.parse(await chat(port, m, max, schema)),
});
const PREFIX: Record<string, [string, string]> = { 'embeddinggemma-2': ['task: search result | query: ', 'title: none | text: '], 'bge-small-en-v1.5': ['Represent this sentence for searching relevant passages: ', ''] };
export const directEmbedder = (port: string, model = 'embeddinggemma-2'): EmbeddingProvider => ({
  place: 'hub', model,
  embed: async (texts, query) => ((await post(port, '/embeddings', { input: texts.map((t) => PREFIX[model]![query ? 0 : 1] + t.slice(0, 1500)) })) as { data: { index: number; embedding: number[] }[] }).data.sort((a, b) => a.index - b.index).map((d) => encodeVector(d.embedding)),
});
