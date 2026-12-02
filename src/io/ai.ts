import type { AiRequest } from '../domain/assistant';

const endpoint = import.meta.env.VITE_ESTIMATE_AI_URL?.replace(/\/+$/, '');
export const aiEnabled = Boolean(endpoint);

export async function requestAi(input: AiRequest, signal: AbortSignal = AbortSignal.timeout(12000)) {
  if (!endpoint) throw new Error('Workers AI не подключён.');
  const response = await fetch(endpoint + '/api/estimate/assist', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(response.status === 429 ? 'Лимит Workers AI временно исчерпан.' : 'Workers AI временно недоступен.');
  const result = await response.json() as { order?: unknown };
  const max = input.mode === 'match' ? input.options.length : input.items.length;
  if (!Array.isArray(result.order) || result.order.some(value => !Number.isInteger(value) || value < 0 || value >= max)) {
    throw new Error('Workers AI вернул непроверяемый ответ.');
  }
  return result.order as number[];
}
