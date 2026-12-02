import { expect, it, vi } from 'vitest';
import worker from '../worker/index';

const origin = 'https://snuppi163.github.io';
const url = 'https://worker.example.com/api/estimate/assist';
function request(data: object, caller = origin) {
  return new Request(url, { method: 'POST', headers: { Origin: caller, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

it('Worker берёт только разрешённые данные и отдаёт проверенные индексы', async () => {
  const run = vi.fn().mockResolvedValue({ response: '2' });
  const env = { SITE_ORIGIN: origin, AI_ENABLED: 'true', AI_RATE: { limit: async () => ({ success: true }) }, AI: { run } };
  const match = { mode: 'match', target: 'Монитор 24 дюйма', options: ['Экран 27 дюймов', 'Экран 24 дюйма'] };
  const response = await worker.fetch(request(match), env);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ order: [1] });
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
  expect((await worker.fetch(request({ ...match, price: 10 }), env)).status).toBe(400);
  expect((await worker.fetch(request(match, 'https://outsider.example'), env)).status).toBe(403);
  expect(run).toHaveBeenCalledOnce();
  run.mockResolvedValue({ response: 'Цена 100 рублей' });
  expect((await worker.fetch(request(match), env)).status).toBe(502);
});

it('Worker возвращает понятные статусы выключенной модели, квоты и сбоя', async () => {
  const run = vi.fn().mockRejectedValue(new Error('Network'));
  const env = { SITE_ORIGIN: origin, AI_ENABLED: 'true', AI_RATE: { limit: async () => ({ success: true }) }, AI: { run } };
  const input = { mode: 'review', items: [{ code: 'duplicate', count: 2 }] };
  expect((await worker.fetch(request(input), { ...env, AI_ENABLED: 'false' })).status).toBe(503);
  expect((await worker.fetch(request(input), { ...env, AI_RATE: { limit: async () => ({ success: false }) } })).status).toBe(429);
  expect((await worker.fetch(request(input), env)).status).toBe(503);
  expect(run).toHaveBeenCalledOnce();
});
