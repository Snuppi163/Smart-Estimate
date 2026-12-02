import { useState } from 'react';
import { Check, Download, FileSpreadsheet, FileText, History as HistoryIcon, Pencil, Plus, Save, Settings2, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import { explanations, reviewSummary } from '../domain/assistant';
import type { Finding, FindingCode, Plan } from '../domain/estimate';
import type { Candidate, Comparison } from '../domain/matching';
import { normalizeUnit } from '../domain/matching';
import type { Need, Snapshot, Workspace } from '../domain/model';
import { money, percent, qty } from '../domain/money';
import { aiEnabled, requestAi } from '../io/ai';
import { Empty, Pill } from './ui';

export function Matches({ workspace, plan, choose, initial }: { workspace: Workspace; plan: Plan; choose: (need: string, offer: string | null) => void; initial?: string }) {
  const [active, setActive] = useState<string | null>(initial ?? plan.allocations.find(row => !row.candidate)?.comparison.need.id ?? plan.allocations[0]?.comparison.need.id ?? null);
  const [onlyReview, setOnlyReview] = useState(false);
  const rows = plan.allocations.filter(item => !onlyReview || !item.candidate || item.comparison.duplicate || item.comparison.candidates.some(option => option.kind === 'review'));
  if (!plan.allocations.length) return <div className="panel"><Empty title="Потребность пуста">Добавьте позиции на вкладке «Смета» или импортируйте файл.</Empty></div>;
  return <section className="panel matches-panel">
    <div className="panel-head"><div><h2>Соответствия и предложения</h2><p>Подтверждение фиксирует предложение для этой позиции.</p></div>
      <label className="check"><input type="checkbox" checked={onlyReview} onChange={event => setOnlyReview(event.target.checked)} /> Только проверки</label></div>
    {rows.length === 0 ? <Empty title="Нет спорных совпадений" /> : <div className="matches-list">{rows.map(({ comparison, candidate }) => {
      const { need, candidates } = comparison;
      return <article className="match-row" key={need.id}>
        <button className="match-toggle" type="button" aria-expanded={active === need.id} onClick={() => setActive(active === need.id ? null : need.id)}>
          <span><strong>{need.name}</strong><small>{need.sku || 'Без артикула'} · {qty(need.quantity)} {need.unit}</small></span>
          <span className="match-meta"><small>{candidates.length} предлож.</small><Pill tone={candidate ? 'green' : 'amber'}>{candidate ? 'Рассчитано' : 'Проверить'}</Pill></span>
        </button>
        {active === need.id && <Candidates comparison={comparison} current={candidate} workspace={workspace} choose={id => choose(need.id, id)} />}
      </article>;
    })}</div>}
  </section>;
}

function Candidates({ comparison, current, workspace, choose }: { comparison: Comparison; current: Candidate | null; workspace: Workspace; choose: (id: string | null) => void }) {
  const { need, candidates } = comparison;
  const [manual, setManual] = useState('');
  const [hint, setHint] = useState<{ text: string; id?: string }>();
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const selected = workspace.selections[need.id];
  const additional = workspace.offers.filter(offer => !candidates.some(item => item.offer.id === offer.id) && normalizeUnit(offer.unit) === normalizeUnit(need.unit));
  const options = candidates.filter(candidate => candidate.kind === 'review' && candidate.stock).slice(0, 8);
  async function suggest() {
    if (!aiEnabled || !window.confirm('Передать названия этой позиции и до восьми вариантов в Workers AI? Цены и файлы не передаются.')) return;
    setBusy(true);
    setHint(undefined);
    try {
      const order = await requestAi({ mode: 'match', target: need.name, options: options.map(item => item.offer.name) });
      const proposed = options[order[0]];
      setHint(proposed ? { text: 'Workers AI выделил вариант. Сверьте данные и подтвердите вручную.', id: proposed.offer.id } : { text: 'Workers AI не нашёл уверенного совпадения.' });
    } catch {
      setHint({ text: 'Workers AI недоступен. Варианты расположены по локальному сходству названий.' });
    } finally { setBusy(false); }
  }
  return <div className="candidate-panel">
    <div className="candidate-tools actions">
      {options.length > 0 && aiEnabled && <button type="button" className="button secondary small" onClick={() => void suggest()} disabled={busy}><Sparkles size={15} /> {busy ? 'Проверяем…' : 'Подсказка Workers AI'}</button>}
      {selected && <button type="button" className="button secondary small" onClick={() => choose(null)}>Вернуть автоматический подбор</button>}
    </div>
    {hint && <p className="notice" role="status">{hint.text}</p>}
    {candidates.length ? <div className="candidate-list">{candidates.slice(0, all ? undefined : 12).map(item => {
      const vendor = workspace.suppliers.find(value => value.id === item.offer.supplierId)?.name;
      return <div className={'candidate ' + (hint?.id === item.offer.id ? 'suggested' : '')} key={item.offer.id}>
        <div><strong>{item.offer.name}</strong><small>{vendor} · {item.offer.sku || 'Без артикула'}</small><Pill tone={item.kind === 'review' ? 'amber' : 'blue'}>{item.reason}</Pill>{!item.stock && <Pill tone="amber">Недостаточно на складе</Pill>}</div>
        <div className="candidate-price"><strong>{money(item.amounts.gross)}</strong><small>С НДС за {qty(need.quantity)} {need.unit}</small></div>
        <button className={'button small ' + (item.kind === 'review' && !selected ? 'primary' : 'secondary')} type="button" disabled={!item.stock || selected === item.offer.id || (busy && hint?.id === item.offer.id)}
          onClick={() => choose(item.offer.id)}>{selected === item.offer.id ? 'Зафиксировано' : item.kind === 'review' ? 'Подтвердить' : current?.offer.id === item.offer.id ? 'Зафиксировать' : 'Выбрать'}</button>
      </div>;
    })}</div> : <p className="hint">Совпадений по артикулу и названию нет. Проверьте единицу измерения или выберите строку прайса вручную.</p>}
    {candidates.length > 12 && !all && <button className="text-button" type="button" onClick={() => setAll(true)}>Показать все предложения ({candidates.length})</button>}
    {additional.length > 0 && <details className="other-offers">
      <summary>Выбрать из остальных строк прайсов</summary>
      <label>Предложение<select value={manual} onChange={event => setManual(event.target.value)}><option value="">Выберите строку</option>
        {additional.map(offer => <option key={offer.id} value={offer.id} disabled={offer.available !== null && offer.available < need.quantity}>{offer.name} · {workspace.suppliers.find(item => item.id === offer.supplierId)?.name} · {money(offer.price)}</option>)}</select></label>
      <button type="button" className="button secondary small" disabled={!additional.some(item => item.id === manual && (item.available === null || item.available >= need.quantity))} onClick={() => { choose(manual); setManual(''); }}><Check size={15} /> Подтвердить вручную</button>
    </details>}
  </div>;
}

type EstimateProps = { workspace: Workspace; plan: Plan; edit: (need?: Need) => void; remove: (id: string) => void; settings: () => void;
  match: (id: string) => void; download: (type: 'excel' | 'pdf') => void; busy: boolean; save: () => void };

export function Estimate({ workspace, plan, edit, remove, settings, match, download, busy, save }: EstimateProps) {
  return <>
    <div className="estimate-actions-bar">
      <div className="actions"><button type="button" className="button primary" onClick={() => edit()}><Plus size={17} /> Добавить позицию</button>
        <button type="button" className="button secondary" onClick={settings}><Settings2 size={17} /> Условия сметы</button></div>
      <div className="actions"><button type="button" className="button secondary" disabled={!workspace.needs.length} onClick={save}><Save size={17} /> В историю</button>
        <button type="button" className="button secondary" disabled={!workspace.needs.length || busy} onClick={() => download('excel')}><FileSpreadsheet size={17} /> Excel</button>
        <button type="button" className="button secondary" disabled={!workspace.needs.length || busy} onClick={() => download('pdf')}><FileText size={17} /> PDF</button></div>
    </div>
    {!!workspace.needs.length && plan.covered < workspace.needs.length && <p className="notice"><TriangleAlert size={17} /> Черновик · у {workspace.needs.length - plan.covered} позиций пока нет подтверждённой цены или выполнимого предложения.</p>}
    <div className="estimate-grid">
      <section className="panel table-panel">
        <div className="panel-head"><div><h2>{workspace.title}</h2><p>Нажмите на предложение, чтобы сменить поставщика.</p></div></div>
        {plan.allocations.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Редактируемая смета"><table>
          <thead><tr><th>Позиция</th><th>Количество</th><th>Предложение</th><th className="numeric">С НДС</th><th>Действия</th></tr></thead>
          <tbody>{plan.allocations.map(({ comparison: { need }, candidate }) => <tr key={need.id}>
            <td><strong>{need.name}</strong><small>{need.sku || 'Без артикула'}</small></td>
            <td>{qty(need.quantity)} {need.unit}</td>
            <td><button type="button" className="table-link" onClick={() => match(need.id)}>{workspace.suppliers.find(item => item.id === candidate?.offer.supplierId)?.name ?? 'Выбрать предложение'}</button>
              {candidate && <small>НДС {percent(candidate.offer.vat)} · скидка {percent(candidate.offer.discount)}</small>}</td>
            <td className="numeric">{candidate ? money(candidate.amounts.gross) : '—'}</td>
            <td><div className="row-actions"><button type="button" className="icon-button" onClick={() => edit(need)} aria-label={'Изменить ' + need.name} title="Изменить позицию"><Pencil size={16} /></button>
              <button type="button" className="icon-button" onClick={() => remove(need.id)} aria-label={'Удалить ' + need.name} title="Удалить позицию"><Trash2 size={16} /></button></div></td>
          </tr>)}</tbody>
        </table></div> : <Empty title="Добавьте товары и услуги">Прайсы можно подключить до или после формирования потребности.</Empty>}
      </section>
      <section className="panel summary-panel">
        <div className="panel-head"><div><h2>Итоги сметы</h2><p>{plan.covered} из {workspace.needs.length} позиций</p></div></div>
        <dl>{[['Без НДС', plan.net], ['НДС на позиции', plan.vat], ['Доставка', plan.shipping], ['Скидка в базе прайса', plan.discount]].map(([label, amount]) =>
          <div key={label}><dt>{label}</dt><dd>{money(Number(amount))}</dd></div>)}</dl>
        <div className="summary-total"><span>К оплате</span><strong>{money(plan.total)}</strong></div>
        {workspace.budget !== null && <p className={plan.total > workspace.budget ? 'budget broken' : 'budget'}>Бюджет {money(workspace.budget)}</p>}
        {plan.orders.length > 0 && <div className="order-breakdown"><h3>Заказы поставщикам</h3>{plan.orders.map(order =>
          <div key={order.supplier.id}><span>{order.supplier.name}<small>Доставка {money(order.shipping)}</small></span><strong>{money(order.gross + order.shipping)}</strong></div>)}</div>}
        {!plan.exact && <p className="hint">Приближённый подбор для большого числа вариантов.</p>}
      </section>
    </div>
  </>;
}

export function Assistant({ findings, goToMatch }: { findings: Finding[]; goToMatch: (id: string) => void }) {
  const series = reviewSummary(findings);
  const signature = series.map(row => row.code + ':' + row.count).join('|');
  const [answer, setAnswer] = useState<{ signature: string; order: number[] }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<FindingCode | ''>('');
  const highlights = answer?.signature === signature ? answer.order : null;
  const order = [...new Set([...(highlights ?? []), ...series.map((_, index) => index)])];

  async function analyze() {
    setBusy(true);
    setError('');
    try {
      const result = await requestAi({ mode: 'review', items: series });
      setAnswer({ signature, order: result });
    } catch (error) {
      setAnswer(undefined);
      setError((error instanceof Error ? error.message : 'Проверка недоступна.') + ' Показываем локальные рекомендации.');
    } finally { setBusy(false); }
  }

  return <>
    <div className="panel assistant-intro"><span className="tile-icon blue"><Sparkles size={22} /></span>
      <div><h2>Помощник по проверке</h2><p>{aiEnabled ? 'Workers AI помогает расставить приоритеты, используя только типы и число замечаний.' : 'Локальные правила объясняют найденные расхождения. Workers AI не подключён.'}</p></div>
      <Pill tone={highlights ? 'blue' : 'neutral'}>{highlights ? 'Приоритеты Workers AI' : 'Локальная проверка'}</Pill>
      {aiEnabled && <button className="button primary" type="button" disabled={!series.length || busy} onClick={() => void analyze()}><Sparkles size={17} /> {busy ? 'Анализируем…' : 'Запросить анализ'}</button>}
    </div>
    {error && <p className="notice" role="status">{error}</p>}
    {series.length === 0 ? <div className="panel"><Empty title="Замечаний нет">Добавьте позиции и предложения, чтобы проверить расчёт.</Empty></div> : <>
      <div className="explanation-grid">{order.map(index => {
        const { code, count } = series[index];
        const info = explanations[code];
        return <button type="button" className="panel explanation" key={code} aria-pressed={filter === code}
          onClick={() => setFilter(filter === code ? '' : code)}><span><strong>{info.label}</strong><Pill tone="blue">{count}</Pill></span><p>{info.action}</p></button>;
      })}</div>
      <section className="panel table-panel"><div className="panel-head"><div><h2>Журнал проверки</h2><p>{filter ? explanations[filter].label : 'Все категории'}</p></div>
        {filter && <button type="button" className="button secondary small" onClick={() => setFilter('')}>Сбросить фильтр</button>}</div>
        <ul className="findings all-findings">{findings.filter(item => !filter || filter === item.code).map((item, index) =>
          <li key={index}><span className={'issue-icon ' + item.severity}><TriangleAlert size={16} /></span><div><strong>{item.title}</strong><p>{item.detail}</p></div>
            {item.needId && <button type="button" className="text-button" onClick={() => goToMatch(item.needId!)}>Открыть позицию</button>}</li>)}</ul>
      </section>
    </>}
  </>;
}

const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });

export function History({ entries, open, remove }: { entries: Snapshot[]; open: (id: string) => void; remove: (id: string) => void }) {
  return <section className="panel table-panel">
    <div className="panel-head"><div><h2>Сохранённые расчёты</h2><p>Снимки сметы и прайсов хранятся в этом браузере.</p></div><span className="tile-icon"><HistoryIcon size={20} /></span></div>
    {entries.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="История смет"><table><thead><tr><th>Смета</th><th>Дата</th><th>Позиций</th><th>Действия</th></tr></thead>
      <tbody>{entries.map(entry => <tr key={entry.id}><td><strong>{entry.workspace.title}</strong>{entry.workspace.demo && <small>Демонстрация</small>}</td>
        <td>{date.format(new Date(entry.date))}</td><td>{entry.workspace.needs.length}</td><td><div className="row-actions">
          <button type="button" className="button secondary small" onClick={() => open(entry.id)}>Открыть</button>
          <button type="button" className="icon-button" onClick={() => remove(entry.id)} aria-label={'Удалить снимок ' + entry.workspace.title}><Trash2 size={16} /></button>
        </div></td></tr>)}</tbody></table></div> : <Empty title="История пуста">Откройте смету и выберите «В историю», чтобы сохранить снимок.</Empty>}
    <p className="history-note"><Download size={15} /> Для хранения вне браузера экспортируйте смету в Excel или PDF.</p>
  </section>;
}
