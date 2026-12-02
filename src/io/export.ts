import type { Plan } from '../domain/estimate';
import type { Workspace } from '../domain/model';
import { money, percent, qty } from '../domain/money';

export async function excelEstimate(workspace: Workspace, plan: Plan) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const lines = workbook.addWorksheet('Позиции', { views: [{ state: 'frozen', ySplit: 1 }] });
  lines.columns = [
    { header: 'Артикул', width: 16 }, { header: 'Позиция', width: 38 }, { header: 'Ед.', width: 10 }, { header: 'Количество', width: 13 },
    { header: 'Поставщик', width: 23 }, { header: 'Цена прайса, ₽', width: 17 }, { header: 'Скидка, %', width: 13 },
    { header: 'НДС, %', width: 12 }, { header: 'НДС включён', width: 17 },
    { header: 'Сумма скидки, ₽', width: 19 }, { header: 'Без НДС, ₽', width: 17 }, { header: 'НДС, ₽', width: 16 }, { header: 'С НДС, ₽', width: 17 },
    { header: 'Статус', width: 20 },
  ];
  lines.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  lines.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF182A49' } };
  lines.autoFilter = 'A1:N1';
  for (const { comparison: { need }, candidate } of plan.allocations) {
    const supplier = workspace.suppliers.find(item => item.id === candidate?.offer.supplierId);
    const offer = candidate?.offer;
    const amount = candidate?.amounts;
    lines.addRow([need.sku, need.name, need.unit, need.quantity / 1000, supplier?.name, offer && offer.price / 100,
      offer && offer.discount / 10000, offer && offer.vat / 10000, offer && (offer.vatIncluded ? 'Да' : 'Нет'),
      amount && amount.discount / 100, amount && amount.net / 100, amount && amount.vat / 100,
      amount && amount.gross / 100, candidate ? 'Включено' : 'Без предложения']);
  }
  for (const index of [6, 10, 11, 12, 13]) lines.getColumn(index).numFmt = '#,##0.00';
  for (const index of [7, 8]) lines.getColumn(index).numFmt = '0.00%';
  lines.getColumn(4).numFmt = '0.###';

  const summary = workbook.addWorksheet('Итоги');
  summary.columns = [{ width: 36 }, { width: 39 }];
  summary.addRows([
    ['Смета', workspace.title], ['Статус', plan.covered === workspace.needs.length ? 'Все позиции рассчитаны' : 'Черновик · есть непокрытые позиции'],
    ['Подбор', plan.exact ? 'Полный перебор' : 'Приближённый'], ['Позиций включено', plan.covered],
    ['Товары и услуги без НДС, ₽', plan.net / 100], ['НДС на позиции, ₽', plan.vat / 100],
    ['Скидка в базе прайса, ₽', plan.discount / 100], ['Доставка, ₽', plan.shipping / 100], ['Итого с НДС и доставкой, ₽', plan.total / 100],
  ]);
  for (let index = 5; index <= 9; index++) summary.getCell(index, 2).numFmt = '#,##0.00';
  summary.getRow(9).font = { bold: true };
  summary.addRow([]);
  summary.addRow(['Поставщик', 'Доставка, ₽']).font = { bold: true };
  for (const order of plan.orders) summary.addRow([order.supplier.name, order.shipping / 100]).getCell(2).numFmt = '#,##0.00';
  return workbook.xlsx.writeBuffer();
}

export async function pdfEstimate(workspace: Workspace, plan: Plan, fontBytes: ArrayBuffer) {
  const [{ PDFDocument, rgb }, { default: fontkit }] = await Promise.all([import('pdf-lib'), import('@pdf-lib/fontkit')]);
  const pdf = await PDFDocument.create();
  pdf.setTitle('Смета · ' + workspace.title);
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes, { subset: true });
  const glyphs = new Set(font.getCharacterSet());
  const width = 595, height = 842;
  const blue = rgb(.14, .28, .66);
  const ink = rgb(.10, .17, .28);
  let page = pdf.addPage([width, height]);
  let y = 792;

  function strip(value: string, size: number, maxWidth: number) {
    const text = Array.from(value, char => glyphs.has(char.codePointAt(0)!) ? char : ' ').join('');
    let line = text;
    while (line && font.widthOfTextAtSize(line + (line === text ? '' : '…'), size) > maxWidth) line = line.slice(0, -1);
    return line === text ? text : line + '…';
  }

  function draw(value: string, x: number, size = 10, maxWidth = 510, color = ink) {
    page.drawText(strip(value, size, maxWidth), { x, y, size, font, color });
  }

  function tableHeader() {
    draw('Позиция', 39, 10, 235, blue); draw('Количество', 283, 10, 70, blue);
    draw('Поставщик', 363, 10, 82, blue); draw('С НДС', 458, 10, 100, blue);
    y -= 22;
  }
  function reserve(space: number, table = false) {
    if (y >= 46 + space) return;
    page = pdf.addPage([width, height]);
    y = 790;
    if (table) tableHeader();
  }

  draw('SMART ESTIMATE', 39, 10, 510, blue);
  y -= 30;
  draw(workspace.title, 39, 22);
  y -= 25;
  draw(plan.covered === workspace.needs.length ? 'Смета поставки' : 'Черновик · есть позиции без предложения', 39, 11, 510, blue);
  y -= 22;
  if (!plan.exact) { draw('Подбор выполнен приближённо.', 39); y -= 18; }
  tableHeader();
  for (const { comparison: { need }, candidate } of plan.allocations) {
    reserve(26, true);
    const supplier = workspace.suppliers.find(item => item.id === candidate?.offer.supplierId);
    draw(need.name, 39, 10, 233);
    draw(qty(need.quantity) + ' ' + need.unit, 283, 9, 74);
    draw(supplier?.name ?? '—', 363, 9, 88);
    draw(candidate ? money(candidate.amounts.gross) : 'Нет цены', 458, 9, 101);
    y -= 13;
    draw([need.sku, candidate ? 'скидка ' + percent(candidate.offer.discount) + ' · НДС ' + percent(candidate.offer.vat) : 'Позиция не включена в итог'].filter(Boolean).join(' · '), 39, 8);
    y -= 15;
  }
  y -= 10;
  reserve(104);
  for (const [label, amount] of [
    ['Товары и услуги без НДС', plan.net], ['НДС на позиции', plan.vat],
    ['Скидка в базе прайса', plan.discount], ['Доставка', plan.shipping], ['Итого', plan.total],
  ] as const) {
    draw(label, 39, 12, 355, blue); draw(money(amount), 433, 11, 130);
    y -= 20;
  }
  return pdf.save();
}
