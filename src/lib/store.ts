import { seedAnnouncements, seedCategories, seedProducts, seedSettings } from './seedData'
import { supabase, supabaseConfigured } from './supabase'
import type { Announcement, Category, Order, OrderItem, OrderStatus, Product, Settings } from './types'

export function rowToOrder(r: Record<string, unknown>): Order {
  const itemsRaw = (r.items as OrderItem[] | null) ?? []
  return {
    id: String(r.id),
    customerName: String(r.customer_name ?? ''),
    customerPhone: String(r.customer_phone ?? ''),
    items: Array.isArray(itemsRaw) ? itemsRaw : [],
    totalUsd: Number(r.total_usd ?? 0),
    totalSdg: (r.total_sdg as number | null) ?? null,
    status: (String(r.status ?? 'new') as OrderStatus) ?? 'new',
    createdAt: String(r.created_at),
    paidViaWallet: Boolean(r.paid_via_wallet),
    discountCode: (r.discount_code as string | null) ?? null,
    discountUsd: Number(r.discount_usd ?? 0),
  }
}

/**
 * إرسال طلب جديد إلى قاعدة البيانات (المجهول مسموح له بالإدخال فقط).
 * يرجع معرّف الطلب عند النجاح، أو رسالة خطأ عربية عند الفشل.
 */
export async function submitOrder(input: {
  customerName: string
  customerPhone: string
  items: OrderItem[]
  totalUsd: number
  totalSdg: number | null
  /** معرّف مستخدم Supabase Auth عند تسجيل الدخول؛ null للطلب كضيف */
  userId?: string | null
  /** كود الخصم المطبق (إن وجد) وقيمته بالدولار — يُحفظ مع الطلب */
  discountCode?: string | null
  discountUsd?: number
}): Promise<{ ok: true; id: string; discountSaved: boolean } | { ok: false; error: string }> {
  if (!supabaseConfigured || !supabase) return { ok: false, error: 'لا يوجد اتصال بقاعدة البيانات' }
  // يولّد العميل معرّف الطلب بنفسه ويُدرجه دون طلب الصف راجعاً:
  // دور المجهول لا يملك سياسة SELECT على الطلبات (وهي خاصة بالمالك/التاجر)،
  // وطلب الإرجاع (.select) بعد الإدخال كان يرفضه RLS رغم نجاح الإدخال نفسه.
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const hasDiscount = Boolean(input.discountCode) || (input.discountUsd ?? 0) > 0
  const baseRow = {
    id,
    customer_name: input.customerName,
    customer_phone: input.customerPhone,
    items: input.items,
    total_usd: input.totalUsd,
    total_sdg: input.totalSdg,
    user_id: input.userId ?? null,
    status: 'new',
  }
  try {
    // أولاً بعمودي الخصم؛ وإن لم يكونا موجودين بعد (الترحيل لم يُطبَّق حياً)،
    // أعد المحاولة بدونهما — الإدخال الفاشل لا يُنشئ صفاً، فلا ازدواج.
    let discountSaved = false
    if (hasDiscount) {
      const { error } = await supabase.from('orders').insert({
        ...baseRow,
        discount_code: input.discountCode ?? null,
        discount_usd: input.discountUsd ?? 0,
      })
      if (!error) return { ok: true, id, discountSaved: true }
    }
    const { error } = await supabase.from('orders').insert(baseRow)
    if (error) return { ok: false, error: 'تعذّر حفظ الطلب — تحقق من الاتصال وحاول مرة أخرى' }
    return { ok: true, id, discountSaved }
  } catch {
    return { ok: false, error: 'تعذّر حفظ الطلب — تحقق من الاتصال وحاول مرة أخرى' }
  }
}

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
    // آمن عند غياب العمود لايف (قبل تطبيق ترحيل brand): يرجع null فيُعرض كـ«أخرى»
    brand: (r.brand as string | null) ?? null,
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
    ownerId: (r.owner_id as string | null) ?? null,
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
  const db = supabase
  // كل استعلام بمحاولاته الخاصة (3 محاولات بفاصل ثانيتين): على الشبكات المتقطعة قد يفشل استعلام واحد بينما تنجح البقية، فلا نلغي كل البيانات الحية بسببه.
  async function fetchWithRetry(fn: () => PromiseLike<{ data: unknown; error: unknown }>): Promise<{ data: unknown; error: unknown }> {
    let last: { data: unknown; error: unknown } = { data: null, error: new Error('no attempt') }
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fn()
        if (!res.error) return res
        last = res
      } catch (e) {
        last = { data: null, error: e }
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, 2000))
    }
    return last
  }
  const [pRes, cRes, aRes, sRes] = await Promise.all([
    fetchWithRetry(() => db.from('products').select('*').eq('visible', true).order('sort_order')),
    fetchWithRetry(() => db.from('categories').select('*').order('sort_order')),
    fetchWithRetry(() => db.from('announcements').select('*').eq('active', true).order('sort_order')),
    fetchWithRetry(() => db.from('settings').select('key, value')),
  ])
  // المنتجات أساسية: فشلها يعني وضع عدم الاتصال. أما الفئات والإعلانات والإعدادات فتسقط على النسخة الاحتياطية دون إلغاء البيانات الحية.
  if (pRes.error || !pRes.data) return fallback
  const pRows = (pRes.data as Record<string, unknown>[]) ?? []
  const cRows = (cRes.data as Record<string, unknown>[] | null) ?? []
  const aRows = (aRes.data as Record<string, unknown>[] | null) ?? []
  return {
    products: pRows.map(rowToProduct),
    categories: cRes.error || !cRes.data ? seedCategories : cRows.map(rowToCategory),
    announcements:
      aRes.error || !aRes.data
        ? seedAnnouncements
        : aRows.map((r) => ({
            id: String(r.id),
            text: String(r.text),
            active: Boolean(r.active),
            sortOrder: Number(r.sort_order ?? 0),
          })),
    settings: sRes.error || !sRes.data ? seedSettings : settingsFromRows((sRes.data ?? []) as { key: string; value: string }[]),
    live: true,
  }
}
