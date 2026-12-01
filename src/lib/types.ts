export type PriceKind = 'exact' | 'from' | 'approx'

export interface Product {
  id: string
  slug: string
  nameAr: string
  nameEn: string | null
  category: string
  catLabel: string | null
  description: string
  priceKind: PriceKind
  priceUsd: number | null
  priceNote: string
  priceTag: string | null
  imageUrl: string | null
  markClass: string
  markLetter: string | null
  visible: boolean
  featured: boolean
  sortOrder: number
  waMessage: string
}

export interface Category {
  key: string
  name: string
  blurb: string
  sortOrder: number
}

export interface Announcement {
  id: string
  text: string
  active: boolean
  sortOrder: number
}

export interface Settings {
  exchangeRate: number | null
  whatsapp: string
  messengerId: string
  facebookUrl: string
}

export interface CartLine {
  slug: string
  qty: number
  /** الفئة أو المبلغ المطلوب للمنتجات التي سعرها حسب الفئة */
  note: string
}

export interface AdminLogEntry {
  id: string
  action: string
  detail: string | null
  createdAt: string
}
