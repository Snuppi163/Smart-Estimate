import { describe, expect, it } from 'vitest';
import { emptyWorkspace } from '../src/domain/model';
import type { Need, Offer, Supplier, Workspace } from '../src/domain/model';
import { fromDecimal, lineAmounts } from '../src/domain/money';
import { comparisons } from '../src/domain/matching';
import { findIssues, optimize, supplierComparison } from '../src/domain/estimate';
import { demoWorkspace } from '../src/domain/demo';

const monitor = (overrides: Partial<Need> = {}): Need => ({ id: 'm', sku: 'M-01', name: 'Монитор 24 дюйма', quantity: 1000, unit: 'шт', ...overrides });
const vendor = (id: string, extras: Partial<Supplier> = {}): Supplier => ({ id, name: id, shipping: 0, freeShipping: null, minimum: 0, ...extras });
const price = (id: string, supplierId = 'a', overrides: Partial<Offer> = {}): Offer => ({
  id, supplierId, sku: 'M01', name: 'Монитор 24 дюйма', unit: 'шт', price: 10000, discount: 0,
  vat: 0, vatIncluded: true, available: null, ...overrides,
});
const create = (data: Partial<Workspace>) => ({ ...emptyWorkspace(), ...data });
const compute = (data: Workspace) => optimize(data, comparisons(data));

describe('Детерминированный расчёт', () => {
  it('разбирает рубли, проценты и дробные количества без округления входа', () => {
    expect(fromDecimal('12 345,67', 2, 2_000_000)).toBe(1_234_567);
    expect(fromDecimal('1.125', 3, 10_000)).toBe(1125);
    for (const value of ['1e3', '1,005', '-2', '', '1 3', '0x20']) expect(fromDecimal(value, 2, 100_000)).toBeNull();
    expect(fromDecimal('0', 2, 10)).toBe(0);
  });

  it('округляет базу, скидку и налог по строке и выделяет включённый НДС', () => {
    const need = monitor({ quantity: 1250 });
    const offer = price('p', 'a', { price: 10001, discount: 1250, vat: 2200 });
    expect(lineAmounts(need, offer)).toEqual({ base: 12501, discount: 1563, vat: 1972, net: 8966, gross: 10938 });
    expect(lineAmounts(need, { ...offer, vatIncluded: false })).toEqual({ base: 12501, discount: 1563, vat: 2406, net: 10938, gross: 13344 });
    expect(lineAmounts(need, { ...offer, discount: 10000, vatIncluded: false }).gross).toBe(0);
  });

  it('учитывает скидку и НДС для реального сравнения предложения', () => {
    const data = create({ suppliers: [vendor('a'), vendor('b')], needs: [monitor()],
      offers: [price('a1', 'a', { price: 10000, vat: 2200, vatIncluded: false }), price('b1', 'b', { price: 11800, discount: 100 })],
    });
    expect(compute(data)).toMatchObject({ covered: 1, total: 11682, allocations: [{ candidate: { offer: { id: 'b1' } } }] });
  });

  it('минимизирует сумму корзины с доставкой и порогами заказа', () => {
    const data = create({
      suppliers: [vendor('a', { shipping: 9000, minimum: 20000 }), vendor('b', { shipping: 900, freeShipping: 20000 })],
      needs: [monitor(), monitor({ id: 'm2' })],
      offers: [price('a1', 'a', { price: 10000 }), price('b1', 'b', { price: 10100 })],
    });
    expect(compute(data)).toMatchObject({ total: 20200, shipping: 0, covered: 2, orders: [{ supplier: { id: 'b' } }], exact: true });
  });

  it('ограничивает суммарный остаток при нескольких строках одной позиции', () => {
    const data = create({ suppliers: [vendor('a')], needs: [monitor(), monitor({ id: 'm2' })], offers: [price('a1', 'a', { available: 1500 })] });
    const plan = compute(data);
    expect(plan.covered).toBe(1);
    expect(findIssues(data, plan)).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'stock' }), expect.objectContaining({ code: 'duplicate' })]));
  });

  it('ограничивает подбор одним поставщиком и сигнализирует о бюджете', () => {
    const cable = { sku: 'C-2', name: 'Кабель HDMI 2 метра' };
    const data = create({
      suppliers: [vendor('a'), vendor('b')], needs: [monitor(), monitor({ id: 'm2', ...cable })],
      offers: [price('a1'), price('b2', 'b', cable)], budget: 12000,
    });
    expect(compute(data).covered).toBe(2);
    expect(compute({ ...data, singleSupplier: true }).covered).toBe(1);
    expect(findIssues(data, compute(data)).some(item => item.code === 'budget')).toBe(true);
  });
});

describe('Сопоставление', () => {
  it('сопоставляет нормализованные артикулы и блокирует различающиеся характеристики', () => {
    const data = create({
      suppliers: [vendor('a'), vendor('b')], needs: [monitor()],
      offers: [price('unit', 'a', { unit: 'комплект' }), price('different', 'a', { name: 'Монитор 27 дюйма' }),
        price('correct', 'b', { unit: 'штука' })],
    });
    const [row] = comparisons(data);
    expect(row.hadUnitMismatch).toBe(true);
    expect(row.candidates.map(item => [item.offer.id, item.kind])).toEqual([['correct','sku'], ['different','review']]);
  });
  it('требует подтверждения дубликатов и неоднозначного названия', () => {
    const data = create({ suppliers: [vendor('a')], needs: [monitor({ sku: '' })], offers: [price('one'), price('two', 'a', { sku: 'M-20', price: 8500 })] });
    const base = compute(data);
    expect(base.covered).toBe(0);
    expect(findIssues(data, base)[0].code).toBe('review');
    expect(compute({ ...data, selections: { m: 'two' } }).total).toBe(8500);
  });
  it('демонстрация рассчитывает реальные строки и оставляет спорную позицию', () => {
    const data = demoWorkspace(), rows = comparisons(data), plan = optimize(data, rows);
    expect(data.suppliers).toHaveLength(3);
    expect(plan.covered).toBe(7);
    expect(plan.total).toBe(plan.net + plan.vat + plan.shipping);
    expect(supplierComparison(data, rows).comparableCount).toBeGreaterThan(2);
    expect(findIssues(data, plan).map(row => row.code)).toEqual(expect.arrayContaining(['spread','review','duplicate','units']));
  });
});
