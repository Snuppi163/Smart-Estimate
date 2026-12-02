import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import ExcelJS from 'exceljs';

test('демосценарий, график, локальный ассистент и подтверждение позиции', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Обзор закупки' })).toBeVisible();
  await expect(page.getByText('7 из 8 позиций рассчитано', { exact: false })).toBeVisible();
  const chart = page.getByRole('group', { name: 'График поставщиков' });
  await expect(chart.getByRole('button')).toHaveCount(3);
  await page.getByRole('button', { name: 'Покрытие', exact: true }).click();
  await expect(chart.getByRole('button').first()).toContainText('из 8');
  await chart.getByRole('button', { name: /Вектор Комплект/ }).click();
  await expect(page.getByText(/Вектор Комплект · доставка/)).toBeVisible();

  await page.getByRole('link', { name: 'Все замечания' }).click();
  await expect(page.getByText('Локальная проверка', { exact: true })).toBeVisible();
  await expect(page.getByText('Настройка рабочей станции', { exact: true }).first()).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Сопоставление' }).click();
  const service = page.locator('.match-row').filter({ has: page.getByRole('button', { name: /Настройка рабочей станции/ }) });
  await expect(service.getByText('Проверить', { exact: true })).toBeVisible();
  const proposal = service.locator('.candidate').filter({ hasText: 'Вектор Комплект' });
  await proposal.getByRole('button', { name: 'Подтвердить', exact: true }).click();
  await expect(proposal.getByRole('button', { name: 'Зафиксировано' })).toBeDisabled();
  await page.getByRole('navigation').getByRole('link', { name: 'Смета', exact: true }).click();
  await expect(page.getByText('8 из 8 позиций', { exact: true })).toBeVisible();
});

test('импортирует CSV и XLSX, делает предпросмотр и показывает пропуски', async ({ page }) => {
  await page.goto('/#prices');
  await page.getByRole('button', { name: 'Импорт', exact: true }).first().click();
  let modal = page.getByRole('dialog');
  await modal.getByLabel('Поставщик', { exact: true }).selectOption('new');
  await modal.getByLabel('Название поставщика').fill('Проверка CSV');
  await modal.getByLabel('Файл CSV или XLSX').setInputFiles({
    name: 'offers.csv', mimeType: 'text/csv', buffer: Buffer.from(
      'Артикул;Наименование;Единица;Цена;НДС\nX100;Тестовый адаптер;шт;1234,50;0\nX200;Позиция без цены;шт;;0',
    ),
  });
  await modal.getByRole('button', { name: 'Проверить файл' }).click();
  await expect(modal.getByText('Готово к добавлению: 1')).toBeVisible();
  await expect(modal.getByText('Строка 3. Пустые значения: цена.')).toBeVisible();
  await modal.getByRole('button', { name: 'Добавить строки' }).click();
  await expect(page.getByText('Добавлено строк: 1, замечаний: 1.')).toBeVisible();
  await page.getByLabel('Поиск по прайсам').fill('Тестовый адаптер');
  await expect(page.getByRole('cell', { name: /^Тестовый адаптер X100/ })).toBeVisible();
  await expect(page.getByText('offers.csv', { exact: true })).toBeVisible();

  const book = new ExcelJS.Workbook();
  book.addWorksheet('Потребность').addRows([['Артикул','Наименование','Единица','Количество'], ['X100','Тестовый адаптер','шт',3]]);
  await page.getByRole('button', { name: 'Импорт', exact: true }).first().click();
  modal = page.getByRole('dialog');
  await modal.getByLabel('Тип данных').selectOption('needs');
  await modal.getByLabel('Файл CSV или XLSX').setInputFiles({
    name: 'needs.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
  });
  await modal.getByRole('button', { name: 'Проверить файл' }).click();
  await expect(modal.getByText('Готово к добавлению: 1')).toBeVisible();
  await modal.getByRole('button', { name: 'Добавить строки' }).click();
  await expect(page.getByRole('heading', { name: 'Смета', exact: true })).toBeVisible();
  await expect(page.getByRole('row', { name: /Тестовый адаптер.*Проверка CSV/ })).toBeVisible();
});

test('создаёт и редактирует расчёт вручную, восстанавливает историю и выгружает Excel и PDF', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Новая смета' }).click();
  await page.getByLabel('Название сметы').fill('Тестовый расчёт');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Тестовый расчёт', exact: true })).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Прайс-листы' }).click();
  await page.getByRole('button', { name: 'Поставщик', exact: true }).click();
  await page.getByLabel('Название поставщика').fill('Мастерская Тест');
  await page.getByLabel('Доставка, ₽', { exact: true }).fill('250');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить цену' }).click();
  await page.getByLabel('Наименование').fill('Диагностика');
  await page.getByLabel('Артикул').fill('D-1');
  await page.getByLabel('Единица').fill('усл');
  await page.getByLabel('Цена прайса, ₽').fill('1000');
  await page.getByLabel('Скидка, %').fill('10');
  await page.getByLabel('НДС, %').fill('22');
  await page.getByLabel('Цена уже включает НДС').uncheck();
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Смета', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить позицию' }).click();
  await page.getByLabel('Наименование').fill('Диагностика');
  await page.getByLabel('Артикул').fill('D1');
  await page.getByLabel('Единица').fill('усл');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.locator('.summary-total')).toContainText(/1.348,00/);
  await page.getByRole('button', { name: 'Изменить Диагностика' }).click();
  await page.getByLabel('Количество').fill('2');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.locator('.summary-total')).toContainText(/2.446,00/);

  let download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel', exact: true }).click();
  const xlsx = (await download);
  expect(xlsx.suggestedFilename()).toBe('Тестовый расчёт.xlsx');
  const workbook = new ExcelJS.Workbook();
  const excelBytes = await readFile((await xlsx.path())!);
  await workbook.xlsx.load(Uint8Array.from(excelBytes).buffer);
  expect(workbook.getWorksheet('Итоги')?.getCell('B9').value).toBe(2446);

  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  const pdf = await download;
  expect((await readFile((await pdf.path())!)).subarray(0, 5).toString()).toBe('%PDF-');

  await page.getByRole('button', { name: 'В историю' }).click();
  await expect(page.getByText('Снимок сметы сохранён в истории.')).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'История' }).click();
  await page.reload();
  await expect(page.getByRole('cell', { name: 'Тестовый расчёт', exact: true })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Открыть', exact: true }).click();
  await expect(page.locator('.summary-total')).toContainText(/2.446,00/);
});

test('мобильная навигация, темы и таблица работают на узких экранах', async ({ page }) => {
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width <= 860) await page.getByRole('button', { name: 'Открыть меню' }).click();
    await page.getByRole('navigation').getByRole('link', { name: 'Прайс-листы' }).click();
    await expect(page.getByRole('heading', { name: 'Прайс-листы', level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.getByRole('button', { name: 'Тёмная тема' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
