export function formatUsd(value: number): string {
  return `$${value.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 0 })}`
}

export function formatSdg(value: number): string {
  return `${Math.round(value).toLocaleString('en-US')} جنيه`
}

/** معادل السعر بالجنيه حسب سعر الصرف، أو null عندما لا يوجد سعر صرف */
export function usdToSdg(usd: number, rate: number | null): number | null {
  if (!rate || rate <= 0) return null
  return usd * rate
}

/** نص السعر كما يظهر في البطاقة وصفحة التفاصيل */
export function priceLabel(
  priceKind: 'exact' | 'from' | 'approx',
  priceUsd: number | null,
): string {
  if (priceUsd == null) return 'السعر يتأكد في الخاص'
  if (priceKind === 'from') return `ابتداءً من ${formatUsd(priceUsd)}`
  if (priceKind === 'approx') return `حوالي ${formatUsd(priceUsd)}`
  return formatUsd(priceUsd)
}

export function waLink(phone: string, message: string): string {
  const digits = phone.replace(/[^\d]/g, '')
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}

export function messengerLink(messengerId: string): string {
  return `https://m.me/${messengerId}`
}
