export type PriceKind = 'exact' | 'from' | 'approx'

export interface Product {
  id: string
  slug: string
  nameAr: string
  nameEn: string | null
  category: string
  catLabel: string | null
  /** العلامة التجارية (ChatGPT، Free Fire…) — فارغة تعني «أخرى» */
  brand?: string | null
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
  /** مالك المنتج: null = منتجات المتجر نفسه (المالك)، وإلا معرّف التاجر */
  ownerId?: string | null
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

/** تقييم منتج: يظهر في المتجر فقط بعد اعتماد الأدمن */
export interface Review {
  id: string
  productId: string
  userId: string
  rating: number
  comment: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
}

/** أقرب عرض خصم له تاريخ انتهاء — لبانر العدّاد التنازلي */
export interface ActiveOffer {
  code: string
  type: 'percent' | 'fixed'
  value: number
  expiresAt: string
}

/** منتج اشتراه زبائن مع منتج آخر (من طلبات حقيقية) */
export interface RelatedProduct {
  productId: string
  times: number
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

export interface Merchant {
  id: string
  name: string
  phone: string | null
  active: boolean
  createdAt: string
}

/** طريقة دفع لاستلام التحويلات: ownerId = null تعني طرق المتجر نفسه
    (يضيفها المالك)، وإلا طريقة تاجر معيّن (يديرها التاجر من لوحته) */
export interface PaymentMethod {
  id: string
  ownerId: string | null
  name: string
  accountNumber: string
  accountName: string
  instructions: string
  visible: boolean
  sortOrder: number
  createdAt: string
}

export interface OrderItem {
  product_id: string
  name: string
  price_usd: number | null
  qty: number
  note?: string
}

export type OrderStatus = 'new' | 'preparing' | 'delivering' | 'done' | 'cancelled'

export interface Order {
  id: string
  customerName: string
  customerPhone: string
  items: OrderItem[]
  totalUsd: number
  totalSdg: number | null
  status: OrderStatus
  createdAt: string
  paidViaWallet?: boolean
  /** كود الخصم المطبق على الطلب (إن وجد) وقيمة الخصم بالدولار */
  discountCode?: string | null
  discountUsd?: number
  /** معرّف حساب Supabase Auth الذي أنشأ الطلب (إلزامي منذ 2026-12-02) */
  userId?: string | null
  /** إيميل الحساب الذي أنشأ الطلب — يُعرض في لوحة الأدمن لتحديد صاحب الطلب */
  customerEmail?: string | null
  /** طريقة الدفع التي اختارها الزبون من قائمة طرق الدفع (إن اختار) */
  paymentMethodId?: string | null
  /** رابط صورة إشعار التحويل في bucket order-receipts (إن أُرفق) */
  receiptUrl?: string | null
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'جديد',
  preparing: 'قيد التجهيز',
  delivering: 'قيد التوصيل',
  done: 'مكتمل',
  cancelled: 'ملغي',
}
