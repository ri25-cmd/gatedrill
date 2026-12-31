const BASE = process.env.ADAPTION_BASE_URL ?? 'https://api.prod.adaptionlabs.ai/api/v1';

export interface Usage { model: string; ms: number; input: number; output: number }

/** POST /responses. Retries only rate limits and server errors. */
async function respond(model: string, body: object, signal?: AbortSignal): Promise<{ raw: any; text: string; usage: Usage }> {
  const key = process.env.ADAPTION_API_KEY;
  if (!key) throw new Error('ADAPTION_API_KEY is not set');
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}/responses`, {
      method: 'POST', signal,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, ...body }),
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || 500 * 2 ** attempt;
      await new Promise(r => setTimeout(r, Math.min(wait, 8000)));
      signal?.throwIfAborted();
      continue;
    }
    if (!res.ok) throw new Error(`Adaption ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const raw: any = await res.json();
    const text = raw.output_text ?? (raw.output ?? []).filter((o: any) => o.type === 'message')
      .flatMap((o: any) => o.content).filter((c: any) => c.type === 'output_text').map((c: any) => c.text).join('');
    return { raw, text, usage: { model, ms: Date.now() - started, input: raw.usage?.input_tokens ?? 0, output: raw.usage?.output_tokens ?? 0 } };
  }
}

export async function askJson(model: string, instructions: string, input: string, schema: object, signal?: AbortSignal): Promise<{ value: any; usage: Usage }> {
  const { text, usage } = await respond(model, { instructions, input, text: { format: { type: 'json_schema', name: 'result', schema, strict: true } } }, signal);
  return { value: JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')), usage };
}

/**
 * Plain-text call, optionally grounded in an indexed Adaption dataset.
 * Hosted models often skip file_search when a JSON schema is enforced, so grounded calls use text
 * and the caller gets proof of retrieval: an empty `found` means nothing was looked up.
 */
export async function askText(model: string, instructions: string, input: string, datasetId?: string, signal?: AbortSignal) {
  const search = datasetId ? { tools: [{ type: 'file_search', dataset_ids: [datasetId] }], tool_choice: 'required', include: ['file_search_call.results'] } : {};
  const { raw, text, usage } = await respond(model, { instructions, input, ...search }, signal);
  const found: string[] = (raw.output ?? []).filter((o: any) => o.type === 'file_search_call').flatMap((o: any) => (o.results ?? []).map((r: any) => String(r.text)));
  return { text, found, usage };
}
