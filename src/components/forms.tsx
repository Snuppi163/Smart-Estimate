import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { FileSpreadsheet, UploadCloud } from 'lucide-react';
import { limits, needSchema, offerSchema, supplierSchema } from '../domain/model';
import type { Need, Offer, Supplier, Workspace } from '../domain/model';
import { fromDecimal } from '../domain/money';
import { parseTable, readTable } from '../io/import';
import type { ImportMode } from '../io/import';
import { downloadCsv } from '../io/download';

type Submit = (data: FormData) => void;
const field = (data: FormData, name: string) => String(data.get(name) ?? '').trim();
function numeric(data: FormData, key: string, max: number, precision = 2) {
  return fromDecimal(field(data, key), precision, max);
}
const display = (value: number | null | undefined, factor = 100) => value == null ? '' : String(value / factor);

function Editor({ submit, children }: { submit: Submit; children: ReactNode }) {
  const [error, setError] = useState('');
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try { submit(new FormData(event.currentTarget)); }
    catch (error) { setError(error instanceof Error ? error.message : 'Проверьте поля формы.'); }
  }
  return <form className="editor" onSubmit={onSubmit}>
    {children}{error && <p className="notice danger" role="alert">{error}</p>}
    <div className="dialog-actions"><button className="button primary" type="submit">Сохранить</button></div>
  </form>;
}

export function SupplierForm({ value, save }: { value?: Supplier; save: (value: Supplier) => void }) {
  return <Editor submit={data => {
    const parsed = supplierSchema.safeParse({
      id: value?.id ?? crypto.randomUUID(), name: field(data, 'name'),
      shipping: numeric(data, 'shipping', limits.price), minimum: numeric(data, 'minimum', limits.price),
      freeShipping: field(data, 'freeShipping') ? numeric(data, 'freeShipping', limits.price) ?? -1 : null,
    });
    if (!parsed.success) throw new Error('Укажите название и корректные суммы в рублях с точностью до копейки.');
    save(parsed.data);
  }}>
    <label>Название поставщика<input name="name" defaultValue={value?.name} maxLength={120} required placeholder="Например, Север Комплект" /></label>
    <div className="form-grid">
      <label>Доставка, ₽<input inputMode="decimal" name="shipping" defaultValue={display(value?.shipping) || '0'} required /></label>
      <label>Минимальный заказ, ₽<input inputMode="decimal" name="minimum" defaultValue={display(value?.minimum) || '0'} required /></label>
    </div>
    <label>Бесплатная доставка от, ₽<input inputMode="decimal" name="freeShipping" defaultValue={display(value?.freeShipping)} placeholder="Не задано" /></label>
    <p className="hint">Пороги сравниваются со стоимостью товаров и услуг с НДС. Введите доставку как сумму к оплате.</p>
  </Editor>;
}

export function NeedForm({ value, save }: { value?: Need; save: (value: Need) => void }) {
  return <Editor submit={data => {
    const parsed = needSchema.safeParse({
      id: value?.id ?? crypto.randomUUID(), sku: field(data, 'sku'), name: field(data, 'name'), unit: field(data, 'unit'),
      quantity: numeric(data, 'quantity', limits.quantity, 3),
    });
    if (!parsed.success) throw new Error('Укажите название, единицу и положительное количество до 10 000 с точностью до тысячной.');
    save(parsed.data);
  }}>
    <label>Наименование<input name="name" defaultValue={value?.name} maxLength={120} required placeholder="Товар или услуга" /></label>
    <label>Артикул<input name="sku" defaultValue={value?.sku} maxLength={64} placeholder="Необязательно" /></label>
    <div className="form-grid">
      <label>Единица<input name="unit" defaultValue={value?.unit ?? 'шт'} maxLength={16} required /></label>
      <label>Количество<input name="quantity" inputMode="decimal" defaultValue={display(value?.quantity, 1000) || '1'} required /></label>
    </div>
  </Editor>;
}

export function OfferForm({ value, supplierId, suppliers, save }: { value?: Offer; supplierId?: string; suppliers: Supplier[]; save: (value: Offer) => void }) {
  return <Editor submit={data => {
    const parsed = offerSchema.safeParse({
      id: value?.id ?? crypto.randomUUID(), supplierId: field(data, 'supplier'), name: field(data, 'name'), sku: field(data, 'sku'), unit: field(data, 'unit'),
      price: numeric(data, 'price', limits.price), discount: numeric(data, 'discount', 10000), vat: numeric(data, 'vat', 10000),
      available: field(data, 'available') ? numeric(data, 'available', limits.quantity, 3) ?? -1 : null, vatIncluded: data.has('vatIncluded'),
    });
    if (!parsed.success) throw new Error('Проверьте цену, единицу измерения, скидку, НДС и остаток.');
    save(parsed.data);
  }}>
    <label>Поставщик<select name="supplier" defaultValue={value?.supplierId ?? supplierId}>{suppliers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>Наименование<input name="name" defaultValue={value?.name} maxLength={120} required placeholder="Товар или услуга" /></label>
    <div className="form-grid">
      <label>Артикул<input name="sku" defaultValue={value?.sku} maxLength={64} /></label>
      <label>Единица<input name="unit" defaultValue={value?.unit ?? 'шт'} maxLength={16} required /></label>
      <label>Цена прайса, ₽<input name="price" inputMode="decimal" defaultValue={display(value?.price)} required /></label>
      <label>Доступное количество<input name="available" inputMode="decimal" defaultValue={display(value?.available, 1000)} placeholder="Не указано" /></label>
      <label>Скидка, %<input name="discount" inputMode="decimal" defaultValue={display(value?.discount) || '0'} required /></label>
      <label>НДС, %<input name="vat" inputMode="decimal" defaultValue={display(value?.vat) || '0'} required /></label>
    </div>
    <label className="check"><input type="checkbox" name="vatIncluded" defaultChecked={value?.vatIncluded ?? true} /> Цена уже включает НДС</label>
  </Editor>;
}

export function EstimateForm({ workspace, isNew, save }: { workspace: Workspace; isNew: boolean; save: (values: { title: string; budget: number | null; singleSupplier: boolean; keep: boolean }) => void }) {
  return <Editor submit={data => {
    const title = field(data, 'title');
    if (!title) throw new Error('Введите название сметы.');
    const budget = field(data, 'budget') ? numeric(data, 'budget', 100_000_000_000_000) : null;
    if (field(data, 'budget') && budget === null) throw new Error('Укажите корректный бюджет.');
    save({ title, budget, singleSupplier: data.has('single'), keep: data.has('keep') });
  }}>
    <label>Название сметы<input name="title" required maxLength={120} defaultValue={isNew ? '' : workspace.title} placeholder="Например, оборудование для офиса" /></label>
    <label>Бюджет, ₽<input name="budget" inputMode="decimal" placeholder="Не задан" defaultValue={isNew ? '' : display(workspace.budget)} /></label>
    <label className="check"><input type="checkbox" name="single" defaultChecked={!isNew && workspace.singleSupplier} /> Подбирать у одного поставщика</label>
    {isNew && <><label className="check"><input type="checkbox" name="keep" defaultChecked={!workspace.demo} /> Использовать текущие прайс-листы</label>
      <p className="hint">Новая смета заменит текущий черновик. Сохранённые расчёты останутся в истории.</p></>}
  </Editor>;
}

export const offerHeaders = ['Артикул','Наименование','Единица','Цена','Скидка','НДС','НДС включён','Остаток'];
export const needHeaders = ['Артикул','Наименование','Единица','Количество'];

type ImportResult = ReturnType<typeof parseTable>;
export function ImportForm({ mode: initial, workspace, keep }: { mode: ImportMode; workspace: Workspace; keep: (result: ImportResult, newSupplier: Supplier | null, label: string) => void }) {
  const [mode, setMode] = useState(initial);
  const [supplier, setSupplier] = useState(workspace.suppliers[0]?.id ?? 'new');
  const [name, setName] = useState('');
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<{ result: ImportResult; supplier: Supplier | null; label: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function reset() { setPreview(undefined); setError(''); }
  async function read(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    reset();
    try {
      const fresh = mode === 'price' && supplier === 'new' ?
        supplierSchema.parse({ id: crypto.randomUUID(), name, shipping: 0, freeShipping: null, minimum: 0 }) : null;
      if (fresh && workspace.suppliers.length >= limits.suppliers) throw new Error('Достигнут лимит поставщиков.');
      const target = fresh?.id ?? supplier;
      const result = parseTable(await readTable(file), mode, target, mode === 'price' ?
        workspace.offers.filter(offer => offer.supplierId === target) : workspace.needs);
      if (workspace.offers.length + result.offers.length > limits.offers || workspace.needs.length + result.needs.length > limits.needs) {
        throw new Error('Импорт превысит лимит рабочей области. Сократите файл или начните новую смету.');
      }
      setPreview({ result, supplier: fresh, label: file.name.slice(0, 200) });
    } catch (error) {
      setError(error instanceof Error && !error.message.startsWith('[') ? error.message : 'Проверьте название поставщика и структуру файла.');
    } finally { setBusy(false); }
  }

  const accepted = preview ? preview.result.needs.length + preview.result.offers.length : 0;
  return <form className="editor" onSubmit={read}>
    <label>Тип данных<select aria-label="Тип данных" value={mode} disabled={busy} onChange={event => { setMode(event.target.value as ImportMode); reset(); }}>
      <option value="price">Прайс-лист поставщика</option><option value="needs">Потребность для сметы</option>
    </select></label>
    {mode === 'price' && <><label>Поставщик<select aria-label="Поставщик" value={supplier} disabled={busy} onChange={event => { setSupplier(event.target.value); reset(); }}>
      {workspace.suppliers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="new">Новый поставщик</option>
    </select></label>
      {supplier === 'new' && <label>Название поставщика<input value={name} onChange={event => { setName(event.target.value); reset(); }} required maxLength={120} disabled={busy} /></label>}</>}
    <label className="file-drop"><UploadCloud size={25} /><strong>Выберите файл</strong><span>CSV или XLSX, до 2 МиБ</span>
      <input type="file" aria-label="Файл CSV или XLSX" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required disabled={busy}
        onChange={event => { setFile(event.target.files?.[0]); reset(); }} />
    </label>
    <button className="text-button" type="button" onClick={() => downloadCsv(mode === 'price' ?
      [offerHeaders, ['S-100','Пример товара','шт','1250,00',5,22,'да',50]] :
      [needHeaders, ['S-100','Пример товара','шт',3]], 'smart-estimate-template.csv')}><FileSpreadsheet size={16} /> Скачать шаблон CSV</button>
    {error && <p className="notice danger" role="alert">{error}</p>}
    {preview && <div className="import-preview" aria-live="polite">
      <strong>Готово к добавлению: {accepted}</strong><span>Замечаний: {preview.result.issues.length}</span>
      {preview.result.issues.length > 0 && <ul>{preview.result.issues.slice(0, 8).map((issue, index) => <li key={index}>Строка {issue.row}. {issue.message}</li>)}</ul>}
      {preview.result.issues.length > 8 && <button type="button" className="text-button" onClick={() => downloadCsv([
        ['Строка','Замечание'], ...preview.result.issues.map(issue => [issue.row, issue.message]),
      ], 'smart-estimate-import-report.csv')}>Скачать полный отчёт</button>}
    </div>}
    <div className="dialog-actions">
      {!preview ? <button className="button primary" type="submit" disabled={busy || !file}>{busy ? 'Проверяем файл…' : 'Проверить файл'}</button> :
        <button className="button primary" type="button" disabled={!accepted} onClick={() => keep(preview.result, preview.supplier, preview.label)}>Добавить строки</button>}
    </div>
  </form>;
}
