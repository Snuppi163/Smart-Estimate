import { useState } from 'react';
import { Boxes, Calculator, ClipboardList, FileCheck2, Flag, ListChecks, Store, TriangleAlert } from 'lucide-react';
import type { Finding, Plan } from '../domain/estimate';
import { supplierComparison } from '../domain/estimate';
import type { Comparison } from '../domain/matching';
import type { Workspace } from '../domain/model';
import { money, qty } from '../domain/money';
import { Empty, Pill } from './ui';

type Props = { workspace: Workspace; plan: Plan; comparisons: Comparison[]; findings: Finding[] };

export function Overview({ workspace, plan, comparisons, findings }: Props) {
  const [metric, setMetric] = useState<'gross' | 'count'>('gross');
  const [selected, setSelected] = useState<string>();
  const graph = supplierComparison(workspace, comparisons);
  const maximum = Math.max(1, ...graph.rows.map(row => row[metric]));
  const inspect = graph.rows.find(row => row.supplier.id === selected);
  const orderNoun = plan.orders.length === 1 ? 'заказ' : plan.orders.length >= 2 && plan.orders.length <= 4 ? 'заказа' : 'заказов';
  const issueCount = findings.filter(finding => finding.severity === 'warning').length;
  const coverage = workspace.needs.length ? (plan.covered / workspace.needs.length) * 100 : 0;
  const stats = [
    { label: 'Позиций в смете', value: String(workspace.needs.length), note: 'Рассчитано: ' + plan.covered, icon: Boxes, tone: 'blue' },
    { label: 'Поставщики', value: String(workspace.suppliers.length), note: 'Предложений: ' + workspace.offers.length, icon: Store, tone: 'violet' },
    { label: 'Скидка в прайсах', value: money(plan.discount), note: 'По выбранным позициям', icon: Calculator, tone: 'teal' },
    { label: 'Требуют внимания', value: String(issueCount), note: 'Замечаний всего: ' + findings.length, icon: Flag, tone: 'orange' },
  ];
  return <>
    <section className="estimate-hero">
      <div>
        <div className="hero-meta"><span><ClipboardList size={16} /> ТЕКУЩАЯ СМЕТА</span>{workspace.demo && <Pill tone="blue">Демонстрация</Pill>}</div>
        <h2>{workspace.title}</h2>
        <p>{plan.covered} из {workspace.needs.length} позиций рассчитано · {plan.orders.length} {orderNoun}</p>
        <a href="#estimate" className="button hero-action"><FileCheck2 size={17} /> Открыть смету</a>
      </div>
      <div className="hero-amount">
        <span>Сумма с доставкой</span>
        <strong>{money(plan.total)}</strong>
        <div className="hero-progress" role="progressbar" aria-label="Покрытие позиций" aria-valuenow={Math.round(coverage)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: coverage + '%' }} /></div>
        <small>{plan.covered === workspace.needs.length && plan.covered > 0 ? 'Все позиции покрыты' : 'В итог включены позиции с подтверждённой ценой'}</small>
      </div>
    </section>

    <div className="stat-grid">{stats.map(({ label, value, note, icon: Icon, tone }) => <article className="stat panel" key={label}>
      <span className={'tile-icon ' + tone}><Icon size={20} /></span>
      <div><p>{label}</p><strong>{value}</strong><small>{note}</small></div>
    </article>)}</div>

    <div className="overview-grid">
      <section className="panel chart-panel">
        <div className="panel-head"><div><h2>Сравнение поставщиков</h2><p>{metric === 'gross' ? 'Общая корзина · ' + graph.comparableCount + ' позиций с ценой у всех' : 'Позиции с доступным точным совпадением'}</p></div></div>
        <div className="segmented" aria-label="Метрика графика"><button type="button" aria-pressed={metric === 'gross'} onClick={() => setMetric('gross')}>Стоимость</button><button type="button" aria-pressed={metric === 'count'} onClick={() => setMetric('count')}>Покрытие</button></div>
        {!graph.rows.length ? <Empty title="Нет поставщиков">Импортируйте прайс-лист, чтобы построить сравнение.</Empty> :
          metric === 'gross' && graph.comparableCount === 0 ? <Empty title="Нет общей корзины">Режим «Покрытие» покажет доступные позиции по каждому поставщику.</Empty> :
          <div className="bars" aria-label="График поставщиков" role="group">
            {graph.rows.map((row, index) => <button className="bar-row" type="button" aria-pressed={selected === row.supplier.id} key={row.supplier.id}
              onClick={() => setSelected(selected === row.supplier.id ? undefined : row.supplier.id)}>
              <span><b>{row.supplier.name}</b><strong>{metric === 'gross' ? money(row.gross) : row.count + ' из ' + workspace.needs.length}</strong></span>
              <i><i className={'bar shade-' + (index % 3)} style={{ width: row[metric] / maximum * 100 + '%' }} /></i>
            </button>)}
          </div>}
        <p className="chart-caption" aria-live="polite">{inspect ?
          inspect.supplier.name + ' · доставка ' + money(inspect.supplier.shipping) + (inspect.supplier.freeShipping === null ? '' : ', бесплатно от ' + money(inspect.supplier.freeShipping)) :
          metric === 'gross' ? 'Суммы после скидок и с НДС. Доставка учитывается в смете.' : 'Спорные совпадения проверяются вручную.'}</p>
      </section>

      <section className="panel review-panel">
        <div className="panel-head"><div><h2>Проверка сметы</h2><p>Замечания по текущему расчёту</p></div><span className="tile-icon orange"><ListChecks size={20} /></span></div>
        {!findings.length ? <Empty title={workspace.needs.length ? 'Замечаний нет' : 'Проверять пока нечего'} /> :
          <ul className="findings">{[...findings].sort((a, b) => Number(b.severity === 'warning') - Number(a.severity === 'warning')).slice(0, 3).map((finding, index) =>
            <li key={index}><span className={'issue-icon ' + finding.severity}><TriangleAlert size={15} /></span><div><strong>{finding.title}</strong><p>{finding.detail}</p></div></li>)}</ul>}
        <a className="text-button" href="#assistant">Все замечания</a>
      </section>
    </div>

    <section className="panel table-panel">
      <div className="panel-head"><div><h2>Позиции сметы</h2><p>Выбор поставщика с учётом условий заказа</p></div><a className="button secondary small" href="#estimate">Все позиции</a></div>
      {plan.allocations.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Позиции сметы"><table>
        <thead><tr><th>Наименование</th><th>Количество</th><th>Поставщик</th><th className="numeric">Сумма с НДС</th></tr></thead>
        <tbody>{plan.allocations.slice(0, 5).map(({ comparison: { need }, candidate }) => <tr key={need.id}>
          <td><strong>{need.name}</strong>{need.sku && <small>{need.sku}</small>}</td><td>{qty(need.quantity)} {need.unit}</td>
          <td>{workspace.suppliers.find(supplier => supplier.id === candidate?.offer.supplierId)?.name ?? 'Требует проверки'}</td>
          <td className="numeric">{candidate ? money(candidate.amounts.gross) : '—'}</td>
        </tr>)}</tbody>
      </table></div> : <Empty title="Нет позиций">Добавьте товары и услуги вручную или импортируйте потребность.</Empty>}
    </section>
  </>;
}
