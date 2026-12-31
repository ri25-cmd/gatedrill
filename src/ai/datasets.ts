const BASE = process.env.ADAPTION_BASE_URL ?? 'https://api.prod.adaptionlabs.ai/api/v1';
async function api(method: string, path: string, body?: object) {
  const res = await fetch(BASE + path, { method, headers: { authorization: `Bearer ${process.env.ADAPTION_API_KEY}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`Adaption ${method} ${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json() as any;
}
const poll = async <T>(read: () => Promise<T>, ready: (v: T) => boolean, ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 5000))) { const v = await read(); if (ready(v)) return v; }
  throw new Error('timed out waiting for Adaption');
};

export interface Ruling { situation: string; ruling: string }

/** Publish rulings as a searchable Adaption dataset. An index is immutable, so each lesson cycle makes a new dataset. */
export async function publishRulings(name: string, rows: Ruling[]): Promise<string> {
  const q = (s: string) => `"${s.replaceAll('"', '""')}"`;
  const csv = 'situation,ruling\n' + rows.map(r => `${q(r.situation)},${q(r.ruling)}`).join('\n') + '\n';
  const { upload_url } = await api('POST', '/datasets/upload/initiate', { name, file_format: 'csv' });
  const put = await fetch(upload_url, { method: 'PUT', body: csv });
  if (!put.ok) throw new Error(`upload failed: ${put.status}`);
  const { dataset_id: id } = await api('POST', '/datasets/upload/complete', { s3_key: decodeURIComponent(new URL(upload_url).pathname.slice(1)), name, file_format: 'csv', file_size_bytes: Buffer.byteLength(csv) });
  const s = await poll(() => api('GET', `/datasets/${id}/status`), v => v.row_count != null || v.status === 'failed', 300_000);
  if (s.status === 'failed') throw new Error('dataset import failed');
  await api('POST', `/datasets/${id}/retrieval-index`, { text_columns: ['situation', 'ruling'] });
  const x = await poll(() => api('GET', `/datasets/${id}/retrieval-index`), v => v.status === 'succeeded' || v.status === 'failed', 600_000);
  if (x.status === 'failed') throw new Error(`indexing failed: ${x.error}`);
  return id;
}
