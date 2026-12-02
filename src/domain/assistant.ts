import { z } from 'zod';
import type { Finding, FindingCode } from './estimate';

export const explanations: Record<FindingCode, { label: string; action: string }> = {
  review: { label: 'Сопоставление', action: 'Сверьте артикул, спецификацию и единицу измерения. Подтвердите соответствие вручную на вкладке «Сопоставление».' },
  stock: { label: 'Остаток', action: 'Запрошенный объём больше доступного. Уточните остаток, измените количество или выберите другое предложение.' },
  missing: { label: 'Нет цены', action: 'Добавьте проверенную строку прайса либо обратитесь к поставщику за ценой. Позиция без цены не входит в итог.' },
  spread: { label: 'Разброс цен', action: 'Сравните комплектацию, скидки и ставки НДС. В проверке используются суммы за одинаковое количество после скидки и с НДС.' },
  duplicate: { label: 'Дубликаты', action: 'Проверьте повторяющиеся артикулы и строки. Подтвердите нужное предложение или удалите лишнюю запись в прайсе.' },
  units: { label: 'Единицы', action: 'Проверьте, за какую единицу выставлена цена. Позиции в разных единицах исключены из прямого сравнения.' },
  budget: { label: 'Бюджет', action: 'Проверьте доставку, объём и альтернативы. Бюджет используется как сигнал при проверке готового расчёта.' },
  import: { label: 'Импорт', action: 'Откройте отчёт загрузки на вкладке «Прайс-листы» и исправьте строки с пустыми значениями или неверным форматом.' },
  approximate: { label: 'Объём подбора', action: 'При большом числе комбинаций результат приблизительный. Проверьте условия ключевых поставщиков и сравните варианты.' },
  terms: { label: 'Условия заказа', action: 'Сверьте минимальный заказ и настройку одного поставщика. Объединение заказов может изменить доступность и доставку.' },
};

const shortText = z.string().trim().min(1).max(120);
const codeSchema = z.enum(['review','stock','missing','spread','duplicate','units','budget','import','approximate','terms']);
export const aiRequestSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('review'), items: z.array(z.object({ code: codeSchema, count: z.number().int().min(1).max(1000) }).strict()).min(1).max(10) }).strict(),
  z.object({ mode: z.literal('match'), target: shortText, options: z.array(shortText).min(1).max(8) }).strict(),
]);
export type AiRequest = z.infer<typeof aiRequestSchema>;

export function reviewSummary(findings: Finding[]) {
  const ordered = [...findings].sort((a, b) => Number(b.severity === 'warning') - Number(a.severity === 'warning'));
  return [...new Set(ordered.map(finding => finding.code))].map(code =>
    ({ code, count: ordered.filter(finding => finding.code === code).length }));
}

export function parseModelOrder(output: unknown, size: number, mode: AiRequest['mode']) {
  if (!output || typeof output !== 'object') return null;
  let choice: unknown;
  if ('response' in output) choice = output.response;
  if (choice === undefined && 'choices' in output && Array.isArray(output.choices)) choice = output.choices[0]?.message?.content;
  if (choice === undefined && 'output' in output && Array.isArray(output.output)) {
    choice = output.output.find(item => item?.type === 'message')?.content?.find((item: { type: string }) => item?.type === 'output_text')?.text;
  }
  if (typeof choice !== 'string' || !/^(?:0|[1-9]\d*(?:\s*,\s*[1-9]\d*){0,9})$/.test(choice.trim())) return null;
  if (mode === 'match' && choice.trim() === '0') return [];
  const positions = [...new Set(choice.split(',').map(Number))];
  if (positions.some(position => position < 1 || position > size) || (mode === 'match' && positions.length !== 1)) return null;
  return positions.map(position => position - 1);
}
