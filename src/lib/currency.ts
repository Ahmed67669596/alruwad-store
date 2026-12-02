import { formatSdg, formatUsd } from './format'
import type { PriceKind } from './types'

export type Currency = 'USD' | 'SDG'

const CURRENCY_KEY = 'alruwad-currency'

export function loadCurrency(): Currency {
  try {
    return localStorage.getItem(CURRENCY_KEY) === 'SDG' ? 'SDG' : 'USD'
  } catch {
    return 'USD'
  }
}

export function saveCurrency(c: Currency) {
  try {
    localStorage.setItem(CURRENCY_KEY, c)
  } catch {
    /* ignore */
  }
}

function kindPrefix(kind: PriceKind): string {
  if (kind === 'from') return 'ابتداءً من '
  if (kind === 'approx') return 'حوالي '
  return ''
}

/** السعر الرئيسي كما يُعرض في البطاقة والتفاصيل والسلة، حسب العملة المختارة */
export function priceMain(
  usd: number | null,
  kind: PriceKind,
  currency: Currency,
  rate: number | null,
): string {
  if (usd == null) return 'السعر يتأكد في الخاص'
  if (currency === 'SDG' && rate && rate > 0) {
    return `${kindPrefix(kind)}${formatSdg(usd * rate)}`
  }
  if (kind === 'from') return `ابتداءً من ${formatUsd(usd)}`
  if (kind === 'approx') return `حوالي ${formatUsd(usd)}`
  return formatUsd(usd)
}

/** السعر بالعملة الأخرى (سطر ثانوي صغير)، أو null عند غياب السعر أو سعر الصرف */
export function priceSub(
  usd: number | null,
  kind: PriceKind,
  currency: Currency,
  rate: number | null,
): string | null {
  if (usd == null) return null
  if (currency === 'SDG') {
    if (kind === 'from') return `ابتداءً من ${formatUsd(usd)}`
    if (kind === 'approx') return `حوالي ${formatUsd(usd)}`
    return formatUsd(usd)
  }
  if (!rate || rate <= 0) return null
  return `≈ ${formatSdg(usd * rate)}`
}
