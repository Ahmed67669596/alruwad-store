import type { CartLine } from './types'

const CART_KEY = 'alruwad-cart-v2'

export function loadCart(): CartLine[] {
  try {
    const raw = localStorage.getItem(CART_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (l): l is CartLine =>
          typeof l === 'object' &&
          l !== null &&
          typeof (l as CartLine).slug === 'string' &&
          typeof (l as CartLine).qty === 'number',
      )
      .map((l) => ({ slug: l.slug, qty: Math.max(1, Math.floor(l.qty)), note: typeof l.note === 'string' ? l.note : '' }))
  } catch {
    return []
  }
}

export function saveCart(lines: CartLine[]) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(lines))
  } catch {
    /* ignore */
  }
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((n, l) => n + l.qty, 0)
}

export function addToCart(lines: CartLine[], slug: string, qty: number, note: string): CartLine[] {
  const idx = lines.findIndex((l) => l.slug === slug && l.note === note)
  if (idx >= 0) {
    const next = [...lines]
    next[idx] = { ...next[idx], qty: next[idx].qty + qty }
    return next
  }
  return [...lines, { slug, qty, note }]
}

export function setQty(lines: CartLine[], slug: string, note: string, qty: number): CartLine[] {
  if (qty <= 0) return lines.filter((l) => !(l.slug === slug && l.note === note))
  return lines.map((l) => (l.slug === slug && l.note === note ? { ...l, qty } : l))
}

export function removeLine(lines: CartLine[], slug: string, note: string): CartLine[] {
  return lines.filter((l) => !(l.slug === slug && l.note === note))
}
