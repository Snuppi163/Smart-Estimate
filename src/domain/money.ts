import type { Need, Offer } from './model';

const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 2 });
const quantities = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
export const money = (kopecks: number) => rubles.format(kopecks / 100);
export const qty = (thousandths: number) => quantities.format(thousandths / 1000);
export const percent = (basisPoints: number) => quantities.format(basisPoints / 100) + '%';

export function fromDecimal(value: string | number, precision: number, max: number): number | null {
  const raw = String(value).trim().replace(/[\u00a0\u202f]/g, ' ');
  if (!/^(?:\d+|\d{1,3}(?: \d{3})+)(?:[.,]\d+)?$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.replaceAll(' ', '').split(/[.,]/);
  if (whole.length > 15 || fraction.length > precision) return null;
  const scaled = Number(whole) * 10 ** precision + Number(fraction.padEnd(precision, '0'));
  return Number.isSafeInteger(scaled) && scaled <= max ? scaled : null;
}

function rounded(numerator: bigint, divisor: bigint) {
  return Number((numerator + divisor / 2n) / divisor);
}

export function lineAmounts(need: Need, offer: Offer) {
  const base = rounded(BigInt(offer.price) * BigInt(need.quantity), 1000n);
  const discount = rounded(BigInt(base) * BigInt(offer.discount), 10000n);
  const discounted = base - discount;
  const vat = rounded(BigInt(discounted) * BigInt(offer.vat), BigInt(offer.vatIncluded ? 10000 + offer.vat : 10000));
  const net = offer.vatIncluded ? discounted - vat : discounted;
  return { base, discount, vat, net, gross: net + vat };
}
export type LineAmounts = ReturnType<typeof lineAmounts>;
