import { emptyWorkspace } from './model';
import type { Need, Offer, Supplier, Workspace } from './model';

const items = [
  ['MN-241', 'Монитор 24″ IPS 75 Гц', 'шт', 6],
  ['DK-610', 'Док-станция USB-C 6-в-1', 'шт', 4],
  ['KB-120', 'Комплект клавиатура и мышь', 'компл', 8],
  ['SW-008', 'Коммутатор Gigabit 8 портов', 'шт', 2],
  ['CB-203', 'Кабель HDMI 2.0 3 м', 'шт', 18],
  ['UP-1000', 'ИБП 1000 ВА', 'шт', 2],
  ['SSD-1T', 'SSD NVMe 1 ТБ', 'шт', 4],
  ['SRV-01', 'Настройка рабочей станции', 'усл', 6],
] as const;

export const demoSuppliers: Supplier[] = [
  { id: 'orbit', name: 'Орбита Снаб', shipping: 185000, freeShipping: 8500000, minimum: 0 },
  { id: 'vector', name: 'Вектор Комплект', shipping: 95000, freeShipping: 5500000, minimum: 1200000 },
  { id: 'granite', name: 'Гранит Опт', shipping: 145000, freeShipping: 10000000, minimum: 0 },
];

const prices = [
  [11390, 4990, 1490, 6590, 420, 13700, 6390, 2250],
  [9780, 4290, 1470, 6300, 350, 11940, 5640, 1750],
  [10990, 4790, 1620, 6950, 390, 15490, 5990, 2120],
];

export const demoNeeds: Need[] = items.map(([sku, name, unit, amount], index) =>
  ({ id: 'need-' + index, sku, name, unit, quantity: amount * 1000 }));

export const demoOffers: Offer[] = demoSuppliers.flatMap((supplier, index) => items.map(([baseSku, baseName, baseUnit], row) => {
  const name = row === 7 && index === 0 ? 'Выездная настройка и диагностика офисной рабочей станции' :
    row === 5 && index === 2 ? 'Источник питания ИБП 1000 ВА' : baseName;
  const sku = row === 7 && index !== 2 ? 'SRV-02' : baseSku;
  const unit = row === 7 && index === 2 ? 'шт' : baseUnit;
  return {
    id: supplier.id + '-' + row, supplierId: supplier.id, sku, name, unit, price: prices[index][row] * 100,
    discount: index === 0 && row % 2 === 0 ? 500 : index === 2 && row % 3 === 0 ? 800 : 0,
    vat: index === 0 ? 2200 : index === 1 ? 2200 : 0, vatIncluded: index !== 1,
    available: index === 1 && row === 6 ? 2000 : null,
  };
}));
demoOffers.push({ ...demoOffers[demoOffers.findIndex(item => item.id === 'granite-4')], id: 'granite-4-duplicate', price: 37500 });

export function demoWorkspace(): Workspace {
  return {
    ...emptyWorkspace(), title: 'Оснащение офисной команды', demo: true,
    suppliers: structuredClone(demoSuppliers), offers: structuredClone(demoOffers), needs: structuredClone(demoNeeds),
  };
}
