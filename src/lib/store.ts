import { seedAnnouncements, seedCategories, seedProducts, seedSettings } from './seedData'
import { supabase, supabaseConfigured } from './supabase'
import type { Announcement, Category, Product, Settings } from './types'

export interface StoreData {
  products: Product[]
  categories: Category[]
  announcements: Announcement[]
  settings: Settings
  live: boolean
}

function rowToProduct(r: Record<string, unknown>): Product {
  return {
    id: String(r.id),
    slug: String(r.slug),
    nameAr: String(r.name_ar),
    nameEn: (r.name_en as string | null) ?? null,
    category: String(r.category),
    catLabel: (r.cat_label as string | null) ?? null,
    description: String(r.description ?? ''),
    priceKind: (r.price_kind as Product['priceKind']) ?? 'exact',
    priceUsd: (r.price_usd as number | null) ?? null,
    priceNote: String(r.price_note ?? ''),
    priceTag: (r.price_tag as string | null) ?? null,
    imageUrl: (r.image_url as string | null) ?? null,
    markClass: String(r.mark_class ?? 'generic'),
    markLetter: (r.mark_letter as string | null) ?? null,
    visible: Boolean(r.visible),
    featured: Boolean(r.featured),
    sortOrder: Number(r.sort_order ?? 0),
    waMessage: String(r.wa_message ?? ''),
  }
}

function rowToCategory(r: Record<string, unknown>): Category {
  return {
    key: String(r.key),
    name: String(r.name),
    blurb: String(r.blurb ?? ''),
    sortOrder: Number(r.sort_order ?? 0),
  }
}

function settingsFromRows(rows: { key: string; value: string }[]): Settings {
  const map = new Map(rows.map((r) => [r.key, r.value]))
  const rate = map.get('exchange_rate')
  return {
    exchangeRate: rate ? Number(rate) : null,
    whatsapp: map.get('whatsapp') ?? '',
    messengerId: map.get('messenger_id') ?? '',
    facebookUrl: map.get('facebook_url') ?? '',
  }
}

export async function loadStoreData(): Promise<StoreData> {
  const fallback: StoreData = {
    products: seedProducts,
    categories: seedCategories,
    announcements: seedAnnouncements,
    settings: seedSettings,
    live: false,
  }
  if (!supabaseConfigured || !supabase) return fallback
  try {
    const [pRes, cRes, aRes, sRes] = await Promise.all([
      supabase.from('products').select('*').eq('visible', true).order('sort_order'),
      supabase.from('categories').select('*').order('sort_order'),
      supabase.from('announcements').select('*').eq('active', true).order('sort_order'),
      supabase.from('settings').select('key, value'),
    ])
    if (pRes.error || cRes.error || aRes.error || sRes.error) return fallback
    return {
      products: (pRes.data ?? []).map(rowToProduct),
      categories: (cRes.data ?? []).map(rowToCategory),
      announcements: (aRes.data ?? []).map((r) => ({
        id: String(r.id),
        text: String(r.text),
        active: Boolean(r.active),
        sortOrder: Number(r.sort_order ?? 0),
      })),
      settings: settingsFromRows((sRes.data ?? []) as { key: string; value: string }[]),
      live: true,
    }
  } catch {
    return fallback
  }
}
