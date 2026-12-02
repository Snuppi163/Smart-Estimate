import { Inflate } from 'fflate';
import Papa from 'papaparse';
import { limits, needSchema, offerSchema } from '../domain/model';
import type { ImportIssue, Need, Offer } from '../domain/model';
import { normalizeName, normalizeSku, normalizeUnit } from '../domain/matching';
import { fromDecimal } from '../domain/money';

export type Table = (string | number)[][];
export type ImportMode = 'price' | 'needs';
export const fileLimit = 2 * 1024 * 1024;
const maximumRows = 1800;
const maximumColumns = 32;
const aliases = [
  ['sku', 'артикул', 'sku', 'код', 'код товара'],
  ['name', 'наименование', 'название', 'товар', 'позиция', 'name'],
  ['unit', 'ед', 'ед изм', 'единица', 'единица измерения', 'unit'],
  ['price', 'цена', 'цена руб', 'стоимость', 'price'],
  ['discount', 'скидка', 'скидка %', 'discount'],
  ['vat', 'ндс', 'ндс %', 'ставка ндс', 'vat'],
  ['vatIncluded', 'ндс включен', 'цена с ндс', 'vat included'],
  ['available', 'остаток', 'в наличии', 'доступно', 'stock'],
  ['quantity', 'количество', 'кол во', 'qty', 'quantity'],
] as const;
type Column = typeof aliases[number][0];

function decodeCsv(bytes: ArrayBuffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1251').decode(bytes); }
}

export function csvTable(input: string): Table {
  if (input.includes('\0')) throw new Error('CSV содержит двоичные данные.');
  const result = Papa.parse<string[]>(input, { skipEmptyLines: false, delimitersToGuess: [';', ',', '\t'], dynamicTyping: false });
  if (result.errors.length) throw new Error('Не удалось прочитать CSV. Проверьте разделители и кавычки.');
  const rows = result.data;
  while (rows.at(-1)?.every(value => !value.trim())) rows.pop();
  return rows;
}

export function checkWorkbookArchive(buffer: ArrayBuffer) {
  const data = new DataView(buffer);
  const length = data.byteLength;
  let end = length - 22;
  for (; end >= Math.max(0, length - 65557); end--) {
    if (data.getUint32(end, true) === 0x06054b50 && end + 22 + data.getUint16(end + 20, true) === length) break;
  }
  if (end < Math.max(0, length - 65557)) throw new Error('Некорректный контейнер XLSX.');
  const entries = data.getUint16(end + 10, true);
  let offset = data.getUint32(end + 16, true);
  const size = data.getUint32(end + 12, true);
  if (entries > 100 || offset + size !== end || data.getUint16(end + 4, true) || data.getUint16(end + 6, true)) {
    throw new Error('XLSX должен быть обычной книгой без разбитых на части файлов.');
  }
  let expanded = 0;
  let workbook = false;
  const centralStart = offset;
  const names = new Set<string>();
  const ranges: { start: number; end: number }[] = [];
  const decoder = new TextDecoder();
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > end || data.getUint32(offset, true) !== 0x02014b50 || (data.getUint16(offset + 8, true) & 1)) {
      throw new Error('Повреждённая или защищённая паролем книга XLSX.');
    }
    const method = data.getUint16(offset + 10, true);
    const compressed = data.getUint32(offset + 20, true);
    const expected = data.getUint32(offset + 24, true);
    const nameLength = data.getUint16(offset + 28, true);
    const name = decoder.decode(buffer.slice(offset + 46, offset + 46 + nameLength));
    const local = data.getUint32(offset + 42, true);
    offset += 46 + nameLength + data.getUint16(offset + 30, true) + data.getUint16(offset + 32, true);
    expanded += expected;
    if (expanded > 12 * 1024 * 1024 || offset > end) throw new Error('Распакованная книга превышает допустимый объём.');
    if (names.has(name) || local + 30 > centralStart || data.getUint32(local, true) !== 0x04034b50 ||
        (data.getUint16(local + 6, true) & 1) || data.getUint16(local + 8, true) !== method || (method !== 0 && method !== 8)) {
      throw new Error('Некорректная структура файлов внутри XLSX.');
    }
    const localNameLength = data.getUint16(local + 26, true);
    const start = local + 30 + localNameLength + data.getUint16(local + 28, true);
    const finish = start + compressed;
    if (finish > centralStart || decoder.decode(buffer.slice(local + 30, local + 30 + localNameLength)) !== name ||
        ranges.some(range => local < range.end && finish > range.start)) {
      throw new Error('Некорректные длины файлов внутри XLSX.');
    }

    if (method === 0 && compressed !== expected) throw new Error('Некорректный размер файла внутри XLSX.');
    if (method === 8) {
      let actual = 0;
      const inflater = new Inflate(chunk => {
        actual += chunk.length;
        if (actual > expected) throw new Error('Распакованная книга превышает заявленный объём.');
      });
      try {
        const source = new Uint8Array(buffer, start, compressed);
        for (let index = 0; index < source.length; index += 1024) {
          inflater.push(source.subarray(index, index + 1024), index + 1024 >= source.length);
        }
      } catch { throw new Error('Некорректные или слишком большие данные внутри XLSX.'); }
      if (actual !== expected) throw new Error('Некорректный размер распакованного файла внутри XLSX.');
    }
    ranges.push({ start: local, end: finish });
    names.add(name);
    if (name === 'xl/workbook.xml') workbook = true;
  }
  if (!workbook || offset !== end) throw new Error('В файле отсутствует книга Excel.');
}

export async function readTable(file: File): Promise<Table> {
  if (!file.size || file.size > fileLimit) throw new Error('Выберите непустой файл размером до 2 МиБ.');
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  if (extension !== 'csv' && extension !== 'xlsx') throw new Error('Поддерживаются только файлы CSV и XLSX.');
  const bytes = await file.arrayBuffer();
  if (extension === 'csv') return csvTable(decodeCsv(bytes));
  checkWorkbookArchive(bytes);
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(bytes); }
  catch { throw new Error('Не удалось прочитать книгу Excel. Проверьте файл и сохраните его заново.'); }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('В книге нет листов.');
  if (sheet.rowCount > maximumRows + 1 || sheet.columnCount > maximumColumns) throw new Error('На первом листе слишком много строк или столбцов.');
  const rows: Table = [];
  for (let row = 1; row <= sheet.rowCount; row++) {
    const cells = sheet.getRow(row);
    rows.push(Array.from({ length: sheet.columnCount }, (_, index) => {
      const cell = cells.getCell(index + 1);
      if (cell.formula) return '';
      return typeof cell.value === 'number' ? cell.value : cell.text;
    }));
  }
  return rows;
}

export function parseTable(table: Table, mode: ImportMode, supplierId: string, existing: (Need | Offer)[] = [], id = () => crypto.randomUUID()) {
  if (table.length < 2 || table.length > maximumRows + 1 || table.some(row => row.length > maximumColumns)) {
    throw new Error('Ожидается один заголовок и от 1 до 1 800 строк данных, до 32 столбцов.');
  }
  const headers = table[0].map(value => normalizeName(String(value)));
  const columns = new Map<Column, number>();
  for (const [key, ...names] of aliases) {
    const indices = headers.flatMap((header, index) => names.some(name => normalizeName(name) === header) ? [index] : []);
    if (indices.length > 1) throw new Error('Повторяющийся столбец «' + names[0] + '».');
    if (indices.length) columns.set(key, indices[0]);
  }
  const required: Column[] = mode === 'price' ? ['name', 'unit', 'price'] : ['name', 'unit', 'quantity'];
  const absent = required.filter(key => !columns.has(key));
  if (absent.length) {
    throw new Error('Не найдены столбцы: ' + absent.map(key => aliases.find(alias => alias[0] === key)?.[1]).join(', ') + '.');
  }
  const offers: Offer[] = [];
  const needs: Need[] = [];
  const issues: ImportIssue[] = [];
  const keyOf = (value: Need | Offer) => normalizeSku(value.sku) || normalizeName(value.name) + ':' + normalizeUnit(value.unit);
  const seen = new Set(existing.map(keyOf));
  for (const [index, row] of table.slice(1).entries()) {
    if (row.every(value => !String(value).trim())) continue;
    const get = (column: Column) => String(row[columns.get(column) ?? -1] ?? '').trim();
    const push = (code: ImportIssue['code'], message: string) => issues.push({ row: index + 2, code, message });
    const missing = required.filter(key => !get(key));
    if (missing.length) {
      push('missing', 'Пустые значения: ' + missing.map(key => aliases.find(alias => alias[0] === key)?.[1]).join(', ') + '.');
      continue;
    }
    const common = { id: id(), sku: get('sku'), name: get('name'), unit: get('unit') };
    let parsed;
    if (mode === 'price') {
      const taxMode = normalizeName(get('vatIncluded'));
      const validMode = ['', 'да', 'нет', 'true', 'false', '1', '0', 'yes', 'no'].includes(taxMode);
      const available = get('available') ? fromDecimal(get('available'), 3, limits.quantity) : null;
      if (!validMode || (get('available') && available === null)) {
        push('invalid', 'Проверьте остаток и признак НДС «да» или «нет».');
        continue;
      }
      parsed = offerSchema.safeParse({
        ...common, supplierId, price: fromDecimal(get('price'), 2, limits.price),
        discount: fromDecimal(get('discount').replace(/%$/, '').trim() || '0', 2, 10000),
        vat: fromDecimal(get('vat').replace(/%$/, '').trim() || '0', 2, 10000),
        vatIncluded: !['нет', 'false', '0', 'no'].includes(taxMode), available,
      });
      if (parsed.success) offers.push(parsed.data);
    } else {
      parsed = needSchema.safeParse({ ...common, quantity: fromDecimal(get('quantity'), 3, limits.quantity) });
      if (parsed.success) needs.push(parsed.data);
    }
    if (!parsed.success) {
      push('invalid', 'Проверьте название, единицу, точность и допустимый диапазон чисел.');
      continue;
    }
    const key = keyOf(parsed.data);
    if (seen.has(key)) push('duplicate', 'Повторяется артикул или название. Строка сохранена для проверки.');
    if (mode === 'price' && !get('vat')) push('missing', 'Ставка НДС не указана; использовано 0%.');
    if (mode === 'price' && !get('vatIncluded') && get('vat') && Number(get('vat').replace(/[% ]/g, '').replace(',', '.')) > 0) {
      push('missing', 'Не указано, включён ли НДС; ставка считается включённой в цену.');
    }
    seen.add(key);
  }
  return { offers, needs, issues };
}
