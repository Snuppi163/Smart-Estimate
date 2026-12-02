import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { csvTable, parseTable, readTable } from '../src/io/import';
import { excelEstimate, pdfEstimate } from '../src/io/export';
import { demoWorkspace } from '../src/domain/demo';
import { optimize } from '../src/domain/estimate';
import { comparisons } from '../src/domain/matching';
import { addSnapshot, loadState, persist } from '../src/domain/storage';
import { parseModelOrder } from '../src/domain/assistant';

describe('Файлы', () => {
  it('проверяет CSV с пропущенными ценами и дубликатами', () => {
    const table = csvTable('\uFEFFАртикул;Наименование;Единица;Цена;НДС;НДС включён\r\nX-1;"Экран; настольный";шт;1 250,50;22;нет\r\nX1;Экран;шт;1150;22;да\r\nX-2;Услуга;усл;;0;да');
    const imported = parseTable(table, 'price', 'supplier');
    expect(imported.offers).toHaveLength(2);
    expect(imported.offers[0]).toMatchObject({ name: 'Экран; настольный', price: 125050, vat: 2200, vatIncluded: false });
    expect(imported.issues).toEqual([expect.objectContaining({ row: 3, code: 'duplicate' }), expect.objectContaining({ row: 4, code: 'missing' })]);
    expect(() => parseTable(csvTable('Данные;Модель\n1;2'), 'price', 'supplier')).toThrow('Не найдены столбцы');
  });
  it('импортирует XLSX с первого листа и пропускает формулы', async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Потребность');
    sheet.addRows([['Артикул','Наименование','Единица','Количество'], ['M-1','Монитор','шт',2]]);
    sheet.addRow(['M-2','Другая позиция','шт',{ formula: '3*5', result: 15 }]);
    book.addWorksheet('Игнорируемый лист').addRow(['содержимое второго листа']);
    const contents = Uint8Array.from(new Uint8Array(await book.xlsx.writeBuffer()));
    const result = parseTable(await readTable(new File([contents], 'потребность.xlsx')), 'needs', 'none');
    expect(result.needs.map(item => item.quantity)).toEqual([2000]);
    expect(result.issues).toMatchObject([{ row: 3, code: 'missing' }]);
    await expect(readTable(new File(['не Excel'], 'не-книга.xlsx'))).rejects.toThrow('контейнер XLSX');
  });
  it('выгружает числовые итоги в Excel и однозначно помечает черновик в PDF', async () => {
    const data = demoWorkspace();
    const plan = optimize(data, comparisons(data));
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await excelEstimate(data, plan));
    expect(workbook.getWorksheet('Позиции')?.rowCount).toBe(data.needs.length + 1);
    expect(workbook.getWorksheet('Итоги')?.getCell('B9').value).toBe(plan.total / 100);
    expect(workbook.getWorksheet('Итоги')?.getCell('B2').value).toMatch('Черновик');
    const font = Uint8Array.from(await readFile('public/fonts/estimate.ttf')).buffer;
    const pdf = await PDFDocument.load(await pdfEstimate(data, plan, font));
    expect(pdf.getTitle()).toContain(data.title);
    expect(pdf.getPageCount()).toBe(1);
  });
});

it('сохраняет изолированные снимки и восстанавливает рабочую область', () => {
  const data = demoWorkspace();
  const snapshot = addSnapshot([], data, new Date('2026-12-02T14:00:00.000Z'), 'test');
  data.title = 'Новое имя';
  let item: string | null = null;
  persist({ setItem: (_, value) => { item = value; } }, data, snapshot);
  const restored = loadState({ getItem: () => item });
  expect(restored.workspace.title).toBe('Новое имя');
  expect(restored.history[0].workspace.title).not.toBe(restored.workspace.title);
});

it('модель может возвращать только допустимые номера без произвольных фактов', () => {
  expect(parseModelOrder({ response: '2, 1, 2' }, 2, 'review')).toEqual([1,0]);
  expect(parseModelOrder({ response: '0' }, 2, 'match')).toEqual([]);
  expect(parseModelOrder({ response: '1, 2' }, 2, 'match')).toBeNull();
  expect(parseModelOrder({ response: '3' }, 2, 'match')).toBeNull();
  expect(parseModelOrder({ response: 'Первая цена 1000 ₽' }, 2, 'review')).toBeNull();
});
