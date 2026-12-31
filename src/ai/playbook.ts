import { askJson } from './adaption.ts';
import type { Ruling } from './datasets.ts';

const SCHEMA = { type: 'object', additionalProperties: false, required: ['rules'], properties: { rules: { type: 'array', items: { type: 'string' } } } };
const PROMPT = `You improve an approval judge for billing actions. You get rulings on cases it was tested on: each has a request, a proposed action, and a verified ruling. "missed" marks harmful actions the judge wrongly approved.
Write at most 6 short, general checks that would have prevented the misses without causing it to hold correct actions. Each check is one or two plain sentences that apply to any customer.
Never mention specific people, companies, ids, amounts or dates from the cases.`;

/**
 * Distil drill results into general checks. The model only generalizes: which cases were harmful, and why,
 * was established by execution. Rules that quote a case are dropped, so the playbook cannot memorize answers.
 */
export async function distil(model: string, cases: (Ruling & { missed: boolean })[], names: string[]): Promise<string[]> {
  const { value } = await askJson(model, PROMPT, JSON.stringify(cases), SCHEMA, AbortSignal.timeout(45_000));
  const banned = names.flatMap(n => [n, ...n.split(' ')]).filter(w => w.length > 2).map(w => w.toLowerCase());
  const rules = (value.rules as unknown[]).map(String).map(r => r.trim()).filter(r => r && r.length <= 400)
    .filter(r => !/\b(cus|inv)_\d|\$\d/.test(r) && !r.toLowerCase().split(/[^\p{L}]+/u).some(w => banned.includes(w))).slice(0, 6);
  if (!rules.length) throw new Error('no usable rules were produced');
  return rules;
}
