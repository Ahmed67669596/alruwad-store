import { seedAnnouncements, seedCategories, seedProducts, seedSettings } from './seedData'
import { supabase, supabaseConfigured } from './supabase'
import type { Announcement, Category, Order, OrderItem, OrderStatus, PaymentMethod, Product, Settings } from './types'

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
    userId: (r.user_id as string | null) ?? null,
    customerEmail: (r.customer_email as string | null) ?? null,
    paymentMethodId: (r.payment_method_id as string | null) ?? null,
    receiptUrl: (r.receipt_url as string | null) ?? null,
  }
}

/**
 * إرسال طلب جديد إلى قاعدة البيانات — للمستخدمين المسجَّلين فقط
 * (سياسة RLS «authenticated insert orders» ترفض أي إدخال بلا user_id
 * مطابق للمستخدم الحالي، فلا طلب كضيف على مستوى قاعدة البيانات).
 * يرجع معرّف الطلب عند النجاح، أو رسالة خطأ عربية عند الفشل.
 */
export async function submitOrder(input: {
  customerName: string
  customerPhone: string
  items: OrderItem[]
  totalUsd: number
  totalSdg: number | null
  /** معرّف مستخدم Supabase Auth — إلزامي؛ بدونه يرفض RLS الإدخال */
  userId: string
  /** إيميل الحساب المسجَّل — يُحفظ مع الطلب ويُعرض في لوحة الأدمن */
  customerEmail?: string | null
  /** كود الخصم المطبق (إن وجد) وقيمته بالدولار — يُحفظ مع الطلب */
  discountCode?: string | null
  discountUsd?: number
  /** طريقة الدفع المختارة من قائمة طرق الدفع (اختياري) */
  paymentMethodId?: string | null
  /** رابط صورة إشعار التحويل بعد رفعها إلى bucket order-receipts (اختياري) */
  receiptUrl?: string | null
}): Promise<{ ok: true; id: string; discountSaved: boolean } | { ok: false; error: string }> {
  if (!supabaseConfigured || !supabase) return { ok: false, error: 'لا يوجد اتصال بقاعدة البيانات' }
  if (!input.userId) return { ok: false, error: 'سجّل الدخول أولاً لإتمام الطلب' }
  const db = supabase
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
    user_id: input.userId,
    customer_email: input.customerEmail ?? null,
    status: 'new',
  }
  try {
    // أولاً بعمودي الخصم وعمودي الدفع؛ وإن لم تكن الأعمدة موجودة بعد
    // (الترحيل لم يُطبَّق حياً)، أعد المحاولة بدونها — الإدخال الفاشل
    // لا يُنشئ صفاً، فلا ازدواج.
    const hasPayment = Boolean(input.paymentMethodId) || Boolean(input.receiptUrl)
    const paymentRow = {
      ...baseRow,
      payment_method_id: input.paymentMethodId ?? null,
      receipt_url: input.receiptUrl ?? null,
    }
    let discountSaved = false
    const tryInsert = async (row: Record<string, unknown>, withDiscount: boolean) => {
      const { error } = await db.from('orders').insert(row)
      if (!error) {
        discountSaved = withDiscount
        return true
      }
      return false
    }
    if (hasDiscount && hasPayment) {
      if (
        await tryInsert(
          { ...paymentRow, discount_code: input.discountCode ?? null, discount_usd: input.discountUsd ?? 0 },
          true,
        )
      )
        return { ok: true, id, discountSaved }
    }
    if (hasPayment) {
      if (await tryInsert(paymentRow, false)) return { ok: true, id, discountSaved }
    }
    if (hasDiscount) {
      const { error } = await db.from('orders').insert({
        ...baseRow,
        discount_code: input.discountCode ?? null,
        discount_usd: input.discountUsd ?? 0,
      })
      if (!error) return { ok: true, id, discountSaved: true }
    }
    const { error } = await db.from('orders').insert(baseRow)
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

/* ---------- طرق الدفع وإشعارات التحويل ---------- */

export function mapPaymentMethodRow(r: Record<string, unknown>): PaymentMethod {
  return {
    id: String(r.id),
    ownerId: (r.owner_id as string | null) ?? null,
    name: String(r.name ?? ''),
    accountNumber: String(r.account_number ?? ''),
    accountName: String(r.account_name ?? ''),
    instructions: String(r.instructions ?? ''),
    visible: Boolean(r.visible),
    sortOrder: Number(r.sort_order ?? 0),
    createdAt: String(r.created_at),
  }
}

/** طرق الدفع الظاهرة للجميع — صامت عند غياب الجدول (قبل تطبيق الترحيل) */
export async function loadPaymentMethods(): Promise<PaymentMethod[]> {
  if (!supabaseConfigured || !supabase) return []
  try {
    const { data, error } = await supabase
      .from('payment_methods')
      .select('*')
      .eq('visible', true)
      .order('sort_order')
    if (error || !data) return []
    return (data as Record<string, unknown>[]).map(mapPaymentMethodRow)
  } catch {
    return []
  }
}

const RECEIPT_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const RECEIPT_MAX_BYTES = 2 * 1024 * 1024

/** رفع صورة إشعار تحويل إلى bucket order-receipts باسم UUID عشوائي
    (سياسة الرفع تفرض نمط الاسم؛ يعمل للضيوف أيضاً من تتبع الطلب). */
export async function uploadReceipt(
  file: File,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (!supabaseConfigured || !supabase) return { ok: false, error: 'لا يوجد اتصال بقاعدة البيانات' }
  if (!RECEIPT_ALLOWED_TYPES.includes(file.type)) {
    return { ok: false, error: 'صيغة الصورة غير مدعومة — استخدم JPG أو PNG أو WebP فقط' }
  }
  if (file.size > RECEIPT_MAX_BYTES) {
    return { ok: false, error: 'حجم الصورة كبير — الحد الأقصى 2 ميغابايت' }
  }
  try {
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
    const path = `${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage.from('order-receipts').upload(path, file, {
      cacheControl: '3600',
      contentType: file.type,
      upsert: false,
    })
    if (error) return { ok: false, error: 'تعذّر رفع صورة الإشعار — حاول مرة أخرى' }
    const { data } = supabase.storage.from('order-receipts').getPublicUrl(path)
    return { ok: true, url: data.publicUrl }
  } catch {
    return { ok: false, error: 'تعذّر رفع صورة الإشعار — حاول مرة أخرى' }
  }
}

/** ربط إشعار مرفوع بطلب موجود (تتبع الطلب): يتحقق الخادم من رقم
    الطلب + هاتف الواتساب قبل الحفظ — لا UPDATE مباشر للزبائن. */
export async function attachReceipt(
  orderNumber: string,
  phone: string,
  receiptUrl: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!supabaseConfigured || !supabase) return { ok: false, error: 'لا يوجد اتصال بقاعدة البيانات' }
  const { data, error } = await supabase.rpc('attach_order_receipt', {
    p_number: orderNumber,
    p_phone: phone,
    p_receipt_url: receiptUrl,
  })
  if (error) return { ok: false, error: 'تعذّر إرفاق الإشعار — حاول مرة أخرى' }
  const res = data as { ok?: boolean; error?: string } | null
  if (!res?.ok) return { ok: false, error: res?.error ?? 'تعذّر إرفاق الإشعار' }
  return { ok: true }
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

/* ---------- التقييمات والمفضلة والولاء والعروض والمنتجات المرتبطة ---------- */

import type { ActiveOffer, RelatedProduct, Review } from './types'

function mapReviewRow(r: Record<string, unknown>): Review {
  return {
    id: String(r.id),
    productId: String(r.product_id),
    userId: String(r.user_id),
    rating: Number(r.rating ?? 0),
    comment: String(r.comment ?? ''),
    status: (String(r.status ?? 'pending') as Review['status']) ?? 'pending',
    createdAt: String(r.created_at),
  }
}

/** التقييمات المعتمدة لمنتج (تظهر للجميع) — صامت عند غياب الجدول */
export async function loadApprovedReviews(productId: string): Promise<Review[]> {
  if (!supabaseConfigured || !supabase) return []
  try {
    const { data, error } = await supabase
      .from('product_reviews')
      .select('*')
      .eq('product_id', productId)
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .limit(50)
    if (error || !data) return []
    return (data as Record<string, unknown>[]).map(mapReviewRow)
  } catch {
    return []
  }
}

/** تقييم المستخدم الحالي لهذا المنتج (إن وجد — للعرض والتعديل) */
export async function loadMyReview(productId: string, userId: string): Promise<Review | null> {
  if (!supabaseConfigured || !supabase) return null
  try {
    const { data, error } = await supabase
      .from('product_reviews')
      .select('*')
      .eq('product_id', productId)
      .eq('user_id', userId)
      .maybeSingle()
    if (error || !data) return null
    return mapReviewRow(data as Record<string, unknown>)
  } catch {
    return null
  }
}

/** إرسال/تعديل تقييم — يعود للمراجعة عند التعديل */
export async function submitReview(
  productId: string,
  rating: number,
  comment: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!supabaseConfigured || !supabase) return { ok: false, error: 'لا يوجد اتصال بقاعدة البيانات' }
  const { data, error } = await supabase.rpc('submit_review', {
    p_product_id: productId,
    p_rating: rating,
    p_comment: comment,
  })
  if (error) return { ok: false, error: 'تعذّر إرسال التقييم — حاول مرة أخرى' }
  const res = data as { ok?: boolean; error?: string } | null
  if (!res?.ok) return { ok: false, error: res?.error ?? 'تعذّر إرسال التقييم' }
  return { ok: true }
}

/** معرّفات منتجات المفضلة للمستخدم الحالي — صامت عند غياب الجدول */
export async function loadWishlistIds(userId: string): Promise<string[]> {
  if (!supabaseConfigured || !supabase) return []
  try {
    const { data, error } = await supabase.from('wishlist').select('product_id').eq('user_id', userId)
    if (error || !data) return []
    return (data as { product_id: string }[]).map((r) => String(r.product_id))
  } catch {
    return []
  }
}

/** إضافة/إزالة منتج من المفضلة — صامت عند الفشل */
export async function setWishlisted(userId: string, productId: string, wished: boolean): Promise<boolean> {
  if (!supabaseConfigured || !supabase) return false
  try {
    if (wished) {
      const { error } = await supabase.from('wishlist').insert({ user_id: userId, product_id: productId })
      return !error
    }
    const { error } = await supabase
      .from('wishlist')
      .delete()
      .eq('user_id', userId)
      .eq('product_id', productId)
    return !error
  } catch {
    return false
  }
}

/** أقرب عرض خصم له تاريخ انتهاء — null عند غيابه أو غياب الدالة */
export async function loadActiveOffer(): Promise<ActiveOffer | null> {
  if (!supabaseConfigured || !supabase) return null
  try {
    const { data, error } = await supabase.rpc('active_discount_offer')
    if (error) return null
    const res = data as { ok?: boolean; code?: string; discount_type?: string; value?: number; expires_at?: string } | null
    if (!res?.ok || !res.code || !res.expires_at) return null
    return {
      code: String(res.code),
      type: (res.discount_type === 'fixed' ? 'fixed' : 'percent') as ActiveOffer['type'],
      value: Number(res.value ?? 0),
      expiresAt: String(res.expires_at),
    }
  } catch {
    return null
  }
}

/** منتجات اشتراها زبائن مع هذا المنتج (من طلبات حقيقية) — فارغ عند غياب البيانات */
export async function loadRelatedProducts(productId: string): Promise<RelatedProduct[]> {
  if (!supabaseConfigured || !supabase) return []
  try {
    const { data, error } = await supabase.rpc('related_products', { p_product_id: productId })
    if (error) return []
    const res = data as { ok?: boolean; products?: { product_id: string; times: number }[] } | null
    if (!res?.ok || !Array.isArray(res.products)) return []
    return res.products.map((p) => ({ productId: String(p.product_id), times: Number(p.times ?? 0) }))
  } catch {
    return []
  }
}
