import type { Need, Offer, Workspace } from './model';
import { lineAmounts } from './money';
import type { LineAmounts } from './money';

export const normalizeSku = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[\s‐‑–—-]+/g, '');
export const normalizeName = (value: string) => value.normalize('NFKC').toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\d]+/gu, ' ').trim();
export function normalizeUnit(value: string) {
  const unit = normalizeName(value);
  const aliases: Record<string, string> = { 'штука': 'шт', 'штук': 'шт', pcs: 'шт', 'комплект': 'компл', 'услуга': 'усл', 'метр': 'м' };
  return aliases[unit] ?? unit;
}

type Entry = { sku: string; name: string; unit: string; tokens: Set<string> };
const matchEntry = (record: Need | Offer): Entry => {
  const name = normalizeName(record.name);
  return { sku: normalizeSku(record.sku), name, unit: normalizeUnit(record.unit), tokens: new Set(name.split(' ').filter(Boolean)) };
};

function similarity(left: Entry, right: Entry) {
  const common = [...left.tokens].filter(token => right.tokens.has(token)).length;
  return 2 * common / Math.max(1, left.tokens.size + right.tokens.size);
}

export type Candidate = {
  offer: Offer;
  kind: 'sku' | 'name' | 'review';
  reason: string;
  stock: boolean;
  rank: number;
  amounts: LineAmounts;
};
export type Comparison = { need: Need; candidates: Candidate[]; duplicate: boolean; hadUnitMismatch: boolean };

export function comparisons(workspace: Workspace): Comparison[] {
  const validSuppliers = new Set(workspace.suppliers.map(supplier => supplier.id));
  const offers = workspace.offers.filter(offer => validSuppliers.has(offer.supplierId)).map(offer => ({ offer, entry: matchEntry(offer) }));
  const identity = (entry: Entry) => entry.sku ? 'sku:' + entry.sku : 'name:' + entry.name + ':' + entry.unit;
  const offerCounts = new Map<string, number>();
  const nameCounts = new Map<string, number>();
  const needCounts = new Map<string, number>();
  const offerKey = (offer: Offer, entry: Entry) => offer.supplierId + ':' + identity(entry);
  for (const { offer, entry } of offers) {
    const key = offerKey(offer, entry);
    offerCounts.set(key, (offerCounts.get(key) ?? 0) + 1);
    const nameKey = offer.supplierId + ':' + entry.name + ':' + entry.unit;
    nameCounts.set(nameKey, (nameCounts.get(nameKey) ?? 0) + 1);
  }
  const needs = workspace.needs.map(need => ({ need, entry: matchEntry(need) }));
  for (const { entry } of needs) {
    const key = identity(entry);
    needCounts.set(key, (needCounts.get(key) ?? 0) + 1);
  }

  return needs.map(({ need, entry }) => {
    const candidates: Candidate[] = [];
    let hadUnitMismatch = false;
    for (const { offer, entry: item } of offers) {
      const sameSku = Boolean(entry.sku) && entry.sku === item.sku;
      const sameName = entry.name === item.name;
      const likeness = sameName ? 1 : similarity(entry, item);
      const manual = workspace.selections[need.id] === offer.id;
      if (!sameSku && !sameName && !manual && likeness < .42) continue;
      if (entry.unit !== item.unit) {
        hadUnitMismatch = true;
        continue;
      }
      const duplicate = (offerCounts.get(offerKey(offer, item)) ?? 0) > 1;
      const ambiguousName = !sameSku && sameName && (nameCounts.get(offer.supplierId + ':' + item.name + ':' + item.unit) ?? 0) > 1;
      const numbers = (text: string) => text.match(/\d+/g)?.join(' ') ?? '';
      const conflictingNumbers = Boolean(numbers(entry.name) && numbers(item.name) && numbers(entry.name) !== numbers(item.name));
      const conflictingSku = Boolean(entry.sku && item.sku && !sameSku);
      const kind = duplicate || ambiguousName || conflictingSku || conflictingNumbers || (sameSku && likeness < .6) || (!sameSku && !sameName) ? 'review' :
        sameSku ? 'sku' : 'name';
      const reason = duplicate ? 'Дубликат у поставщика' : conflictingSku ? 'Различаются артикулы' :
        ambiguousName ? 'Одно название у нескольких предложений' : conflictingNumbers ? 'В названиях различаются числовые характеристики' :
        sameSku && likeness < .6 ? 'Артикул совпал, название отличается' :
        kind === 'sku' ? 'Совпадает артикул' : kind === 'name' ? 'Совпадает название' : 'Похожее название';
      candidates.push({
        offer, kind, reason, rank: sameSku ? 3 + likeness : sameName ? 2 : likeness,
        stock: offer.available === null || offer.available >= need.quantity,
        amounts: lineAmounts(need, offer),
      });
    }
    candidates.sort((a, b) => Number(b.offer.id === workspace.selections[need.id]) - Number(a.offer.id === workspace.selections[need.id]) ||
      Number(a.kind === 'review') - Number(b.kind === 'review') || b.rank - a.rank || a.amounts.gross - b.amounts.gross || (a.offer.id < b.offer.id ? -1 : a.offer.id > b.offer.id ? 1 : 0));
    return { need, candidates, duplicate: (needCounts.get(identity(entry)) ?? 0) > 1, hadUnitMismatch };
  });
}
