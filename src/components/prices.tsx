import { useState } from 'react';
import { Download, FileSpreadsheet, PackagePlus, Pencil, Plus, Search, Store, Trash2, Truck } from 'lucide-react';
import type { Offer, Supplier, Workspace } from '../domain/model';
import { money, percent, qty } from '../domain/money';
import { demoOffers, demoSuppliers } from '../domain/demo';
import { downloadCsv } from '../io/download';
import { offerHeaders } from './forms';
import { Empty, Pill } from './ui';

type Props = { workspace: Workspace; supplier: (value?: Supplier) => void; offer: (value?: Offer, supplierId?: string) => void;
  removeSupplier: (id: string) => void; removeOffer: (id: string) => void; importFile: () => void; loadDemo: () => void };
const pageSize = 25;

export function Prices({ workspace, supplier, offer, removeSupplier, removeOffer, importFile, loadDemo }: Props) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState(0);
  const normalized = query.trim().toLowerCase();
  const filter = workspace.suppliers.some(item => item.id === selected) ? selected : '';
  const matches = workspace.offers.filter(item => (!filter || item.supplierId === filter) && (item.name + ' ' + item.sku).toLowerCase().includes(normalized));
  const last = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const visible = Math.min(page, last);

  function sample(id: string) {
    const rows = demoOffers.filter(item => item.supplierId === id).map(item => [item.sku, item.name, item.unit,
      item.price / 100, item.discount / 100, item.vat / 100, item.vatIncluded ? 'да' : 'нет', item.available === null ? '' : item.available / 1000]);
    if (id === 'granite') rows.push(['CAM-B42', 'Веб-камера Full HD', 'шт', '', 0, 0, 'да', '']);
    downloadCsv([offerHeaders, ...rows], 'price-' + id + '.csv');
  }

  return <>
    <div className="section-bar"><div><h2>Поставщики и доставка</h2><p>Пороги заказа применяются после скидок и НДС.</p></div><button className="button secondary" type="button" onClick={() => supplier()}><Plus size={17} /> Поставщик</button></div>
    {workspace.suppliers.length ? <div className="supplier-grid">{workspace.suppliers.map(item => <article key={item.id} className="panel supplier-card">
      <div className="supplier-head"><span className="tile-icon"><Store size={19} /></span><strong>{item.name}</strong>
        <button type="button" className="icon-button" title="Изменить поставщика" aria-label={'Изменить ' + item.name} onClick={() => supplier(item)}><Pencil size={16} /></button></div>
      <div className="supplier-terms"><span><Truck size={15} /> {money(item.shipping)}</span><small>{item.freeShipping !== null ? 'Бесплатно от ' + money(item.freeShipping) : 'Фиксированная доставка'}</small></div>
      {item.minimum > 0 && <small>Минимальный заказ {money(item.minimum)}</small>}
      <div className="supplier-actions">
        <button type="button" className="text-button" onClick={() => { setSelected(item.id); setPage(0); }}>Показать прайс</button>
        <button type="button" className="icon-button" aria-label={'Удалить ' + item.name} title="Удалить поставщика" onClick={() => removeSupplier(item.id)}><Trash2 size={16} /></button>
      </div>
    </article>)}</div> : <div className="panel"><Empty title="Добавьте поставщика">Создайте поставщика или загрузите прайс-лист нового поставщика.</Empty></div>}

    <section className="panel table-panel">
      <div className="panel-head"><div><h2>Прайс-листы</h2><p>Цены, скидки, НДС и остатки по каждой записи</p></div>
        <div className="actions"><button className="button secondary small" type="button" onClick={importFile}><FileSpreadsheet size={16} /> Импорт</button>
          <button className="button primary small" type="button" disabled={!workspace.suppliers.length} onClick={() => offer(undefined, filter || undefined)}><PackagePlus size={16} /> Добавить цену</button></div>
      </div>
      <div className="filters"><label className="search"><Search size={17} /><input aria-label="Поиск по прайсам" value={query} placeholder="Название или артикул" onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
        <select aria-label="Фильтр поставщика" value={filter} onChange={event => { setSelected(event.target.value); setPage(0); }}>
          <option value="">Все поставщики</option>{workspace.suppliers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>
      {matches.length ? <><div className="table-scroll" tabIndex={0} role="region" aria-label="Таблица цен"><table>
        <thead><tr><th>Позиция</th><th>Поставщик</th><th className="numeric">Цена прайса</th><th>Скидка</th><th>НДС</th><th>Остаток</th><th>Действия</th></tr></thead>
        <tbody>{matches.slice(visible * pageSize, (visible + 1) * pageSize).map(item => <tr key={item.id}>
          <td><strong>{item.name}</strong><small>{[item.sku, item.unit].filter(Boolean).join(' · ')}</small></td>
          <td>{workspace.suppliers.find(value => value.id === item.supplierId)?.name}</td>
          <td className="numeric">{money(item.price)}</td><td>{percent(item.discount)}</td><td><span>{percent(item.vat)}</span>{item.vat > 0 && <small>{item.vatIncluded ? 'Включён' : 'Сверх цены'}</small>}</td>
          <td>{item.available === null ? '—' : qty(item.available)}</td>
          <td><div className="row-actions"><button className="icon-button" type="button" aria-label={'Изменить цену ' + item.name} title="Изменить цену" onClick={() => offer(item)}><Pencil size={16} /></button>
            <button className="icon-button" type="button" aria-label={'Удалить цену ' + item.name} title="Удалить цену" onClick={() => removeOffer(item.id)}><Trash2 size={16} /></button></div></td>
        </tr>)}</tbody></table></div>
        <div className="pagination"><span>Строки {visible * pageSize + 1}–{Math.min((visible + 1) * pageSize, matches.length)} из {matches.length}</span>
          {last > 0 && <div className="actions"><button type="button" className="button secondary small" onClick={() => setPage(visible - 1)} disabled={!visible}>Назад</button>
            <button type="button" className="button secondary small" onClick={() => setPage(visible + 1)} disabled={visible === last}>Далее</button></div>}
        </div></> : <Empty title="Прайс пуст или фильтр не дал результатов" />}
    </section>

    {workspace.imports.length > 0 && <section className="panel table-panel"><div className="panel-head"><div><h2>Отчёт импорта</h2><p>Последние загрузки рабочей области</p></div></div>
      <div className="import-log">{workspace.imports.map(record => <details key={record.id}><summary><strong>{record.label}</strong><Pill tone={record.issueCount ? 'amber' : 'green'}>{record.accepted} строк · {record.issueCount} замечаний</Pill></summary>
        {record.issues.length ? <ul>{record.issues.map((item, index) => <li key={index}>Строка {item.row}. {item.message}</li>)}</ul> : <p>Замечаний нет.</p>}
        {record.issueCount > record.issues.length && <p>В истории сохранены первые {record.issues.length} замечаний.</p>}
      </details>)}</div>
    </section>}

    <section className="panel sample-panel"><div className="panel-head"><div><h2>Демонстрационные прайс-листы</h2><p>Три вымышленных поставщика и намеренные расхождения.</p></div>
      <button type="button" className="button secondary small" onClick={loadDemo}>Загрузить демосценарий</button></div>
      <div className="sample-links">{demoSuppliers.map(sup => <button type="button" className="button secondary small" onClick={() => sample(sup.id)} key={sup.id}><Download size={15} /> {sup.name} · CSV</button>)}</div>
    </section>
  </>;
}
