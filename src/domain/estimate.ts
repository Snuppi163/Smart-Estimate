import type { Supplier, Workspace } from './model';
import type { Candidate, Comparison } from './matching';

export type Allocation = { comparison: Comparison; candidate: Candidate | null };
export type Order = { supplier: Supplier; gross: number; shipping: number; count: number; minimumMet: boolean };
export type Plan = {
  allocations: Allocation[]; orders: Order[];
  net: number; vat: number; discount: number; goods: number; shipping: number; total: number;
  covered: number; exact: boolean;
};

const searchLimit = 40_000;
const beamWidth = 80;

function delivery(supplier: Supplier, gross: number) {
  return supplier.freeShipping !== null && gross >= supplier.freeShipping ? 0 : supplier.shipping;
}

export function optimize(workspace: Workspace, rows: Comparison[]): Plan {
  const suppliers = workspace.suppliers;
  const indices = new Map(suppliers.map((supplier, index) => [supplier.id, index]));
  const options = rows.map(({ need, candidates }) => {
    const selected = workspace.selections[need.id];
    const eligible = candidates.filter(candidate => candidate.stock && (selected ? candidate.offer.id === selected : candidate.kind !== 'review'));
    return [...eligible, null];
  });
  const exact = options.reduce((count, row) => Math.min(searchLimit + 1, count * row.length), 1) <= searchLimit;
  type State = { path: (Candidate | null)[]; totals: number[]; counts: number[]; used: Map<string, number>; covered: number; cost: number };
  const seed: State = { path: [], totals: suppliers.map(() => 0), counts: suppliers.map(() => 0), used: new Map(), covered: 0, cost: 0 };
  const rank = (a: State, b: State) => b.covered - a.covered || a.cost - b.cost;
  const feasible = (state: State) => state.counts.every((count, index) => count === 0 || state.totals[index] >= suppliers[index].minimum);

  function next(state: State, candidate: Candidate | null): State | null {
    const path = [...state.path, candidate];
    if (!candidate) return { ...state, path };
    const slot = indices.get(candidate.offer.supplierId);
    if (slot === undefined || (workspace.singleSupplier && state.counts.some((count, index) => index !== slot && count > 0))) return null;
    let used = state.used;
    if (candidate.offer.available !== null) {
      const required = rows[state.path.length].need.quantity;
      const consumed = (state.used.get(candidate.offer.id) ?? 0) + required;
      if (consumed > candidate.offer.available) return null;
      used = new Map(state.used).set(candidate.offer.id, consumed);
    }
    const totals = state.totals.slice();
    const counts = state.counts.slice();
    const oldDelivery = counts[slot] > 0 ? delivery(suppliers[slot], totals[slot]) : 0;
    totals[slot] += candidate.amounts.gross;
    counts[slot]++;
    return { path, totals, counts, used, covered: state.covered + 1, cost: state.cost + candidate.amounts.gross - oldDelivery + delivery(suppliers[slot], totals[slot]) };
  }

  let best: State = { ...seed, path: rows.map(() => null) };
  if (exact) {
    function visit(state: State, index: number) {
      if (state.covered + rows.length - index < best.covered) return;
      if (index === rows.length) {
        if (feasible(state) && rank(state, best) < 0) best = state;
        return;
      }
      for (const candidate of options[index]) {
        const child = next(state, candidate);
        if (child) visit(child, index + 1);
      }
    }
    visit(seed, 0);
  } else {
    let beam = [seed];
    for (const row of options) {
      beam = beam.flatMap(state => row.map(candidate => next(state, candidate)).filter(state => state !== null)).sort(rank).slice(0, beamWidth);
    }
    const feasibleBest = beam.find(feasible);
    if (feasibleBest) best = feasibleBest;
    // Keep a feasible single-supplier solution even if the beam favors cheap partial baskets.
    for (const supplier of suppliers) {
      let state = seed;
      for (const row of options) {
        const candidate = row.filter(item => item?.offer.supplierId === supplier.id)
          .sort((a, b) => a!.amounts.gross - b!.amounts.gross)[0] ?? null;
        state = next(state, candidate) ?? next(state, null)!;
      }
      if (feasible(state) && rank(state, best) < 0) best = state;
    }
  }

  const allocations = rows.map((comparison, index) => ({ comparison, candidate: best.path[index] ?? null }));
  const orders = suppliers.flatMap((supplier, index) => {
    const count = best.counts[index];
    const gross = best.totals[index];
    return count ? [{ supplier, count, gross, shipping: delivery(supplier, gross), minimumMet: gross >= supplier.minimum }] : [];
  });
  const totals = allocations.reduce((total, { candidate }) => candidate ? {
    net: total.net + candidate.amounts.net,
    vat: total.vat + candidate.amounts.vat,
    discount: total.discount + candidate.amounts.discount,
    goods: total.goods + candidate.amounts.gross,
  } : total, { net: 0, vat: 0, discount: 0, goods: 0 });
  const shipping = orders.reduce((sum, order) => sum + order.shipping, 0);
  return { allocations, orders, ...totals, shipping, total: totals.goods + shipping, covered: best.covered, exact };
}

export type FindingCode = 'review' | 'stock' | 'missing' | 'spread' | 'duplicate' | 'units' | 'budget' | 'import' | 'approximate' | 'terms';
export type Finding = { code: FindingCode; severity: 'warning' | 'info'; title: string; detail: string; needId?: string };

export function findIssues(workspace: Workspace, plan: Plan): Finding[] {
  const findings: Finding[] = [];
  const reserved = new Map<string, number>();
  for (const { comparison, candidate } of plan.allocations) {
    if (candidate) reserved.set(candidate.offer.id, (reserved.get(candidate.offer.id) ?? 0) + comparison.need.quantity);
  }
  for (const { comparison, candidate } of plan.allocations) {
    const { need, candidates } = comparison;
    const active = candidates.filter(item => item.stock && item.kind !== 'review');
    const selected = workspace.selections[need.id];
    const selectedOffer = candidates.find(item => item.offer.id === selected);
    const stockInsufficient = (item: Candidate) => item.offer.available !== null &&
      (reserved.get(item.offer.id) ?? 0) + need.quantity > item.offer.available;
    const flag = (code: FindingCode, detail: string, severity: Finding['severity'] = 'warning') => {
      findings.push({ code, severity, title: need.name, detail, needId: need.id });
    };
    if (!candidate) {
      if (selected && !selectedOffer) flag('missing', 'Выбранное предложение удалено или его единица измерения изменилась.');
      else if (selectedOffer && stockInsufficient(selectedOffer) || candidates.length > 0 && candidates.every(stockInsufficient)) flag('stock', 'Предложения не покрывают запрошенное количество.');
      else if (!selectedOffer && !active.length && candidates.some(item => item.stock)) flag('review', 'Подтвердите соответствие артикула или названия.');
      else if (!candidates.length) flag('missing', 'Нет сопоставимого предложения с ценой.');
      else flag('terms', 'Распределение ограничено минимальной суммой заказа или условием одного поставщика.');
    }
    if (candidates.some(item => item.reason === 'Дубликат у поставщика')) flag('duplicate', 'В прайс-листе поставщика есть повторяющийся артикул или название.');
    if (comparison.duplicate) flag('duplicate', 'Позиция повторяется в потребности. Проверьте количество.');
    if (comparison.hadUnitMismatch) flag('units', 'Есть предложения в другой единице измерения.', 'info');
    const prices = active.map(item => item.amounts.gross);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    if (prices.length > 1 && max > min && (min === 0 || (max - min) * 100 >= min * 12)) flag('spread', 'Разброс сопоставимых цен с НДС и скидкой составляет от 12%.', 'info');
  }
  for (const source of workspace.imports) {
    if (source.issueCount) findings.push({ code: 'import', severity: 'warning', title: source.label, detail: 'Замечаний при импорте: ' + source.issueCount });
  }
  if (workspace.budget !== null && plan.total > workspace.budget) {
    findings.push({ code: 'budget', severity: 'warning', title: 'Бюджет превышен', detail: 'Итог с доставкой превышает установленный предел.' });
  }
  if (!plan.exact) findings.push({ code: 'approximate', severity: 'info', title: 'Приближённый подбор', detail: 'Число комбинаций превышает лимит полного перебора.' });
  return findings;
}

export function supplierComparison(workspace: Workspace, rows: Comparison[]) {
  const comparable = rows.filter(row => workspace.suppliers.length > 0 && workspace.suppliers.every(supplier =>
    row.candidates.some(candidate => candidate.stock && candidate.kind !== 'review' && candidate.offer.supplierId === supplier.id)));
  return {
    comparableCount: comparable.length,
    rows: workspace.suppliers.map(supplier => {
      const eligible = (row: Comparison) => row.candidates.filter(candidate => candidate.stock && candidate.kind !== 'review' && candidate.offer.supplierId === supplier.id);
      const count = rows.filter(row => eligible(row).length > 0).length;
      const gross = comparable.reduce((sum, row) => sum + Math.min(...eligible(row).map(item => item.amounts.gross)), 0);
      return { supplier, count, gross };
    }),
  };
}
