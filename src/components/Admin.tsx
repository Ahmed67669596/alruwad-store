import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  adminClient,
  getAdminToken,
  getMerchantSession,
  merchantClient,
  setAdminToken,
  setMerchantSession,
  supabase,
  supabaseConfigured,
  type MerchantSession,
} from '../lib/supabase'
import { mapPaymentMethodRow, rowToOrder } from '../lib/store'
import { waLink } from '../lib/format'
import { Invoice } from './Invoice'
import { formatRemaining } from './OfferCountdown'
import type {
  AdminLogEntry,
  Category,
  Merchant,
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
  Settings,
} from '../lib/types'
import { ORDER_STATUS_LABELS } from '../lib/types'
import type { SupabaseClient } from '@supabase/supabase-js'

type Role = 'owner' | 'merchant'
type LoginMode = 'owner' | 'merchant'
type OwnerTab =
  | 'overview'
  | 'products'
  | 'categories'
  | 'announcements'
  | 'settings'
  | 'orders'
  | 'merchants'
  | 'payment-methods'
  | 'wallets'
  | 'topup-codes'
  | 'discounts'
  | 'customers'
  | 'reviews'
  | 'reports'
  | 'log'
  | 'code'
type MerchantTab = 'my-products' | 'my-orders' | 'my-report' | 'my-payments'

/** أيقونات الأدمن — مرسومة بخط رفيع (outline) بأسلوب الشريط السفلي للمتجر،
    ترث لون العنصر (بنفسجي عند النشاط في هوية الأدمن، لا سماوي المتجر ولا أخضر الراية) */
function AdminSvg({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/* مسارات الأيقونات (تُستخدم في التبويبات والإحصاءات بأحجام مختلفة) */
const IcoChart = () => (
  <>
    <line x1="12" x2="12" y1="20" y2="10" />
    <line x1="18" x2="18" y1="20" y2="4" />
    <line x1="6" x2="6" y1="20" y2="16" />
  </>
)
const IcoBag = () => (
  <>
    <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
    <path d="M3 6h18" />
    <path d="M16 10a4 4 0 0 1-8 0" />
  </>
)
const IcoFolder = () => (
  <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.2 3.9A2 2 0 0 0 7.52 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
)
const IcoMegaphone = () => (
  <>
    <path d="m3 11 18-5v12L3 14v-3z" />
    <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
  </>
)
const IcoGear = () => (
  <>
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
  </>
)
const IcoReceipt = () => (
  <>
    <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
    <path d="M8 7h8" />
    <path d="M8 11h8" />
    <path d="M8 15h5" />
  </>
)
const IcoStore = () => (
  <>
    <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
    <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
    <path d="M2 7h20" />
    <path d="M22 7v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 10 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 6 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 2 12V7" />
  </>
)
const IcoCard = () => (
  <>
    <rect width="20" height="14" x="2" y="5" rx="2" ry="2" />
    <line x1="2" x2="22" y1="10" y2="10" />
  </>
)
const IcoTicket = () => (
  <>
    <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
    <path d="M13 5v2" />
    <path d="M13 17v2" />
    <path d="M13 11v2" />
  </>
)
const IcoTag = () => (
  <>
    <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
    <circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />
  </>
)
const IcoUsers = () => (
  <>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </>
)
const IcoStar = () => (
  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
)
const IcoTrending = () => (
  <>
    <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
    <polyline points="16 7 22 7 22 13" />
  </>
)
const IcoList = () => (
  <>
    <line x1="8" x2="21" y1="6" y2="6" />
    <line x1="8" x2="21" y1="12" y2="12" />
    <line x1="8" x2="21" y1="18" y2="18" />
    <line x1="3" x2="3.01" y1="6" y2="6" />
    <line x1="3" x2="3.01" y1="12" y2="12" />
    <line x1="3" x2="3.01" y1="18" y2="18" />
  </>
)
const IcoKey = () => (
  <>
    <path d="m15.5 7.5 3 3L22 7l-3-3" />
    <path d="m21 2-9.6 9.6" />
    <circle cx="7.5" cy="15.5" r="5.5" />
  </>
)
const IcoBell = () => (
  <>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </>
)
const IcoBanknote = () => (
  <>
    <rect width="20" height="12" x="2" y="6" rx="2" ry="2" />
    <circle cx="12" cy="12" r="2" />
    <path d="M6 12h.01M18 12h.01" />
  </>
)
const IcoCalculator = () => (
  <>
    <rect width="16" height="20" x="4" y="2" rx="2" />
    <line x1="8" x2="16" y1="6" y2="6" />
    <line x1="16" x2="16" y1="14" y2="18" />
    <path d="M16 10h.01" />
    <path d="M12 10h.01" />
    <path d="M8 10h.01" />
    <path d="M12 14h.01" />
    <path d="M8 14h.01" />
    <path d="M12 18h.01" />
    <path d="M8 18h.01" />
  </>
)

/** تبويبات المالك: المفتاح، التسمية، الأيقونة — تُستخدم في القائمة الجانبية وشريط الهاتف */
const OWNER_TABS: [OwnerTab, string, ReactNode][] = [
  ['overview', 'نظرة عامة', (<AdminSvg><IcoChart /></AdminSvg>)],
  ['products', 'المنتجات', (<AdminSvg><IcoBag /></AdminSvg>)],
  ['categories', 'التصنيفات', (<AdminSvg><IcoFolder /></AdminSvg>)],
  ['announcements', 'الإعلانات', (<AdminSvg><IcoMegaphone /></AdminSvg>)],
  ['settings', 'الإعدادات', (<AdminSvg><IcoGear /></AdminSvg>)],
  ['orders', 'الطلبات', (<AdminSvg><IcoReceipt /></AdminSvg>)],
  ['merchants', 'التجار', (<AdminSvg><IcoStore /></AdminSvg>)],
  ['payment-methods', 'طرق الدفع', (<AdminSvg><IcoCard /></AdminSvg>)],
  ['wallets', 'المحافظ', (<AdminSvg><IcoCard /></AdminSvg>)],
  ['topup-codes', 'أكواد الشحن', (<AdminSvg><IcoTicket /></AdminSvg>)],
  ['discounts', 'أكواد الخصم', (<AdminSvg><IcoTag /></AdminSvg>)],
  ['customers', 'العملاء', (<AdminSvg><IcoUsers /></AdminSvg>)],
  ['reviews', 'التقييمات', (<AdminSvg><IcoStar /></AdminSvg>)],
  ['reports', 'التقارير', (<AdminSvg><IcoTrending /></AdminSvg>)],
  ['log', 'سجل النشاط', (<AdminSvg><IcoList /></AdminSvg>)],
  ['code', 'تغيير الرمز', (<AdminSvg><IcoKey /></AdminSvg>)],
]

interface RpcResult {
  ok: boolean
  token?: string | null
  merchant_id?: string | null
  merchant_name?: string | null
  id?: string | null
  codes?: string[] | null
  error?: string | null
  locked_until?: string | null
  code_set?: boolean
  customers?: CustomerRow[] | null
}

interface DiscountCode {
  id: string
  code: string
  type: 'percent' | 'fixed'
  value: number
  minOrderUsd: number | null
  expiresAt: string | null
  maxUses: number | null
  usesCount: number
  active: boolean
  createdAt: string
}

interface RateHistoryEntry {
  id: string
  oldRate: number | null
  newRate: number | null
  changedBy: string
  createdAt: string
}

/** تقييم منتج وارد من الزبائن — يظهر في المتجر فقط بعد الاعتماد */
interface ReviewRow {
  id: string
  productId: string
  userId: string
  rating: number
  comment: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
}

/** سطر من سجل نشاط التجار (حفظ منتج / تغيير سعر …) */
interface MerchantActivityRow {
  id: string
  merchantId: string
  action: string
  details: string
  createdAt: string
}

interface CustomerRow {
  id: string
  name: string
  phone: string
  email: string | null
  createdAt: string
  balanceUsd: number
  ordersCount: number
  totalSpentUsd: number
}

interface Topup {
  id: string
  userId: string
  amountUsd: number
  method: string
  reference: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
  reviewedAt: string | null
  userName: string
  userPhone: string
}

interface WalletUser {
  userId: string
  balanceUsd: number
  updatedAt: string
  userName: string
  userPhone: string
}

interface TopupCode {
  id: string
  code: string
  amountUsd: number
  status: 'unused' | 'used' | 'revoked'
  usedBy: string | null
  usedAt: string | null
  createdAt: string
  userName: string
  userPhone: string
}

async function callRpc(
  fn: string,
  args: Record<string, string>,
  client?: SupabaseClient | null,
): Promise<RpcResult> {
  const c = client ?? supabase
  if (!c) return { ok: false, error: 'Supabase غير مضبوطة' }
  const { data, error } = await c.rpc(fn, args)
  if (error) return { ok: false, error: error.message }
  return (data as RpcResult) ?? { ok: false, error: 'لا يوجد رد' }
}

const emptyProduct = (): Partial<Product> => ({
  slug: '',
  nameAr: '',
  nameEn: '',
  category: '',
  catLabel: '',
  brand: '',
  description: '',
  priceKind: 'exact',
  priceUsd: null,
  priceNote: '',
  priceTag: '',
  imageUrl: '',
  markLetter: '',
  visible: true,
  featured: false,
  sortOrder: 0,
  waMessage: '',
  ownerId: null,
})

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

function mapProductRow(r: Record<string, unknown>): Product {
  return {
    id: String(r.id),
    slug: String(r.slug),
    nameAr: String(r.name_ar),
    nameEn: (r.name_en as string | null) ?? null,
    category: String(r.category),
    catLabel: (r.cat_label as string | null) ?? null,
    // آمن عند غياب العمود لايف (قبل تطبيق ترحيل brand)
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

/** علامة الدرع — شعار «مركز تحكم الرواد» (SVG مضمّن، بلا صور) */
const SHIELD_SVG = (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
    <path d="M12 2l8 3v6c0 5-3.5 9.3-8 11-4.5-1.7-8-6-8-11V5l8-3z" fill="currentColor" opacity="0.22" />
    <path d="M12 2l8 3v6c0 5-3.5 9.3-8 11-4.5-1.7-8-6-8-11V5l8-3z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M8.5 12l2.5 2.5 4.5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

/** عرض «من غيّر السعر» في سجل الأسعار: 'owner' → المالك، 'merchant:الاسم' → تاجر: الاسم */
const rateChangedByLabel = (v: string) =>
  v === 'owner' ? 'المالك' : v.startsWith('merchant:') ? `تاجر: ${v.slice('merchant:'.length) || '—'}` : v

export function Admin() {
  const [role, setRole] = useState<Role | null>(null)
  const [authed, setAuthed] = useState(false)
  const [merchant, setMerchant] = useState<MerchantSession | null>(null)
  const [mode, setMode] = useState<LoginMode>('owner')
  const [codeSet, setCodeSet] = useState<boolean | null>(null)
  const [locked, setLocked] = useState(false)
  const [code, setCode] = useState('')
  const [confirmCode, setConfirmCode] = useState('')
  const [newCode, setNewCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [ownerTab, setOwnerTab] = useState<OwnerTab>('overview')
  const [merchantTab, setMerchantTab] = useState<MerchantTab>('my-products')

  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [announcements, setAnnouncements] = useState<{ id: string; text: string; active: boolean; sortOrder: number }[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [log, setLog] = useState<AdminLogEntry[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [merchants, setMerchants] = useState<Merchant[]>([])
  const [topups, setTopups] = useState<Topup[]>([])
  const [walletUsers, setWalletUsers] = useState<WalletUser[]>([])
  const [topupCodes, setTopupCodes] = useState<TopupCode[]>([])
  const [genAmount, setGenAmount] = useState<number>(10)
  const [genCount, setGenCount] = useState<number>(10)
  const [loading, setLoading] = useState(false)

  // --- الميزات الجديدة: خصم، عملاء، تقارير، تنبيهات، سجل سعر الصرف ---
  const [discountCodes, setDiscountCodes] = useState<DiscountCode[]>([])
  const [editDiscount, setEditDiscount] = useState<Partial<DiscountCode> | null>(null)
  const [rateHistory, setRateHistory] = useState<RateHistoryEntry[]>([])
  const [customers, setCustomers] = useState<CustomerRow[]>([])
  const [customersError, setCustomersError] = useState('')
  const [customerQuery, setCustomerQuery] = useState('')
  // --- الميزات الجديدة: تقييمات، سجل نشاط التجار، تقرير التاجر ---
  const [reviews, setReviews] = useState<ReviewRow[]>([])
  const [reviewFilter, setReviewFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending')
  const [merchantActivity, setMerchantActivity] = useState<MerchantActivityRow[]>([])
  /** خريطة userId ← (الاسم، الهاتف) من profiles — لعرض أسماء أصحاب التقييمات */
  const [profileMap, setProfileMap] = useState<Map<string, { name: string; phone: string }>>(new Map())
  const [reportPeriod, setReportPeriod] = useState<'today' | '7d' | '30d' | 'all'>('7d')
  const [chartDays, setChartDays] = useState<7 | 30>(7)
  // جرّس الطلبات الجديدة: آخر وقت شوهدت فيه الطلبات (يُحفظ محلياً)
  const [lastSeen, setLastSeen] = useState<string | null>(() => {
    try {
      return localStorage.getItem('alruwad-admin-last-seen')
    } catch {
      return null
    }
  })
  const [bellOpen, setBellOpen] = useState(false)

  const [editProduct, setEditProduct] = useState<Partial<Product> | null>(null)
  const [editCat, setEditCat] = useState<{ key: string; name: string; blurb: string } | null>(null)
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([])
  const [editMethod, setEditMethod] = useState<Partial<PaymentMethod> | null>(null)
  const [newCatName, setNewCatName] = useState('')
  const [newCatBlurb, setNewCatBlurb] = useState('')
  /** نموذج إنشاء قسم جديد من واجهة التاجر (داخل نموذج المنتج) */
  const [showMerchantCatForm, setShowMerchantCatForm] = useState(false)
  const [newMerchantCatName, setNewMerchantCatName] = useState('')
  const [newMerchantCatBlurb, setNewMerchantCatBlurb] = useState('')
  const [newAnnText, setNewAnnText] = useState('')
  const [uploading, setUploading] = useState(false)

  const [newMerchantName, setNewMerchantName] = useState('')
  const [newMerchantPhone, setNewMerchantPhone] = useState('')
  const [newMerchantCode, setNewMerchantCode] = useState('')
  const [merchantCodeEdit, setMerchantCodeEdit] = useState<{ id: string; code: string } | null>(null)

  /** سعر الصرف في لوحة التاجر: القيمة الحالية + حقل التعديل */
  const [merchantRate, setMerchantRate] = useState<number | null>(null)
  const [merchantRateInput, setMerchantRateInput] = useState('')
  const [rateBusy, setRateBusy] = useState(false)

  /** العميل الحالي حسب الدور (مالك/تاجر) */
  const roleClient = useCallback((): SupabaseClient | null => {
    if (role === 'merchant') return merchantClient()
    return adminClient()
  }, [role])

  const checkStatus = useCallback(async () => {
    if (!supabaseConfigured || !supabase) return
    const { data } = await supabase.rpc('admin_status')
    const st = (data ?? {}) as { code_set?: boolean; locked?: boolean }
    setCodeSet(st.code_set ?? false)
    setLocked(st.locked ?? false)
    // التحقق من الجلسة خادمياً بدل الثقة بـ localStorage
    if (getAdminToken()) {
      const client = adminClient()
      if (client) {
        const { data: v } = await client.rpc('admin_session_valid')
        if ((v as { ok?: boolean } | null)?.ok) {
          setRole('owner')
          setAuthed(true)
          return
        }
      }
      setAdminToken(null)
    }
    const mSession = getMerchantSession()
    if (mSession) {
      const client = merchantClient()
      if (client) {
        const { data: v } = await client.rpc('merchant_session_valid')
        if ((v as { ok?: boolean } | null)?.ok) {
          setMerchant(mSession)
          setRole('merchant')
          setAuthed(true)
          return
        }
      }
      setMerchantSession(null)
    }
  }, [])

  useEffect(() => {
    void checkStatus()
  }, [checkStatus])

  const loadAll = useCallback(async () => {
    const client = adminClient()
    if (!client) return
    setLoading(true)
    try {
      const [p, c, a, s, l, o, m, t, w, pf, tc, dc, rh, rv, ma, pm] = await Promise.all([
        client.from('products').select('*').order('sort_order'),
        client.from('categories').select('*').order('sort_order'),
        client.from('announcements').select('*').order('sort_order'),
        client.from('settings').select('key, value'),
        client.from('admin_log').select('*').order('created_at', { ascending: false }).limit(50),
        client.from('orders').select('*').order('created_at', { ascending: false }).limit(100),
        client.from('merchants').select('*').order('created_at', { ascending: true }),
        client.from('wallet_topups').select('*').order('created_at', { ascending: false }).limit(100),
        client.from('wallets').select('*').order('updated_at', { ascending: false }).limit(200),
        client.from('profiles').select('*').limit(500),
        client.from('topup_codes').select('*').order('created_at', { ascending: false }).limit(200),
        client.from('discount_codes').select('*').order('created_at', { ascending: false }).limit(200),
        client.from('exchange_rate_history').select('*').order('created_at', { ascending: false }).limit(50),
        client.from('product_reviews').select('*').order('created_at', { ascending: false }).limit(200),
        client.from('merchant_activity_log').select('*').order('created_at', { ascending: false }).limit(100),
        client.from('payment_methods').select('*').order('sort_order'),
      ])
      // قائمة العملاء عبر دالة الأدمن (تقرأ البريد من auth.users خادمياً)
      const custRes = await callRpc('admin_list_customers', {}, client)
      if (custRes.ok && Array.isArray(custRes.customers)) {
        setCustomers(custRes.customers as CustomerRow[])
        setCustomersError('')
      } else if (custRes.error) {
        setCustomersError(custRes.error)
      }
      if (p.data) setProducts((p.data as Record<string, unknown>[]).map(mapProductRow))
      if (c.data) {
        setCategories(
          (c.data as Record<string, unknown>[]).map((r) => ({
            key: String(r.key),
            name: String(r.name),
            blurb: String(r.blurb ?? ''),
            sortOrder: Number(r.sort_order ?? 0),
          })),
        )
      }
      if (a.data) {
        setAnnouncements(
          (a.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            text: String(r.text),
            active: Boolean(r.active),
            sortOrder: Number(r.sort_order ?? 0),
          })),
        )
      }
      if (s.data) {
        const map = new Map((s.data as { key: string; value: string }[]).map((r) => [r.key, r.value]))
        const rate = map.get('exchange_rate')
        setSettings({
          exchangeRate: rate ? Number(rate) : null,
          whatsapp: map.get('whatsapp') ?? '',
          messengerId: map.get('messenger_id') ?? '',
          facebookUrl: map.get('facebook_url') ?? '',
        })
      }
      if (l.data) {
        setLog(
          (l.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            action: String(r.action),
            detail: (r.detail as string | null) ?? null,
            createdAt: String(r.created_at),
          })),
        )
      }
      if (o.data) setOrders((o.data as Record<string, unknown>[]).map(rowToOrder))
      if (pm.data) setPaymentMethods((pm.data as Record<string, unknown>[]).map(mapPaymentMethodRow))
      if (m.data) {
        setMerchants(
          (m.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            name: String(r.name),
            phone: (r.phone as string | null) ?? null,
            active: Boolean(r.active),
            createdAt: String(r.created_at),
          })),
        )
      }
      // المحافظ: ادمج الأسماء/الأرقام من profiles في JS عبر خريطة userId
      // (لا تضمين عبر PostgREST — المفاتيح الأجنبية تشير إلى auth.users وليس profiles)
      const profileMap = new Map<string, { name: string; phone: string }>()
      if (pf.data) {
        for (const r of pf.data as Record<string, unknown>[]) {
          profileMap.set(String(r.id), {
            name: String(r.name ?? ''),
            phone: String(r.phone ?? ''),
          })
        }
      }
      setProfileMap(profileMap)
      const profileName = (userId: string) => profileMap.get(userId)?.name || userId.slice(0, 8)
      const profilePhone = (userId: string) => profileMap.get(userId)?.phone ?? ''
      if (t.data) {
        setTopups(
          (t.data as Record<string, unknown>[]).map((r) => {
            const userId = String(r.user_id)
            return {
              id: String(r.id),
              userId,
              amountUsd: Number(r.amount_usd ?? 0),
              method: String(r.method ?? ''),
              reference: String(r.reference ?? ''),
              status: (r.status as Topup['status']) ?? 'pending',
              createdAt: String(r.created_at),
              reviewedAt: (r.reviewed_at as string | null) ?? null,
              userName: profileName(userId),
              userPhone: profilePhone(userId),
            }
          }),
        )
      }
      if (w.data) {
        setWalletUsers(
          (w.data as Record<string, unknown>[]).map((r) => {
            const userId = String(r.user_id)
            return {
              userId,
              balanceUsd: Number(r.balance_usd ?? 0),
              updatedAt: String(r.updated_at),
              userName: profileName(userId),
              userPhone: profilePhone(userId),
            }
          }),
        )
      }
      if (tc.data) {
        setTopupCodes(
          (tc.data as Record<string, unknown>[]).map((r) => {
            const usedBy = (r.used_by as string | null) ?? null
            return {
              id: String(r.id),
              code: String(r.code),
              amountUsd: Number(r.amount_usd ?? 0),
              status: (r.status as TopupCode['status']) ?? 'unused',
              usedBy,
              usedAt: (r.used_at as string | null) ?? null,
              createdAt: String(r.created_at),
              userName: usedBy ? profileName(usedBy) : '',
              userPhone: usedBy ? profilePhone(usedBy) : '',
            }
          }),
        )
      }
      if (dc.data) {
        setDiscountCodes(
          (dc.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            code: String(r.code),
            type: (r.discount_type as DiscountCode['type']) ?? 'percent',
            value: Number(r.value ?? 0),
            minOrderUsd: (r.min_order_usd as number | null) ?? null,
            expiresAt: (r.expires_at as string | null) ?? null,
            maxUses: (r.max_uses as number | null) ?? null,
            usesCount: Number(r.uses_count ?? 0),
            active: Boolean(r.active),
            createdAt: String(r.created_at),
          })),
        )
      }
      if (rh.data) {
        setRateHistory(
          (rh.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            oldRate: (r.old_rate as number | null) ?? null,
            newRate: (r.new_rate as number | null) ?? null,
            changedBy: String(r.changed_by ?? 'owner'),
            createdAt: String(r.created_at),
          })),
        )
      }
      if (rv.data) {
        setReviews(
          (rv.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            productId: String(r.product_id),
            userId: String(r.user_id),
            rating: Number(r.rating ?? 0),
            comment: String(r.comment ?? ''),
            status: (String(r.status ?? 'pending') as ReviewRow['status']) ?? 'pending',
            createdAt: String(r.created_at),
          })),
        )
      }
      if (ma.data) {
        setMerchantActivity(
          (ma.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            merchantId: String(r.merchant_id),
            action: String(r.action ?? ''),
            details: String(r.details ?? ''),
            createdAt: String(r.created_at),
          })),
        )
      }
    } finally {
      setLoading(false)
    }
  }, [])

  const loadMerchant = useCallback(async () => {
    const client = merchantClient()
    if (!client) return
    setLoading(true)
    try {
      const [p, c, s, pm] = await Promise.all([
        client.from('products').select('*').order('sort_order'),
        client.from('categories').select('*').order('sort_order'),
        // سعر الصرف مقروء للجميع عبر سياسة «الإعدادات الآمنة» (المفتاح غير حساس)
        client.from('settings').select('value').eq('key', 'exchange_rate').maybeSingle(),
        // طرقه هو (ولو مخفية) + طرق المتجر الظاهرة — سياسات RLS تجمعهما
        client.from('payment_methods').select('*').order('sort_order'),
      ])
      if (p.data) setProducts((p.data as Record<string, unknown>[]).map(mapProductRow))
      if (c.data) {
        setCategories(
          (c.data as Record<string, unknown>[]).map((r) => ({
            key: String(r.key),
            name: String(r.name),
            blurb: String(r.blurb ?? ''),
            sortOrder: Number(r.sort_order ?? 0),
          })),
        )
      }
      if (s.data) {
        const rate = Number((s.data as { value: string }).value)
        if (Number.isFinite(rate)) {
          setMerchantRate(rate)
          setMerchantRateInput(String(rate))
        }
      }
      if (pm.data) setPaymentMethods((pm.data as Record<string, unknown>[]).map(mapPaymentMethodRow))
      const { data, error } = await client.rpc('merchant_orders')
      if (!error && data) {
        const res = data as { ok?: boolean; orders?: Record<string, unknown>[]; error?: string }
        if (res.ok && Array.isArray(res.orders)) setOrders(res.orders.map(rowToOrder))
        else if (res.error) setError(res.error)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  /** التاجر يغيّر سعر الصرف: تحقق محلي ثم RPC خادمي (التحقق النهائي في الدالة) */
  const saveMerchantRate = useCallback(async () => {
    const client = merchantClient()
    if (!client) return
    const value = Number(merchantRateInput)
    if (!merchantRateInput.trim() || !Number.isFinite(value) || value < 100 || value > 100000) {
      setError('سعر الصرف يجب أن يكون رقماً بين 100 و 100,000 جنيه للدولار')
      return
    }
    setRateBusy(true)
    setError('')
    try {
      const { data, error: e } = await client.rpc('merchant_set_exchange_rate', { p_rate: value })
      if (e) throw new Error(e.message)
      const res = data as { ok?: boolean; error?: string; new_rate?: number } | null
      if (!res?.ok) {
        setError(res?.error ?? 'تعذّر حفظ سعر الصرف')
        return
      }
      const nr = res.new_rate != null ? Number(res.new_rate) : value
      setMerchantRate(nr)
      setMerchantRateInput(String(nr))
      setNotice(`تم تحديث سعر الصرف إلى ${nr.toLocaleString('en-US')} جنيه للدولار — وسُجِّل التغيير باسمك في سجل الأسعار عند المالك`)
      void logMerchantActivity('تغيير سعر الصرف', `إلى ${nr.toLocaleString('en-US')} جنيه للدولار`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ سعر الصرف')
    } finally {
      setRateBusy(false)
    }
  }, [merchantRateInput])

  useEffect(() => {
    if (!authed) return
    if (role === 'owner') void loadAll()
    else if (role === 'merchant') void loadMerchant()
  }, [authed, role, loadAll, loadMerchant])

  /** تحديث خفيف للطلبات فقط (للجرّس) دون إعادة تحميل كل شيء */
  const refreshOrders = useCallback(async () => {
    const client = adminClient()
    if (!client) return
    const { data } = await client.from('orders').select('*').order('created_at', { ascending: false }).limit(100)
    if (data) setOrders((data as Record<string, unknown>[]).map(rowToOrder))
  }, [])

  // تحديث دوري للطلبات كل 30 ثانية أثناء فتح لوحة المالك (لجرّس الطلبات الجديدة)
  useEffect(() => {
    if (!authed || role !== 'owner') return
    const t = setInterval(() => void refreshOrders(), 30000)
    return () => clearInterval(t)
  }, [authed, role, refreshOrders])

  /** عدد الطلبات الجديدة منذ آخر مرة شاهدها المالك */
  const newOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'new' && (!lastSeen || o.createdAt > lastSeen)).length,
    [orders, lastSeen],
  )

  const markAllSeen = useCallback(() => {
    const now = new Date().toISOString()
    setLastSeen(now)
    try {
      localStorage.setItem('alruwad-admin-last-seen', now)
    } catch {
      /* تجاهل */
    }
  }, [])

  // عند فتح تبويب الطلبات تُعتبر كل الطلبات الجديدة مقروءة
  useEffect(() => {
    if (ownerTab === 'orders' && newOrdersCount > 0) markAllSeen()
  }, [ownerTab, newOrdersCount, markAllSeen])

  const logAction = useCallback(async (action: string, detail: string) => {
    const client = adminClient()
    if (!client) return
    await client.from('admin_log').insert({ action, detail })
  }, [])

  /** تسجيل نشاط التاجر خادمياً عبر RPC (صامت عند الفشل — لا يكسر الإجراء الأصلي) */
  const logMerchantActivity = useCallback(async (action: string, details: string) => {
    const client = merchantClient()
    if (!client) return
    try {
      await client.rpc('log_merchant_activity', { p_action: action, p_details: details })
    } catch {
      /* تجاهل — السجل ثانوي */
    }
  }, [])

  const handleLogin = async () => {
    setBusy(true)
    setError('')
    try {
      if (mode === 'merchant') {
        const res = await callRpc('verify_merchant_code', { p_code: code })
        if (!res.ok || !res.token || !res.merchant_id) {
          setError(res.error ?? 'رمز التاجر غير صحيح')
          return
        }
        const session: MerchantSession = {
          token: res.token,
          id: res.merchant_id,
          name: res.merchant_name ?? '',
        }
        setMerchantSession(session)
        setMerchant(session)
        setRole('merchant')
        setAuthed(true)
        setCode('')
        return
      }
      const res = codeSet
        ? await callRpc('verify_admin_code', { p_code: code })
        : await callRpc('set_admin_code', { p_code: code })
      if (!res.ok || !res.token) {
        setError(res.error ?? 'رمز غير صحيح')
        return
      }
      setAdminToken(res.token)
      setRole('owner')
      setAuthed(true)
      setCode('')
      setConfirmCode('')
      if (!codeSet) setCodeSet(true)
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    try {
      if (role === 'merchant') {
        const s = getMerchantSession()
        if (s) await callRpc('merchant_logout', { p_token: s.token })
        setMerchantSession(null)
        setMerchant(null)
      } else {
        const t = getAdminToken()
        if (t) await callRpc('admin_logout', { p_token: t })
        setAdminToken(null)
      }
    } finally {
      setRole(null)
      setAuthed(false)
    }
  }

  const stats = useMemo(() => {
    const perCat = new Map<string, number>()
    for (const p of products) perCat.set(p.category, (perCat.get(p.category) ?? 0) + 1)
    return {
      total: products.length,
      visible: products.filter((p) => p.visible).length,
      hidden: products.filter((p) => !p.visible).length,
      featured: products.filter((p) => p.featured).length,
      priced: products.filter((p) => p.priceUsd != null).length,
      perCategory: perCat,
    }
  }, [products])

  /** منتجات التاجر الحالي فقط (التاجر لا يرى منتجات غيره في لوحته) */
  const myProducts = useMemo(
    () => (role === 'merchant' && merchant ? products.filter((p) => p.ownerId === merchant.id) : products),
    [products, role, merchant],
  )

  const merchantName = useCallback(
    (ownerId: string | null | undefined) => {
      if (!ownerId) return 'المتجر'
      return merchants.find((m) => m.id === ownerId)?.name ?? 'تاجر محذوف'
    },
    [merchants],
  )

  // ---------- التقارير والمبيعات (تُحسب من الطلبات المحمّلة — آخر 100 طلب) ----------
  const reportOrders = useMemo(() => {
    const now = Date.now()
    const start =
      reportPeriod === 'today'
        ? new Date(new Date().toDateString()).getTime()
        : reportPeriod === '7d'
          ? now - 7 * 24 * 3600 * 1000
          : reportPeriod === '30d'
            ? now - 30 * 24 * 3600 * 1000
            : 0
    return orders.filter((o) => new Date(o.createdAt).getTime() >= start)
  }, [orders, reportPeriod])

  const reportStats = useMemo(() => {
    const valid = reportOrders.filter((o) => o.status !== 'cancelled')
    const revenue = valid.reduce((n, o) => n + o.totalUsd, 0)
    const discount = valid.reduce((n, o) => n + (o.discountUsd ?? 0), 0)
    return {
      revenue,
      count: valid.length,
      cancelled: reportOrders.length - valid.length,
      avg: valid.length ? revenue / valid.length : 0,
      discount,
    }
  }, [reportOrders])

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number }>()
    for (const o of reportOrders) {
      if (o.status === 'cancelled') continue
      for (const it of o.items) {
        const e = map.get(it.name) ?? { name: it.name, qty: 0, revenue: 0 }
        e.qty += it.qty
        e.revenue += (it.price_usd ?? 0) * it.qty
        map.set(it.name, e)
      }
    }
    return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, 10)
  }, [reportOrders])

  const topMerchants = useMemo(() => {
    const prodById = new Map(products.map((p) => [p.id, p]))
    const map = new Map<string, { name: string; revenue: number; orders: number }>()
    for (const o of reportOrders) {
      if (o.status === 'cancelled') continue
      const seen = new Set<string>()
      for (const it of o.items) {
        const ownerId = prodById.get(it.product_id)?.ownerId ?? null
        const key = ownerId ?? 'store'
        const e = map.get(key) ?? { name: ownerId ? merchantName(ownerId) : 'المتجر', revenue: 0, orders: 0 }
        e.revenue += (it.price_usd ?? 0) * it.qty
        if (!seen.has(key)) {
          e.orders += 1
          seen.add(key)
        }
        map.set(key, e)
      }
    }
    return [...map.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10)
  }, [reportOrders, products, merchantName])

  /** ملخص كل تاجر (لتبويب التجار عند المالك): إيراده وعدد طلباته — من بنود طلباته غير الملغاة */
  const merchantStats = useMemo(() => {
    const prodById = new Map(products.map((p) => [p.id, p]))
    const map = new Map<string, { revenue: number; orders: number }>()
    for (const o of orders) {
      if (o.status === 'cancelled') continue
      const seen = new Set<string>()
      for (const it of o.items) {
        const ownerId = prodById.get(it.product_id)?.ownerId ?? null
        if (!ownerId) continue
        const e = map.get(ownerId) ?? { revenue: 0, orders: 0 }
        e.revenue += (it.price_usd ?? 0) * it.qty
        if (!seen.has(ownerId)) {
          e.orders += 1
          seen.add(ownerId)
        }
        map.set(ownerId, e)
      }
    }
    return map
  }, [orders, products])

  /** تقرير التاجر الحالي («تقريري»): إيراده من بنوده + عدد طلباته + أكثر منتجاته مبيعاً */
  const myReport = useMemo(() => {
    const myIds = new Set(myProducts.map((p) => p.id))
    let revenue = 0
    const orderIds = new Set<string>()
    const byProduct = new Map<string, { name: string; qty: number; revenue: number }>()
    for (const o of orders) {
      if (o.status === 'cancelled') continue
      let mine = false
      for (const it of o.items) {
        if (!myIds.has(it.product_id)) continue
        mine = true
        revenue += (it.price_usd ?? 0) * it.qty
        const e = byProduct.get(it.product_id) ?? { name: it.name, qty: 0, revenue: 0 }
        e.qty += it.qty
        e.revenue += (it.price_usd ?? 0) * it.qty
        byProduct.set(it.product_id, e)
      }
      if (mine) orderIds.add(o.id)
    }
    return {
      revenue,
      ordersCount: orderIds.size,
      top: [...byProduct.values()].sort((a, b) => b.qty - a.qty).slice(0, 10),
    }
  }, [orders, myProducts])

  /** اعتماد/رفض تقييم — يظهر المعتمد فقط في صفحة المنتج بالمتجر */
  const reviewDecision = async (id: string, status: 'approved' | 'rejected') => {
    const client = adminClient()
    if (!client) return
    const { error: e } = await client.from('product_reviews').update({ status }).eq('id', id)
    if (e) {
      setError(e.message)
      return
    }
    await logAction(status === 'approved' ? 'اعتماد تقييم' : 'رفض تقييم', id.slice(0, 8))
    setNotice(status === 'approved' ? 'تم اعتماد التقييم — سيظهر الآن في المتجر' : 'تم رفض التقييم')
    await loadAll()
  }

  /** رسم بياني بسيط: إيراد وعدد طلبات كل يوم لآخر N يوم */
  const chartData = useMemo(() => {
    const days: { label: string; revenue: number; count: number }[] = []
    const now = new Date()
    for (let i = chartDays - 1; i >= 0; i--) {
      const d = new Date(now)
      d.setDate(now.getDate() - i)
      const key = d.toDateString()
      const dayOrders = orders.filter(
        (o) => o.status !== 'cancelled' && new Date(o.createdAt).toDateString() === key,
      )
      days.push({
        label: d.toLocaleDateString('ar', { day: 'numeric', month: 'numeric' }),
        revenue: dayOrders.reduce((n, o) => n + o.totalUsd, 0),
        count: dayOrders.length,
      })
    }
    return days
  }, [orders, chartDays])

  /** إيراد اليوم وآخر 7 أيام لبطاقات النظرة العامة */
  const todayRevenue = useMemo(() => {
    const key = new Date().toDateString()
    return orders
      .filter((o) => o.status !== 'cancelled' && new Date(o.createdAt).toDateString() === key)
      .reduce((n, o) => n + o.totalUsd, 0)
  }, [orders])
  const weekRevenue = useMemo(() => {
    const start = Date.now() - 7 * 24 * 3600 * 1000
    return orders
      .filter((o) => o.status !== 'cancelled' && new Date(o.createdAt).getTime() >= start)
      .reduce((n, o) => n + o.totalUsd, 0)
  }, [orders])

  /** التنبيهات الذكية في «نظرة عامة» */
  const alerts = useMemo(() => {
    const now = Date.now()
    const list: { text: string; tab: OwnerTab }[] = []
    const staleNew = orders.filter(
      (o) => o.status === 'new' && now - new Date(o.createdAt).getTime() > 24 * 3600 * 1000,
    )
    if (staleNew.length > 0)
      list.push({ text: `${staleNew.length} طلب جديد متأخر أكثر من 24 ساعة`, tab: 'orders' })
    const noPrice = products.filter(
      (p) => p.priceUsd == null && p.priceKind !== 'exact' && !p.priceNote.trim() && !(p.priceTag ?? '').trim(),
    )
    if (noPrice.length > 0)
      list.push({ text: `${noPrice.length} منتج بلا سعر ولا تفاصيل سعرية`, tab: 'products' })
    const noImage = products.filter((p) => !p.imageUrl)
    if (noImage.length > 0) list.push({ text: `${noImage.length} منتج بلا صورة`, tab: 'products' })
    const expiredCodes = discountCodes.filter(
      (c) => c.active && c.expiresAt && new Date(c.expiresAt).getTime() < now,
    )
    if (expiredCodes.length > 0)
      list.push({ text: `${expiredCodes.length} كود خصم منتهي الصلاحية ما زال نشطاً`, tab: 'discounts' })
    const staleTopups = topups.filter(
      (t) => t.status === 'pending' && now - new Date(t.createdAt).getTime() > 48 * 3600 * 1000,
    )
    if (staleTopups.length > 0)
      list.push({ text: `${staleTopups.length} طلب شحن محفظة معلق أكثر من 48 ساعة`, tab: 'wallets' })
    return list
  }, [orders, products, discountCodes, topups])

  /** تصدير التقرير المعروض كملف CSV */
  const exportReportCsv = () => {
    const rate = settings?.exchangeRate ?? null
    const rows: string[][] = [
      ['تقرير مبيعات الرواد شوب'],
      ['الفترة', reportPeriod === 'today' ? 'اليوم' : reportPeriod === '7d' ? 'آخر 7 أيام' : reportPeriod === '30d' ? 'آخر 30 يوم' : 'كل الوقت'],
      ['الإيراد (دولار)', reportStats.revenue.toFixed(2)],
      ['الإيراد (جنيه)', rate ? String(Math.round(reportStats.revenue * rate)) : '—'],
      ['عدد الطلبات', String(reportStats.count)],
      ['طلبات ملغاة', String(reportStats.cancelled)],
      ['متوسط الطلب (دولار)', reportStats.avg.toFixed(2)],
      ['إجمالي الخصومات (دولار)', reportStats.discount.toFixed(2)],
      [],
      ['أكثر المنتجات مبيعاً'],
      ['المنتج', 'الكمية', 'الإيراد (دولار)'],
      ...topProducts.map((p) => [p.name, String(p.qty), p.revenue.toFixed(2)]),
      [],
      ['أكثر التجار مبيعاً'],
      ['التاجر', 'عدد الطلبات', 'الإيراد (دولار)'],
      ...topMerchants.map((m) => [m.name, String(m.orders), m.revenue.toFixed(2)]),
    ]
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `sales-report-${reportPeriod}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const saveProduct = async () => {
    const client = roleClient()
    if (!client || !editProduct) return
    setBusy(true)
    setError('')
    try {
      const row = {
        slug: (editProduct.slug ?? '').trim(),
        name_ar: (editProduct.nameAr ?? '').trim(),
        name_en: (editProduct.nameEn ?? '').trim() || null,
        category: editProduct.category ?? categories[0]?.key ?? 'other',
        cat_label: (editProduct.catLabel ?? '').trim() || null,
        brand: (editProduct.brand ?? '').trim() || null,
        description: editProduct.description ?? '',
        price_kind: editProduct.priceKind ?? 'exact',
        price_usd: editProduct.priceUsd ?? null,
        price_note: editProduct.priceNote ?? '',
        price_tag: (editProduct.priceTag ?? '').trim() || null,
        image_url: (editProduct.imageUrl ?? '').trim() || null,
        mark_class: 'generic',
        mark_letter: (editProduct.markLetter ?? '').trim() || null,
        visible: editProduct.visible ?? true,
        featured: editProduct.featured ?? false,
        sort_order: editProduct.sortOrder ?? 0,
        wa_message: editProduct.waMessage ?? '',
        // التاجر يملك منتجاته دائماً؛ المالك يختار من القائمة
        owner_id: role === 'merchant' ? merchant?.id ?? null : (editProduct.ownerId ?? null),
      }
      if (!row.slug || !row.name_ar) {
        setError('اسم المنتج والـ slug مطلوبان')
        return
      }
      const upsertRow = async (r: Record<string, unknown>) => {
        if (editProduct.id) {
          const { error: e } = await client.from('products').update(r).eq('id', editProduct.id)
          if (e) throw new Error(e.message)
        } else {
          const { error: e } = await client.from('products').insert(r)
          if (e) throw new Error(e.message)
        }
      }
      let brandDeferred = false
      try {
        await upsertRow(row)
      } catch (e) {
        // تحمّل غياب عمود brand لايف (قبل تطبيق الترحيل): أعد الحفظ بدونه
        if (e instanceof Error && /brand/i.test(e.message)) {
          const rowNoBrand = { ...row } as Record<string, unknown>
          delete rowNoBrand.brand
          await upsertRow(rowNoBrand)
          brandDeferred = true
        } else {
          throw e
        }
      }
      if (editProduct.id) {
        if (role === 'owner') await logAction('تعديل منتج', row.name_ar)
        else void logMerchantActivity('تعديل منتج', row.name_ar)
      } else {
        if (role === 'owner') await logAction('إضافة منتج', row.name_ar)
        else void logMerchantActivity('إضافة منتج', row.name_ar)
      }
      setEditProduct(null)
      setNotice(brandDeferred ? 'تم حفظ المنتج — حقل العلامة سيُحفظ بعد تطبيق ترحيل قاعدة البيانات' : 'تم حفظ المنتج')
      if (role === 'owner') await loadAll()
      else await loadMerchant()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حدث خطأ')
    } finally {
      setBusy(false)
    }
  }

  const deleteProduct = async (p: Product) => {
    const client = roleClient()
    if (!client) return
    if (!confirm(`حذف المنتج «${p.nameAr}» نهائياً؟`)) return
    await client.from('products').delete().eq('id', p.id)
    if (role === 'owner') await logAction('حذف منتج', p.nameAr)
    else void logMerchantActivity('حذف منتج', p.nameAr)
    if (role === 'owner') await loadAll()
    else await loadMerchant()
  }

  const toggleVisibility = async (p: Product) => {
    const client = roleClient()
    if (!client) return
    await client.from('products').update({ visible: !p.visible }).eq('id', p.id)
    if (role === 'owner') await logAction(p.visible ? 'إخفاء منتج' : 'إظهار منتج', p.nameAr)
    else void logMerchantActivity(p.visible ? 'إخفاء منتج' : 'إظهار منتج', p.nameAr)
    if (role === 'owner') await loadAll()
    else await loadMerchant()
  }

  const toggleFeatured = async (p: Product) => {
    const client = roleClient()
    if (!client) return
    await client.from('products').update({ featured: !p.featured }).eq('id', p.id)
    if (role === 'owner') await logAction(p.featured ? 'إلغاء تمييز منتج' : 'تمييز منتج', p.nameAr)
    else void logMerchantActivity(p.featured ? 'إلغاء تمييز منتج' : 'تمييز منتج', p.nameAr)
    if (role === 'owner') await loadAll()
    else await loadMerchant()
  }

  const uploadImage = async (file: File) => {
    const client = roleClient()
    if (!client || !editProduct) return
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setError('صيغة الصورة غير مدعومة — استخدم JPG أو PNG أو WebP فقط')
      return
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('حجم الصورة كبير — الحد الأقصى 2 ميغابايت')
      return
    }
    setUploading(true)
    try {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
      const path = `${crypto.randomUUID()}.${ext}`
      const { error: e } = await client.storage.from('product-images').upload(path, file, {
        cacheControl: '3600',
        contentType: file.type,
        upsert: false,
      })
      if (e) throw new Error(e.message)
      const { data } = client.storage.from('product-images').getPublicUrl(path)
      setEditProduct({ ...editProduct, imageUrl: data.publicUrl })
      setNotice('تم رفع الصورة — احفظ المنتج لتأكيدها')
    } catch (e) {
      setError(
        'تعذّر رفع الصورة مباشرةً — يمكنك لصق رابط صورة في الحقل أعلاه. ' +
          (e instanceof Error ? e.message : ''),
      )
    } finally {
      setUploading(false)
    }
  }

  const createCategory = async () => {
    const client = adminClient()
    if (!client) return
    const name = newCatName.trim()
    if (!name) return
    const key = `cat-${Date.now().toString(36)}`
    const { error: e } = await client
      .from('categories')
      .insert({ key, name, blurb: newCatBlurb.trim(), sort_order: categories.length * 10 })
    if (e) {
      setError(e.message)
      return
    }
    await logAction('إضافة تصنيف', name)
    setNewCatName('')
    setNewCatBlurb('')
    await loadAll()
  }

  /** التاجر ينشئ تصنيفاً جديداً من نموذج المنتج (إدخال فقط — التعديل والحذف للمالك).
      يعتمد على سياسة «merchant insert categories» من ترحيل 2026-12-02؛
      القسم الجديد يظهر فوراً في المتجر (قراءة عامة) وفي تبويب أقسام الأدمن. */
  const createMerchantCategory = async () => {
    const client = roleClient()
    if (!client) return
    const name = newMerchantCatName.trim()
    if (!name) return
    const key = `cat-${Date.now().toString(36)}`
    setBusy(true)
    setError('')
    try {
      const { error: e } = await client
        .from('categories')
        .insert({ key, name, blurb: newMerchantCatBlurb.trim(), sort_order: categories.length * 10 })
      if (e) throw new Error(e.message)
      void logMerchantActivity('إضافة تصنيف', name)
      setNewMerchantCatName('')
      setNewMerchantCatBlurb('')
      setShowMerchantCatForm(false)
      await loadMerchant()
      if (editProduct) setEditProduct({ ...editProduct, category: key })
      setNotice('تم إنشاء التصنيف — صار مختاراً لمنتجك')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر إنشاء التصنيف')
    } finally {
      setBusy(false)
    }
  }

  const renameCategory = async () => {
    const client = adminClient()
    if (!client || !editCat) return
    const { error: e } = await client
      .from('categories')
      .update({ name: editCat.name.trim(), blurb: editCat.blurb.trim() })
      .eq('key', editCat.key)
    if (e) {
      setError(e.message)
      return
    }
    await logAction('تعديل تصنيف', editCat.name)
    setEditCat(null)
    await loadAll()
  }

  const deleteCategory = async (key: string, name: string, force: boolean) => {
    const client = adminClient()
    if (!client) return
    const linked = products.filter((p) => p.category === key).length
    if (linked > 0 && !force) {
      if (!confirm(`التصنيف «${name}» مرتبط بـ ${linked} منتج. حذف قسري سيترك المنتجات بدون تصنيف ظاهر. هل أنت متأكد؟`)) return
    } else if (!confirm(`حذف التصنيف «${name}»؟`)) return
    const { error: e } = await client.from('categories').delete().eq('key', key)
    if (e) {
      setError(e.message)
      return
    }
    await logAction('حذف تصنيف', name)
    await loadAll()
  }

  const emptyMethod = (ownerId: string | null): Partial<PaymentMethod> => ({
    ownerId,
    name: '',
    accountNumber: '',
    accountName: '',
    instructions: '',
    visible: true,
    sortOrder: 0,
  })

  /** حفظ طريقة دفع (جديدة أو تعديل): المالك يحدد owner_id (null = طرق
      المتجر، أو معرّف تاجر)؛ التاجر يحفظ طرقه فقط — يُفرض owner_id = معرّفه. */
  const savePaymentMethod = async (asMerchant: boolean) => {
    const client = asMerchant ? merchantClient() : adminClient()
    if (!client || !editMethod) return
    const name = (editMethod.name ?? '').trim()
    const accountNumber = (editMethod.accountNumber ?? '').trim()
    if (!name || !accountNumber) {
      setError('اسم الطريقة ورقم الحساب مطلوبان')
      return
    }
    const ownerId = asMerchant ? merchant?.id ?? null : editMethod.ownerId ?? null
    const row = {
      owner_id: ownerId,
      name,
      account_number: accountNumber,
      account_name: (editMethod.accountName ?? '').trim(),
      instructions: (editMethod.instructions ?? '').trim(),
      visible: editMethod.visible ?? true,
      sort_order: editMethod.sortOrder ?? 0,
    }
    setBusy(true)
    setError('')
    try {
      const { error: e } = editMethod.id
        ? await client.from('payment_methods').update(row).eq('id', editMethod.id)
        : await client.from('payment_methods').insert(row)
      if (e) throw new Error(e.message)
      if (asMerchant) void logMerchantActivity(editMethod.id ? 'تعديل طريقة دفع' : 'إضافة طريقة دفع', name)
      else await logAction(editMethod.id ? 'تعديل طريقة دفع' : 'إضافة طريقة دفع', name)
      setEditMethod(null)
      setNotice('تم حفظ طريقة الدفع')
      if (asMerchant) await loadMerchant()
      else await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ طريقة الدفع')
    } finally {
      setBusy(false)
    }
  }

  const deletePaymentMethod = async (m: PaymentMethod, asMerchant: boolean) => {
    const client = asMerchant ? merchantClient() : adminClient()
    if (!client) return
    if (!confirm(`حذف طريقة الدفع «${m.name}» (${m.accountNumber}) نهائياً؟`)) return
    const { error: e } = await client.from('payment_methods').delete().eq('id', m.id)
    if (e) {
      setError(e.message)
      return
    }
    if (asMerchant) void logMerchantActivity('حذف طريقة دفع', m.name)
    else await logAction('حذف طريقة دفع', m.name)
    if (asMerchant) await loadMerchant()
    else await loadAll()
  }

  const toggleMethodVisible = async (m: PaymentMethod, asMerchant: boolean) => {
    const client = asMerchant ? merchantClient() : adminClient()
    if (!client) return
    await client.from('payment_methods').update({ visible: !m.visible }).eq('id', m.id)
    if (asMerchant) await loadMerchant()
    else await loadAll()
  }

  const saveSettings = async () => {
    const client = adminClient()
    if (!client || !settings) return
    setBusy(true)
    try {
      const rows = [
        { key: 'exchange_rate', value: settings.exchangeRate != null ? String(settings.exchangeRate) : '' },
        { key: 'whatsapp', value: settings.whatsapp },
        { key: 'messenger_id', value: settings.messengerId },
        { key: 'facebook_url', value: settings.facebookUrl },
      ]
      for (const r of rows) {
        const { error: e } = await client
          .from('settings')
          .upsert({ key: r.key, value: r.value }, { onConflict: 'key' })
        if (e) throw new Error(e.message)
      }
      await logAction('تعديل الإعدادات', `سعر الصرف: ${settings.exchangeRate ?? '—'}`)
      setNotice('تم حفظ الإعدادات')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حدث خطأ')
    } finally {
      setBusy(false)
    }
  }

  const saveAnnouncement = async (text: string) => {
    const client = adminClient()
    if (!client || !text.trim()) return
    const { error: e } = await client
      .from('announcements')
      .insert({ text: text.trim(), active: true, sort_order: announcements.length * 10 })
    if (e) {
      setError(e.message)
      return
    }
    await logAction('إضافة إعلان', text.trim().slice(0, 60))
    setNewAnnText('')
    await loadAll()
  }

  const toggleAnnouncement = async (id: string, active: boolean) => {
    const client = adminClient()
    if (!client) return
    await client.from('announcements').update({ active: !active }).eq('id', id)
    await loadAll()
  }

  const deleteAnnouncement = async (id: string) => {
    const client = adminClient()
    if (!client) return
    if (!confirm('حذف هذا الإعلان؟')) return
    await client.from('announcements').delete().eq('id', id)
    await loadAll()
  }

  const changeCode = async () => {
    const client = adminClient()
    if (!client) return
    setBusy(true)
    setError('')
    try {
      // تغيير الرمز يتطلب جلسة أدمن صالحة (يُرسل التوكن في الترويسة)
      const { data, error: e } = await client.rpc('change_admin_code', { p_current: code, p_new: newCode })
      if (e) {
        setError(e.message)
        return
      }
      const res = (data ?? {}) as RpcResult
      if (!res.ok) {
        setError(res.error ?? 'تعذر تغيير الرمز')
        return
      }
      // كل الجلسات أُبطلت خادمياً — يجب تسجيل الدخول من جديد بالرمز الجديد
      setAdminToken(null)
      setRole(null)
      setAuthed(false)
      setCode('')
      setNewCode('')
      setNotice('تم تغيير رمز الأدمن — سجّل الدخول بالرمز الجديد')
    } finally {
      setBusy(false)
    }
  }

  const setOrderStatus = async (orderId: string, status: OrderStatus) => {
    const client = roleClient()
    if (!client) return
    setError('')
    const { data, error: e } = await client.rpc('update_order_status', { p_order: orderId, p_status: status })
    if (e) {
      setError(e.message)
      return
    }
    const res = (data ?? {}) as RpcResult
    if (!res.ok) {
      setError(res.error ?? 'تعذر تحديث حالة الطلب')
      return
    }
    setNotice('تم تحديث حالة الطلب')
    if (role === 'owner') await loadAll()
    else await loadMerchant()
  }

  const reviewTopup = async (id: string, approve: boolean) => {
    const client = adminClient()
    if (!client) return
    setError('')
    const res = await callRpc(approve ? 'approve_topup' : 'reject_topup', { p_id: id }, client)
    if (!res.ok) {
      setError(res.error ?? 'تعذر مراجعة الطلب')
      return
    }
    setNotice(approve ? 'تم قبول طلب الشحن' : 'تم رفض طلب الشحن')
    void loadAll()
  }

  const generateTopupCodes = async () => {
    const client = adminClient()
    if (!client) return
    if (!genAmount || genAmount <= 0 || !genCount || genCount < 1 || genCount > 100) {
      setError('أدخل مبلغاً أكبر من صفر وعدداً بين 1 و 100')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await callRpc(
        'generate_topup_codes',
        { p_amount: String(genAmount), p_count: String(genCount) },
        client,
      )
      if (!res.ok) {
        setError(res.error ?? 'تعذر توليد الأكواد')
        return
      }
      const codes = res.codes ?? []
      setNotice(
        codes.length > 0
          ? `تم توليد ${codes.length} كود بقيمة $${genAmount}: ${codes.join('، ')}`
          : 'تم توليد الأكواد',
      )
      await logAction('توليد أكواد شحن', `${codes.length} كود بقيمة $${genAmount}`)
      void loadAll()
    } finally {
      setBusy(false)
    }
  }

  const revokeTopupCode = async (id: string) => {
    const client = adminClient()
    if (!client) return
    setError('')
    const { error: e } = await client.from('topup_codes').update({ status: 'revoked' }).eq('id', id)
    if (e) {
      setError(e.message)
      return
    }
    setNotice('تم إلغاء الكود')
    void loadAll()
  }

  const deleteTopupCode = async (c: TopupCode) => {
    const client = adminClient()
    if (!client) return
    if (!confirm(`حذف الكود «${c.code}» نهائياً؟`)) return
    setError('')
    const { error: e } = await client.from('topup_codes').delete().eq('id', c.id)
    if (e) {
      setError(e.message)
      return
    }
    setNotice('تم حذف الكود')
    void loadAll()
  }

  const createMerchant = async () => {
    const client = adminClient()
    if (!client) return
    setBusy(true)
    setError('')
    try {
      const { data, error: e } = await client.rpc('create_merchant', {
        p_name: newMerchantName.trim(),
        p_phone: newMerchantPhone.trim(),
        p_code: newMerchantCode,
      })
      if (e) {
        setError(e.message)
        return
      }
      const res = (data ?? {}) as RpcResult
      if (!res.ok) {
        setError(res.error ?? 'تعذر إضافة التاجر')
        return
      }
      await logAction('إضافة تاجر', newMerchantName.trim())
      setNewMerchantName('')
      setNewMerchantPhone('')
      setNewMerchantCode('')
      setNotice('تمت إضافة التاجر — أعطه رمزه ليدخل لوحته')
      await loadAll()
    } finally {
      setBusy(false)
    }
  }

  const toggleMerchantActive = async (m: Merchant) => {
    const client = adminClient()
    if (!client) return
    const { error: e } = await client.from('merchants').update({ active: !m.active }).eq('id', m.id)
    if (e) {
      setError(e.message)
      return
    }
    await logAction(m.active ? 'إيقاف تاجر' : 'تفعيل تاجر', m.name)
    await loadAll()
  }

  const deleteMerchant = async (m: Merchant) => {
    const client = adminClient()
    if (!client) return
    const owned = products.filter((p) => p.ownerId === m.id).length
    if (
      !confirm(
        owned > 0
          ? `حذف التاجر «${m.name}»؟ منتجاته (${owned}) ستصبح منتجات المتجر (بدون مالك).`
          : `حذف التاجر «${m.name}» نهائياً؟`,
      )
    )
      return
    const { error: e } = await client.from('merchants').delete().eq('id', m.id)
    if (e) {
      setError(e.message)
      return
    }
    await logAction('حذف تاجر', m.name)
    await loadAll()
  }

  const changeMerchantCode = async () => {
    const client = adminClient()
    if (!client || !merchantCodeEdit) return
    setBusy(true)
    setError('')
    try {
      const { data, error: e } = await client.rpc('change_merchant_code', {
        p_merchant: merchantCodeEdit.id,
        p_new: merchantCodeEdit.code,
      })
      if (e) {
        setError(e.message)
        return
      }
      const res = (data ?? {}) as RpcResult
      if (!res.ok) {
        setError(res.error ?? 'تعذر تغيير رمز التاجر')
        return
      }
      setMerchantCodeEdit(null)
      setNotice('تم تغيير رمز التاجر')
    } finally {
      setBusy(false)
    }
  }

  /** حفظ كود خصم (إنشاء أو تعديل) */
  const saveDiscount = async () => {
    const client = adminClient()
    if (!client || !editDiscount) return
    const code = (editDiscount.code ?? '').trim().toUpperCase()
    if (!code) {
      setError('أدخل كود الخصم')
      return
    }
    if (!editDiscount.value || editDiscount.value <= 0) {
      setError('أدخل قيمة خصم أكبر من صفر')
      return
    }
    if (editDiscount.type === 'percent' && editDiscount.value > 100) {
      setError('النسبة المئوية لا تتجاوز 100%')
      return
    }
    setBusy(true)
    setError('')
    try {
      const row = {
        code,
        discount_type: editDiscount.type ?? 'percent',
        value: editDiscount.value,
        min_order_usd: editDiscount.minOrderUsd ?? null,
        expires_at: editDiscount.expiresAt ? new Date(editDiscount.expiresAt).toISOString() : null,
        max_uses: editDiscount.maxUses ?? null,
        active: editDiscount.active ?? true,
      }
      if (editDiscount.id) {
        const { error: e } = await client.from('discount_codes').update(row).eq('id', editDiscount.id)
        if (e) throw new Error(e.message)
        await logAction('تعديل كود خصم', code)
      } else {
        const { error: e } = await client.from('discount_codes').insert(row)
        if (e) throw new Error(e.message)
        await logAction('إضافة كود خصم', code)
      }
      setEditDiscount(null)
      setNotice('تم حفظ كود الخصم')
      await loadAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حدث خطأ')
    } finally {
      setBusy(false)
    }
  }

  const toggleDiscountActive = async (d: DiscountCode) => {
    const client = adminClient()
    if (!client) return
    const { error: e } = await client.from('discount_codes').update({ active: !d.active }).eq('id', d.id)
    if (e) {
      setError(e.message)
      return
    }
    await logAction(d.active ? 'إلغاء كود خصم' : 'تفعيل كود خصم', d.code)
    await loadAll()
  }

  if (!supabaseConfigured) {
    return (
      <div className="admin admin-login">
        <h1>مركز تحكم الرواد</h1>
        <div className="error">
          لوحة الأدمن تحتاج اتصال Supabase. اضبط متغيرات البيئة VITE_SUPABASE_URL و
          VITE_SUPABASE_ANON_KEY في ملف ‎.env‎ ثم أعد النشر.
        </div>
      </div>
    )
  }

  if (!authed) {
    const isOwnerMode = mode === 'owner'
    return (
      <div className="admin admin-login" style={{ maxWidth: 480 }}>
        <div className="admin-login-head">
          <span className="admin-login-shield">{SHIELD_SVG}</span>
          <div>
            <h1>مركز تحكم الرواد</h1>
            <span className="admin-badge">ADMIN</span>
          </div>
        </div>
        <p className="muted">دخول لوحة التحكم — مالك المتجر أو تاجر</p>
        <div className="admin-tabs" style={{ marginBottom: 14 }}>
          <button className={`admin-tab ${isOwnerMode ? 'active' : ''}`} onClick={() => setMode('owner')}>
            مالك المتجر
          </button>
          <button className={`admin-tab ${!isOwnerMode ? 'active' : ''}`} onClick={() => setMode('merchant')}>
            تاجر
          </button>
        </div>
        <p className="muted">
          {isOwnerMode
            ? codeSet === false
              ? 'هذه أول مرة — اختر رمز أدمن خاصاً بك (8 أحرف على الأقل، وتجنب الرموز السهلة). احفظه جيداً، فهو مفتاح اللوحة.'
              : 'أدخل رمز الأدمن للمتابعة.'
            : 'أدخل رمز التاجر الذي أعطاك إياه مالك المتجر.'}
        </p>
        {locked && isOwnerMode ? <div className="error">اللوحة مقفلة مؤقتاً بعد محاولات خاطئة — حاول لاحقاً.</div> : null}
        {error ? <div className="error">{error}</div> : null}
        {notice ? <div className="success">{notice}</div> : null}
        <div className="field">
          <label>{isOwnerMode && codeSet === false ? 'رمز أدمن جديد' : 'الرمز'}</label>
          <input
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && code.length >= (isOwnerMode && codeSet === false ? 8 : 1) && !(isOwnerMode && codeSet === false && code !== confirmCode) && void handleLogin()}
            placeholder="••••••••"
            type="password"
            value={code}
          />
        </div>
        {isOwnerMode && codeSet === false ? (
          <div className="field" style={{ marginTop: 10 }}>
            <label>أعد كتابة الرمز للتأكيد</label>
            <input
              onChange={(e) => setConfirmCode(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && code.length >= 8 && code === confirmCode && void handleLogin()}
              placeholder="••••••••"
              type="password"
              value={confirmCode}
            />
            {confirmCode.length > 0 && code !== confirmCode ? (
              <p className="error" style={{ marginTop: 6 }}>الرمزان غير متطابقين — أعد كتابتهما.</p>
            ) : null}
          </div>
        ) : null}
        <div style={{ marginTop: 14 }}>
          <button className="btn btn-primary btn-block" disabled={busy || code.length < (isOwnerMode && codeSet === false ? 8 : 1) || (isOwnerMode && codeSet === false && code !== confirmCode)} onClick={() => void handleLogin()}>
            {busy ? 'جارٍ التحقق…' : isOwnerMode && codeSet === false ? 'تعيين الرمز والدخول' : 'دخول'}
          </button>
        </div>
        <p className="muted" style={{ marginTop: 10, fontSize: 12 }}>
          {isOwnerMode && codeSet === false ? 'الرمز الجديد 8 أحرف على الأقل. ' : ''}بعد 5 محاولات خاطئة تُقفل اللوحة مؤقتاً.
        </p>
      </div>
    )
  }

  // ---------- لوحة التاجر ----------
  if (role === 'merchant' && merchant) {
    return (
      <div className="admin admin-shell admin-merchant">
        <div className="admin-brand admin-brand-compact">
          <span className="admin-brand-logo">{SHIELD_SVG}</span>
          <span>
            <b>مركز تحكم الرواد</b>
            <small>ADMIN • لوحة التاجر</small>
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h1>لوحة التاجر — {merchant.name}</h1>
          <button className="btn btn-sm" onClick={() => void logout()}>تسجيل الخروج</button>
        </div>
        {notice ? <div className="success">{notice}</div> : null}
        {error ? <div className="error">{error}</div> : null}

        <div className="panel rate-card">
          <h3>💱 سعر الصرف</h3>
          <p className="muted">
            السعر الحالي:{' '}
            <b className="rate-current">{merchantRate != null ? `${merchantRate.toLocaleString('en-US')} جنيه للدولار` : 'غير مضبوط بعد'}</b>
          </p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div className="field" style={{ flex: '1 1 160px', margin: 0 }}>
              <label>سعر صرف جديد (جنيه للدولار)</label>
              <input
                inputMode="decimal"
                onChange={(e) => setMerchantRateInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void saveMerchantRate()}
                placeholder="مثال: 12500"
                type="number"
                value={merchantRateInput}
              />
            </div>
            <button className="btn btn-primary" disabled={rateBusy} onClick={() => void saveMerchantRate()}>
              {rateBusy ? 'جارٍ الحفظ…' : 'حفظ السعر'}
            </button>
          </div>
          <p className="muted" style={{ marginTop: 8, fontSize: 12 }}>
            كل تغيير يُسجَّل في سجل الأسعار باسمك ويظهر للمالك — والسعر يُستخدم في الحاسبة وأسعار المنتجات بالجنيه.
          </p>
        </div>

        <div className="admin-tabs">
          {(
            [
              ['my-products', 'منتجاتي'],
              ['my-orders', `طلباتي (${orders.length})`],
              ['my-payments', 'طرق الدفع'],
              ['my-report', 'تقريري'],
            ] as [MerchantTab, string][]
          ).map(([t, label]) => (
            <button className={`admin-tab ${merchantTab === t ? 'active' : ''}`} key={t} onClick={() => setMerchantTab(t)}>
              {label}
            </button>
          ))}
        </div>

        {loading ? <p className="muted">جارٍ التحميل…</p> : null}

        {merchantTab === 'my-products' && (
          <div>
            <button
              className="btn btn-primary"
              onClick={() => setEditProduct({ ...emptyProduct(), category: categories[0]?.key ?? 'other' })}
              style={{ marginBottom: 12 }}
            >
              + إضافة منتج جديد
            </button>
            {editProduct ? (
              <div className="panel">
                <h3>{editProduct.id ? 'تعديل منتج' : 'منتج جديد'}</h3>
                <div className="form-grid two">
                  <div className="field"><label>الاسم بالعربي *</label><input onChange={(e) => setEditProduct({ ...editProduct, nameAr: e.target.value })} value={editProduct.nameAr ?? ''} /></div>
                  <div className="field"><label>الاسم بالإنجليزي</label><input onChange={(e) => setEditProduct({ ...editProduct, nameEn: e.target.value })} value={editProduct.nameEn ?? ''} /></div>
                  <div className="field"><label>الـ slug *</label><input dir="ltr" onChange={(e) => setEditProduct({ ...editProduct, slug: e.target.value })} value={editProduct.slug ?? ''} /></div>
                  <div className="field">
                    <label>التصنيف</label>
                    <select
                      onChange={(e) => {
                        if (e.target.value === '__new__') setShowMerchantCatForm(true)
                        else setEditProduct({ ...editProduct, category: e.target.value })
                      }}
                      value={editProduct.category ?? ''}
                    >
                      {categories.map((c) => (
                        <option key={c.key} value={c.key}>{c.name}</option>
                      ))}
                      <option value="__new__">+ قسم جديد…</option>
                    </select>
                  </div>
                  {showMerchantCatForm ? (
                    <div className="panel" style={{ gridColumn: '1 / -1' }}>
                      <div className="field"><label>اسم القسم الجديد *</label><input onChange={(e) => setNewMerchantCatName(e.target.value)} value={newMerchantCatName} placeholder="مثال: تيليجرام" /></div>
                      <div className="field"><label>وصف مختصر</label><input onChange={(e) => setNewMerchantCatBlurb(e.target.value)} value={newMerchantCatBlurb} placeholder="مثال: تفعيل بريميوم وشحن نجوم" /></div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        <button className="btn btn-primary" disabled={busy || !newMerchantCatName.trim()} onClick={() => void createMerchantCategory()}>إنشاء القسم</button>
                        <button className="btn" onClick={() => setShowMerchantCatForm(false)}>إلغاء</button>
                      </div>
                    </div>
                  ) : null}
                  <div className="field"><label>العلامة</label><input onChange={(e) => setEditProduct({ ...editProduct, brand: e.target.value })} placeholder="مثال: ChatGPT" value={editProduct.brand ?? ''} /></div>
                  <div className="field"><label>العلامة</label><input onChange={(e) => setEditProduct({ ...editProduct, brand: e.target.value })} placeholder="مثال: ChatGPT" value={editProduct.brand ?? ''} /></div>
                  <div className="field"><label>نوع السعر</label>
                    <select onChange={(e) => setEditProduct({ ...editProduct, priceKind: e.target.value as Product['priceKind'] })} value={editProduct.priceKind ?? 'exact'}>
                      <option value="exact">سعر ثابت</option>
                      <option value="from">ابتداءً من</option>
                      <option value="approx">حوالي</option>
                    </select>
                  </div>
                  <div className="field"><label>السعر بالدولار (فارغ = حسب الفئة)</label><input inputMode="decimal" onChange={(e) => setEditProduct({ ...editProduct, priceUsd: e.target.value ? Number(e.target.value) : null })} type="number" value={editProduct.priceUsd ?? ''} /></div>
                  <div className="field"><label>ملاحظة السعر (مثال: شهرياً)</label><input onChange={(e) => setEditProduct({ ...editProduct, priceNote: e.target.value })} value={editProduct.priceNote ?? ''} /></div>
                  <div className="field"><label>شارة السعر</label><input onChange={(e) => setEditProduct({ ...editProduct, priceTag: e.target.value })} value={editProduct.priceTag ?? ''} /></div>
                  <div className="field"><label>حرف الشعار (عند غياب الصورة)</label><input onChange={(e) => setEditProduct({ ...editProduct, markLetter: e.target.value })} value={editProduct.markLetter ?? ''} /></div>
                  <div className="field"><label>ترتيب العرض</label><input inputMode="numeric" onChange={(e) => setEditProduct({ ...editProduct, sortOrder: Number(e.target.value) || 0 })} type="number" value={editProduct.sortOrder ?? 0} /></div>
                </div>
                <div className="field"><label>الوصف</label><textarea onChange={(e) => setEditProduct({ ...editProduct, description: e.target.value })} rows={3} value={editProduct.description ?? ''} /></div>
                <div className="field"><label>رسالة الواتساب الجاهزة</label><textarea onChange={(e) => setEditProduct({ ...editProduct, waMessage: e.target.value })} rows={2} value={editProduct.waMessage ?? ''} /></div>
                <div className="field">
                  <label>صورة المنتج</label>
                  <input onChange={(e) => setEditProduct({ ...editProduct, imageUrl: e.target.value })} placeholder="رابط صورة (أو ارفع من جهازك بالأسفل)" value={editProduct.imageUrl ?? ''} />
                  <div style={{ marginTop: 8 }}>
                    <label className="btn btn-sm" style={{ display: 'inline-flex' }}>
                      {uploading ? 'جارٍ الرفع…' : 'رفع صورة من الجهاز'}
                      <input
                        accept="image/jpeg,image/png,image/webp"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (f) void uploadImage(f)
                        }}
                        type="file"
                      />
                    </label>
                    <span className="muted" style={{ marginRight: 8, fontSize: 12 }}>JPG أو PNG أو WebP — حد أقصى 2 ميغابايت</span>
                  </div>
                  {editProduct.imageUrl ? <img alt="معاينة" src={editProduct.imageUrl} style={{ maxWidth: 160, marginTop: 8, borderRadius: 12 }} /> : null}
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                  <label className="checkbox-row"><input checked={editProduct.visible ?? true} onChange={(e) => setEditProduct({ ...editProduct, visible: e.target.checked })} type="checkbox" /> ظاهر في المتجر</label>
                  <label className="checkbox-row"><input checked={editProduct.featured ?? false} onChange={(e) => setEditProduct({ ...editProduct, featured: e.target.checked })} type="checkbox" /> مميز</label>
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                  <button className="btn btn-primary" disabled={busy} onClick={() => void saveProduct()}>حفظ</button>
                  <button className="btn" onClick={() => setEditProduct(null)}>إلغاء</button>
                </div>
              </div>
            ) : null}
            <div className="panel" style={{ overflowX: 'auto' }}>
              <table className="table table-cards">
                <thead><tr><th>المنتج</th><th>السعر</th><th>الحالة</th><th>إجراءات</th></tr></thead>
                <tbody>
                  {myProducts.map((p) => (
                    <tr key={p.id}>
                      <td data-label="المنتج">
                        <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          {p.imageUrl ? (
                            <img alt={p.nameAr} src={p.imageUrl} className="thumb" />
                          ) : (
                            <span className="thumb thumb-letter">{p.markLetter ?? 'R'}</span>
                          )}
                          <span>
                            <b>{p.nameAr}</b>
                            {p.brand ? <span className="muted"> — {p.brand}</span> : null}
                            <br />
                            <span className="muted">{p.slug}</span>
                          </span>
                        </span>
                      </td>
                      <td data-label="السعر">{p.priceUsd != null ? `$${p.priceUsd}` : 'حسب الفئة'}</td>
                      <td data-label="الحالة">{p.visible ? 'ظاهر' : 'مخفي'}{p.featured ? ' ★' : ''}</td>
                      <td data-label="إجراءات">
                        <div className="row-actions">
                          <button className="btn btn-sm" onClick={() => setEditProduct({ ...p })}>تعديل</button>
                          <button className="btn btn-sm" onClick={() => void toggleVisibility(p)}>{p.visible ? 'إخفاء' : 'إظهار'}</button>
                          <button className="btn btn-sm btn-danger" onClick={() => void deleteProduct(p)}>حذف</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {myProducts.length === 0 ? <p className="muted">لا توجد منتجات بعد — أضف أول منتج لك.</p> : null}
            </div>
          </div>
        )}

        {merchantTab === 'my-payments' && (
          <div className="panel">
            <h3>طرق الدفع الخاصة بي 💳</h3>
            <p className="muted">
              أرقام حساباتك لاستلام التحويلات — تظهر للزبون في إتمام الطلب فقط عند شرائه أحد منتجاتك، مع طرق المتجر. التحويلات تصل إلى حساباتك مباشرة.
            </p>
            <button className="btn btn-primary" onClick={() => setEditMethod(emptyMethod(merchant?.id ?? null))} style={{ marginBottom: 12 }}>
              + إضافة طريقة دفع
            </button>
            {editMethod ? (
              <div className="panel" style={{ marginBottom: 12 }}>
                <h3>{editMethod.id ? 'تعديل طريقة دفع' : 'طريقة دفع جديدة'}</h3>
                <div className="form-grid two">
                  <div className="field"><label>اسم الطريقة *</label><input onChange={(e) => setEditMethod({ ...editMethod, name: e.target.value })} placeholder="مثال: بنكك" value={editMethod.name ?? ''} /></div>
                  <div className="field"><label>رقم الحساب *</label><input dir="ltr" onChange={(e) => setEditMethod({ ...editMethod, accountNumber: e.target.value })} value={editMethod.accountNumber ?? ''} /></div>
                  <div className="field"><label>اسم صاحب الحساب</label><input onChange={(e) => setEditMethod({ ...editMethod, accountName: e.target.value })} value={editMethod.accountName ?? ''} /></div>
                  <div className="field"><label>ترتيب العرض</label><input inputMode="numeric" onChange={(e) => setEditMethod({ ...editMethod, sortOrder: Number(e.target.value) || 0 })} type="number" value={editMethod.sortOrder ?? 0} /></div>
                </div>
                <div className="field"><label>تعليمات للزبون (اختياري)</label><textarea onChange={(e) => setEditMethod({ ...editMethod, instructions: e.target.value })} placeholder="مثال: حوّل ثم أرفق صورة الإشعار" rows={2} value={editMethod.instructions ?? ''} /></div>
                <label className="checkbox-row"><input checked={editMethod.visible ?? true} onChange={(e) => setEditMethod({ ...editMethod, visible: e.target.checked })} type="checkbox" /> ظاهرة للزبائن في إتمام الطلب</label>
                <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                  <button className="btn btn-primary" disabled={busy} onClick={() => void savePaymentMethod(true)}>حفظ</button>
                  <button className="btn" onClick={() => setEditMethod(null)}>إلغاء</button>
                </div>
              </div>
            ) : null}
            {paymentMethods.filter((m) => m.ownerId === merchant?.id).length === 0 ? (
              <p className="muted">لا توجد طرق دفع خاصة بك بعد — أضف رقم حسابك الحقيقي ليحوّل عليه الزبائن.</p>
            ) : null}
            {paymentMethods
              .filter((m) => m.ownerId === merchant?.id)
              .map((m) => (
                <div key={m.id} style={{ borderBottom: '1px solid #1e293b', padding: '10px 0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>
                      <b>{m.name}</b>
                      <span dir="ltr"> — {m.accountNumber}</span>
                      {m.accountName ? <span className="muted"> — {m.accountName}</span> : null}
                      <span className="muted"> — {m.visible ? 'ظاهرة' : 'مخفية'}</span>
                      {m.instructions ? <span className="muted"> — {m.instructions}</span> : null}
                    </span>
                    <span className="row-actions">
                      <button className="btn btn-sm" onClick={() => setEditMethod({ ...m })}>تعديل</button>
                      <button className="btn btn-sm" onClick={() => void toggleMethodVisible(m, true)}>{m.visible ? 'إخفاء' : 'إظهار'}</button>
                      <button className="btn btn-sm btn-danger" onClick={() => void deletePaymentMethod(m, true)}>حذف</button>
                    </span>
                  </div>
                </div>
              ))}
          </div>
        )}

        {merchantTab === 'my-report' && (
          <div>
            <div className="panel">
              <h3>تقريري 📈</h3>
              <p className="muted">إيرادك وطلباتك من بنود طلباتك غير الملغاة فقط.</p>
              <div className="stats-grid">
                <div className="stat">
                  <span className="muted">إيرادي</span>
                  <b>${myReport.revenue.toFixed(2)}</b>
                  {merchantRate ? <span className="muted">≈ {Math.round(myReport.revenue * merchantRate).toLocaleString('en-US')} جنيه</span> : null}
                </div>
                <div className="stat">
                  <span className="muted">عدد طلباتي</span>
                  <b>{myReport.ordersCount}</b>
                </div>
                <div className="stat">
                  <span className="muted">منتجاتي</span>
                  <b>{myProducts.length}</b>
                </div>
              </div>
            </div>
            <div className="panel" style={{ marginTop: 12 }}>
              <h3>أكثر منتجاتي مبيعاً</h3>
              {myReport.top.length === 0 ? (
                <p className="muted">لا توجد مبيعات بعد — مبيعاتك من طلبات غير ملغاة تظهر هنا.</p>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>المنتج</th>
                      <th>الكمية</th>
                      <th>الإيراد</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myReport.top.map((t) => (
                      <tr key={t.name}>
                        <td>{t.name}</td>
                        <td>{t.qty}</td>
                        <td>${t.revenue.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {merchantTab === 'my-orders' && (
          <OrdersTable exchangeRate={merchantRate} orders={orders} paymentMethods={paymentMethods} onStatus={(id, s) => void setOrderStatus(id, s)} />
        )}
      </div>
    )
  }

  // ---------- لوحة المالك ----------
  const activeTab = OWNER_TABS.find(([t]) => t === ownerTab) ?? OWNER_TABS[0]
  const pendingTopups = topups.filter((t) => t.status === 'pending').length
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <span className="admin-brand-logo">{SHIELD_SVG}</span>
          <span>
            <b>مركز تحكم الرواد</b>
            <small>ADMIN • الرواد شوب</small>
          </span>
        </div>
        <nav className="admin-nav">
          {OWNER_TABS.map(([t, label, icon]) => (
            <button
              className={`admin-nav-item ${ownerTab === t ? 'active' : ''}`}
              key={t}
              onClick={() => setOwnerTab(t)}
            >
              <span className="admin-nav-icon">{icon}</span>
              <span style={{ flex: 1 }}>{label}</span>
              {t === 'orders' && newOrdersCount > 0 ? (
                <span className="admin-nav-badge">{newOrdersCount}</span>
              ) : null}
              {t === 'wallets' && pendingTopups > 0 ? (
                <span className="admin-nav-badge">{pendingTopups}</span>
              ) : null}
            </button>
          ))}
        </nav>
        <button className="btn btn-sm admin-sidebar-logout" onClick={() => void logout()}>
          تسجيل الخروج
        </button>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <h1>{activeTab[1]}</h1>
          <div className="admin-topbar-actions">
            <div className="bell-wrap">
              <button className="bell-btn" aria-label="الطلبات الجديدة" onClick={() => setBellOpen((v) => !v)}>
                <AdminSvg size={22}><IcoBell /></AdminSvg>
                {newOrdersCount > 0 ? <span className="bell-badge">{newOrdersCount}</span> : null}
              </button>
              {bellOpen ? (
                <div className="bell-drop">
                  <div className="bell-drop-head">
                    <b>طلبات جديدة ({newOrdersCount})</b>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        markAllSeen()
                        setBellOpen(false)
                      }}
                    >
                      تعليم الكل كمقروء
                    </button>
                  </div>
                  {orders
                    .filter((o) => o.status === 'new')
                    .slice(0, 5)
                    .map((o) => (
                      <button
                        className="bell-item"
                        key={o.id}
                        onClick={() => {
                          setBellOpen(false)
                          setOwnerTab('orders')
                        }}
                      >
                        <span>
                          <b>#{o.id.slice(0, 8).toUpperCase()}</b> — {o.customerName}
                          {o.customerEmail ? (
                            <span className="muted" dir="ltr" style={{ display: 'block', fontSize: 11 }}>{o.customerEmail}</span>
                          ) : null}
                        </span>
                        <span className="muted">
                          ${o.totalUsd} — {new Date(o.createdAt).toLocaleString('ar')}
                        </span>
                      </button>
                    ))}
                  {newOrdersCount === 0 ? (
                    <p className="muted" style={{ padding: '10px 12px' }}>
                      لا توجد طلبات جديدة غير مقروءة.
                    </p>
                  ) : null}
                  <button
                    className="btn btn-sm btn-block"
                    onClick={() => {
                      setBellOpen(false)
                      setOwnerTab('orders')
                    }}
                    style={{ margin: 8 }}
                  >
                    عرض كل الطلبات
                  </button>
                </div>
              ) : null}
            </div>
            <button className="btn btn-sm" onClick={() => void logout()}>
              تسجيل الخروج
            </button>
          </div>
        </header>
        <div className="admin-tabs admin-tabs-mobile">
          {OWNER_TABS.map(([t, label, icon]) => (
            <button
              className={`admin-tab ${ownerTab === t ? 'active' : ''}`}
              key={t}
              onClick={() => setOwnerTab(t)}
            >
              {icon} {label}
              {t === 'orders' && newOrdersCount > 0 ? ` (${newOrdersCount})` : ''}
            </button>
          ))}
        </div>
        {notice ? <div className="success">{notice}</div> : null}
        {error ? <div className="error">{error}</div> : null}
        {loading ? <p className="muted">جارٍ التحميل…</p> : null}

      {ownerTab === 'overview' && (
        <div>
          <div className="stat-cards">
            <div className="stat-card stat-new">
              <span className="stat-icon"><AdminSvg size={26}><IcoReceipt /></AdminSvg></span>
              <b>{orders.filter((o) => o.status === 'new').length}</b>
              <span>طلبات جديدة</span>
            </div>
            <div className="stat-card stat-revenue">
              <span className="stat-icon"><AdminSvg size={26}><IcoBanknote /></AdminSvg></span>
              <b>${todayRevenue.toFixed(2)}</b>
              <span>
                إيراد اليوم
                {settings?.exchangeRate ? ` (≈ ${Math.round(todayRevenue * settings.exchangeRate).toLocaleString('en-US')} جنيه)` : ''}
              </span>
            </div>
            <div className="stat-card stat-week">
              <span className="stat-icon"><AdminSvg size={26}><IcoTrending /></AdminSvg></span>
              <b>${weekRevenue.toFixed(2)}</b>
              <span>إيراد آخر 7 أيام</span>
            </div>
            <div className="stat-card stat-products">
              <span className="stat-icon"><AdminSvg size={26}><IcoBag /></AdminSvg></span>
              <b>{stats.visible} / {stats.total}</b>
              <span>منتجات ظاهرة من الإجمالي</span>
            </div>
            <div className="stat-card stat-merchants">
              <span className="stat-icon"><AdminSvg size={26}><IcoStore /></AdminSvg></span>
              <b>{merchants.filter((m) => m.active).length}</b>
              <span>تجار نشطون</span>
            </div>
            <div className="stat-card stat-topups">
              <span className="stat-icon"><AdminSvg size={26}><IcoCard /></AdminSvg></span>
              <b>{pendingTopups}</b>
              <span>طلبات شحن محفظة معلقة</span>
            </div>
          </div>

          <div className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0 }}>مبيعات آخر {chartDays} يوم</h3>
              <span className="row-actions">
                <button className={`btn btn-sm ${chartDays === 7 ? 'btn-primary' : ''}`} onClick={() => setChartDays(7)}>7 أيام</button>
                <button className={`btn btn-sm ${chartDays === 30 ? 'btn-primary' : ''}`} onClick={() => setChartDays(30)}>30 يوم</button>
              </span>
            </div>
            {(() => {
              const max = Math.max(1, ...chartData.map((d) => d.revenue))
              return (
                <div className="sales-chart">
                  {chartData.map((d, i) => (
                    <div className="chart-col" key={i} title={`${d.label}: $${d.revenue.toFixed(2)} — ${d.count} طلب`}>
                      <div className="chart-bar" style={{ height: `${Math.max(4, Math.round((d.revenue / max) * 100))}%` }} />
                      <span className="chart-val">{d.revenue > 0 ? `$${Math.round(d.revenue)}` : ''}</span>
                      <span className="chart-label">{d.label}</span>
                    </div>
                  ))}
                </div>
              )
            })()}
            <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
              الإيراد من الطلبات غير الملغاة — مبني على الطلبات المحمّلة (آخر 100 طلب).
            </p>
          </div>

          <div className="panel">
            <h3>⚠️ تنبيهات تحتاج انتباهك</h3>
            {alerts.length === 0 ? (
              <p className="muted">لا توجد تنبيهات — كل شيء على ما يرام.</p>
            ) : (
              alerts.map((a, i) => (
                <div className="alert-row" key={i}>
                  <span>{a.text}</span>
                  <button className="btn btn-sm" onClick={() => setOwnerTab(a.tab)}>عرض</button>
                </div>
              ))
            )}
          </div>

          <div className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>آخر الطلبات</h3>
              <button className="btn btn-sm" onClick={() => setOwnerTab('orders')}>عرض الكل</button>
            </div>
            {orders.length === 0 ? (
              <p className="muted">لا توجد طلبات بعد.</p>
            ) : (
              orders.slice(0, 5).map((o) => (
                <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderBottom: '1px solid #1e293b', flexWrap: 'wrap' }}>
                  <span>
                    <b>#{o.id.slice(0, 8).toUpperCase()}</b> — {o.customerName}
                    <span className="muted"> — {ORDER_STATUS_LABELS[o.status]}</span>
                    {o.customerEmail ? (
                      <span className="muted" dir="ltr" style={{ display: 'block', fontSize: 11 }}>{o.customerEmail}</span>
                    ) : null}
                  </span>
                  <span>
                    <b>${o.totalUsd}</b>
                    <span className="muted"> — {new Date(o.createdAt).toLocaleString('ar')}</span>
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="panel">
            <h3>المنتجات حسب التصنيف</h3>
            {categories.map((c) => (
              <div key={c.key} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #1e293b' }}>
                <span>{c.name}</span>
                <b>{stats.perCategory.get(c.key) ?? 0}</b>
              </div>
            ))}
          </div>
        </div>
      )}

      {ownerTab === 'products' && (
        <div>
          <button
            className="btn btn-primary"
            onClick={() => setEditProduct({ ...emptyProduct(), category: categories[0]?.key ?? 'other' })}
            style={{ marginBottom: 12 }}
          >
            + إضافة منتج جديد
          </button>
          {editProduct ? (
            <div className="panel">
              <h3>{editProduct.id ? 'تعديل منتج' : 'منتج جديد'}</h3>
              <div className="form-grid two">
                <div className="field"><label>الاسم بالعربي *</label><input onChange={(e) => setEditProduct({ ...editProduct, nameAr: e.target.value })} value={editProduct.nameAr ?? ''} /></div>
                <div className="field"><label>الاسم بالإنجليزي</label><input onChange={(e) => setEditProduct({ ...editProduct, nameEn: e.target.value })} value={editProduct.nameEn ?? ''} /></div>
                <div className="field"><label>الـ slug *</label><input dir="ltr" onChange={(e) => setEditProduct({ ...editProduct, slug: e.target.value })} value={editProduct.slug ?? ''} /></div>
                <div className="field">
                  <label>التصنيف</label>
                  <select onChange={(e) => setEditProduct({ ...editProduct, category: e.target.value })} value={editProduct.category ?? ''}>
                    {categories.map((c) => (
                      <option key={c.key} value={c.key}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>مالك المنتج</label>
                  <select onChange={(e) => setEditProduct({ ...editProduct, ownerId: e.target.value || null })} value={editProduct.ownerId ?? ''}>
                    <option value="">المتجر (المالك)</option>
                    {merchants.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}{m.active ? '' : ' (موقوف)'}</option>
                    ))}
                  </select>
                </div>
                <div className="field"><label>نوع السعر</label>
                  <select onChange={(e) => setEditProduct({ ...editProduct, priceKind: e.target.value as Product['priceKind'] })} value={editProduct.priceKind ?? 'exact'}>
                    <option value="exact">سعر ثابت</option>
                    <option value="from">ابتداءً من</option>
                    <option value="approx">حوالي</option>
                  </select>
                </div>
                <div className="field"><label>السعر بالدولار (فارغ = حسب الفئة)</label><input inputMode="decimal" onChange={(e) => setEditProduct({ ...editProduct, priceUsd: e.target.value ? Number(e.target.value) : null })} type="number" value={editProduct.priceUsd ?? ''} /></div>
                <div className="field"><label>ملاحظة السعر (مثال: شهرياً)</label><input onChange={(e) => setEditProduct({ ...editProduct, priceNote: e.target.value })} value={editProduct.priceNote ?? ''} /></div>
                <div className="field"><label>شارة السعر (مثال: السعر حسب الخدمة)</label><input onChange={(e) => setEditProduct({ ...editProduct, priceTag: e.target.value })} value={editProduct.priceTag ?? ''} /></div>
                <div className="field"><label>حرف الشعار (عند غياب الصورة)</label><input onChange={(e) => setEditProduct({ ...editProduct, markLetter: e.target.value })} value={editProduct.markLetter ?? ''} /></div>
                <div className="field"><label>ترتيب العرض</label><input inputMode="numeric" onChange={(e) => setEditProduct({ ...editProduct, sortOrder: Number(e.target.value) || 0 })} type="number" value={editProduct.sortOrder ?? 0} /></div>
              </div>
              <div className="field"><label>الوصف</label><textarea onChange={(e) => setEditProduct({ ...editProduct, description: e.target.value })} rows={3} value={editProduct.description ?? ''} /></div>
              <div className="field"><label>رسالة الواتساب الجاهزة</label><textarea onChange={(e) => setEditProduct({ ...editProduct, waMessage: e.target.value })} rows={2} value={editProduct.waMessage ?? ''} /></div>
              <div className="field">
                <label>صورة المنتج</label>
                <input onChange={(e) => setEditProduct({ ...editProduct, imageUrl: e.target.value })} placeholder="رابط صورة (أو ارفع من جهازك بالأسفل)" value={editProduct.imageUrl ?? ''} />
                <div style={{ marginTop: 8 }}>
                  <label className="btn btn-sm" style={{ display: 'inline-flex' }}>
                    {uploading ? 'جارٍ الرفع…' : 'رفع صورة من الجهاز'}
                    <input
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) void uploadImage(f)
                      }}
                      type="file"
                    />
                  </label>
                  <span className="muted" style={{ marginRight: 8, fontSize: 12 }}>JPG أو PNG أو WebP — حد أقصى 2 ميغابايت</span>
                </div>
                {editProduct.imageUrl ? <img alt="معاينة" src={editProduct.imageUrl} style={{ maxWidth: 160, marginTop: 8, borderRadius: 12 }} /> : null}
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                <label className="checkbox-row"><input checked={editProduct.visible ?? true} onChange={(e) => setEditProduct({ ...editProduct, visible: e.target.checked })} type="checkbox" /> ظاهر في المتجر</label>
                <label className="checkbox-row"><input checked={editProduct.featured ?? false} onChange={(e) => setEditProduct({ ...editProduct, featured: e.target.checked })} type="checkbox" /> مميز</label>
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <button className="btn btn-primary" disabled={busy} onClick={() => void saveProduct()}>حفظ</button>
                <button className="btn" onClick={() => setEditProduct(null)}>إلغاء</button>
              </div>
            </div>
          ) : null}
          <div className="panel" style={{ overflowX: 'auto' }}>
            <table className="table table-cards">
              <thead><tr><th>المنتج</th><th>التصنيف</th><th>المالك</th><th>السعر</th><th>الحالة</th><th>إجراءات</th></tr></thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id}>
                    <td data-label="المنتج">
                      <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        {p.imageUrl ? (
                          <img alt={p.nameAr} src={p.imageUrl} className="thumb" />
                        ) : (
                          <span className="thumb thumb-letter">{p.markLetter ?? 'R'}</span>
                        )}
                        <span>
                          <b>{p.nameAr}</b>
                          {p.brand ? <span className="muted"> — {p.brand}</span> : null}
                          <br />
                          <span className="muted">{p.slug}</span>
                        </span>
                      </span>
                    </td>
                    <td data-label="التصنيف">{categories.find((c) => c.key === p.category)?.name ?? p.category}</td>
                    <td data-label="المالك">{merchantName(p.ownerId)}</td>
                    <td data-label="السعر">{p.priceUsd != null ? `$${p.priceUsd}` : 'حسب الفئة'}</td>
                    <td data-label="الحالة">{p.visible ? 'ظاهر' : 'مخفي'}{p.featured ? ' ★' : ''}</td>
                    <td data-label="إجراءات">
                      <div className="row-actions">
                        <button className="btn btn-sm" onClick={() => setEditProduct({ ...p })}>تعديل</button>
                        <button className="btn btn-sm" onClick={() => void toggleVisibility(p)}>{p.visible ? 'إخفاء' : 'إظهار'}</button>
                        <button className="btn btn-sm" onClick={() => void toggleFeatured(p)}>{p.featured ? 'إلغاء التمييز' : 'تمييز'}</button>
                        <button className="btn btn-sm btn-danger" onClick={() => void deleteProduct(p)}>حذف</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {ownerTab === 'categories' && (
        <div className="panel">
          <h3>التصنيفات</h3>
          <div className="form-grid two">
            <div className="field"><label>اسم تصنيف جديد</label><input onChange={(e) => setNewCatName(e.target.value)} value={newCatName} /></div>
            <div className="field"><label>وصف قصير</label><input onChange={(e) => setNewCatBlurb(e.target.value)} value={newCatBlurb} /></div>
          </div>
          <button className="btn btn-primary" disabled={!newCatName.trim()} onClick={() => void createCategory()} style={{ marginTop: 10 }}>+ إضافة تصنيف</button>
          <div style={{ marginTop: 16 }}>
            {categories.map((c) => {
              const count = products.filter((p) => p.category === c.key).length
              return (
                <div key={c.key} style={{ borderBottom: '1px solid #1e293b', padding: '10px 0' }}>
                  {editCat?.key === c.key ? (
                    <div className="form-grid two">
                      <div className="field"><label>الاسم</label><input onChange={(e) => setEditCat({ ...editCat, name: e.target.value })} value={editCat.name} /></div>
                      <div className="field"><label>الوصف</label><input onChange={(e) => setEditCat({ ...editCat, blurb: e.target.value })} value={editCat.blurb} /></div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="btn btn-sm btn-primary" onClick={() => void renameCategory()}>حفظ</button>
                        <button className="btn btn-sm" onClick={() => setEditCat(null)}>إلغاء</button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span><b>{c.name}</b> <span className="muted">— {c.blurb} ({count} منتج)</span></span>
                      <span className="row-actions">
                        <button className="btn btn-sm" onClick={() => setEditCat({ key: c.key, name: c.name, blurb: c.blurb })}>تعديل</button>
                        <button className="btn btn-sm btn-danger" onClick={() => void deleteCategory(c.key, c.name, count > 0)}>حذف</button>
                      </span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {ownerTab === 'announcements' && (
        <div className="panel">
          <h3>الإعلانات (شريط أعلى المتجر)</h3>
          <div className="field"><label>إعلان جديد</label><textarea onChange={(e) => setNewAnnText(e.target.value)} rows={2} value={newAnnText} /></div>
          <button className="btn btn-primary" disabled={!newAnnText.trim()} onClick={() => void saveAnnouncement(newAnnText)} style={{ marginTop: 10 }}>+ إضافة إعلان</button>
          <div style={{ marginTop: 16 }}>
            {announcements.map((a) => (
              <div key={a.id} style={{ borderBottom: '1px solid #1e293b', padding: '10px 0', display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ flex: 1 }}>{a.text} <span className="muted">({a.active ? 'نشط' : 'متوقف'})</span></span>
                <span className="row-actions">
                  <button className="btn btn-sm" onClick={() => void toggleAnnouncement(a.id, a.active)}>{a.active ? 'إيقاف' : 'تفعيل'}</button>
                  <button className="btn btn-sm btn-danger" onClick={() => void deleteAnnouncement(a.id)}>حذف</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {ownerTab === 'settings' && settings && (
        <div>
          <div className="panel">
            <h3>إعدادات المتجر</h3>
            <div className="form-grid two">
              <div className="field"><label>سعر الصرف (جنيه للدولار)</label><input inputMode="decimal" onChange={(e) => setSettings({ ...settings, exchangeRate: e.target.value ? Number(e.target.value) : null })} type="number" value={settings.exchangeRate ?? ''} /></div>
              <div className="field"><label>رقم الواتساب (بالصيغة الدولية بدون +)</label><input dir="ltr" onChange={(e) => setSettings({ ...settings, whatsapp: e.target.value })} value={settings.whatsapp} /></div>
              <div className="field"><label>معرف ماسنجر (Page ID)</label><input dir="ltr" onChange={(e) => setSettings({ ...settings, messengerId: e.target.value })} value={settings.messengerId} /></div>
              <div className="field"><label>رابط صفحة فيسبوك</label><input dir="ltr" onChange={(e) => setSettings({ ...settings, facebookUrl: e.target.value })} value={settings.facebookUrl} /></div>
            </div>
            <button className="btn btn-primary" disabled={busy} onClick={() => void saveSettings()} style={{ marginTop: 12 }}>حفظ الإعدادات</button>
            <p className="muted" style={{ marginTop: 10 }}>سعر الصرف الحالي: {settings.exchangeRate?.toLocaleString('en-US') ?? 'غير مضبوط'} جنيه للدولار — يُستخدم في الحاسبة وأسعار المنتجات بالجنيه.</p>
          </div>
          <div className="panel" style={{ marginTop: 12 }}>
            <h3>سجل تغييرات سعر الصرف</h3>
            <p className="muted">يُسجَّل كل تغيير يدوي للسعر تلقائياً هنا — بلا أي تحديث تلقائي من السوق.</p>
            {rateHistory.length === 0 ? (
              <p className="muted">لا توجد تغييرات مسجلة بعد.</p>
            ) : (
              rateHistory.map((h) => (
                <div
                  key={h.id}
                  style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderBottom: '1px solid #1e293b', flexWrap: 'wrap' }}
                >
                  <span>
                    <b>
                      {h.oldRate != null ? h.oldRate.toLocaleString('en-US') : '—'} ←{' '}
                      {h.newRate != null ? h.newRate.toLocaleString('en-US') : '—'}
                    </b>{' '}
                    جنيه/دولار
                  </span>
                  <span className="muted">
                    {rateChangedByLabel(h.changedBy)} — {new Date(h.createdAt).toLocaleString('ar')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {ownerTab === 'orders' && (
        <OrdersTable exchangeRate={settings?.exchangeRate ?? null} orders={orders} paymentMethods={paymentMethods} onStatus={(id, s) => void setOrderStatus(id, s)} />
      )}

      {ownerTab === 'merchants' && (
        <div>
          <div className="panel">
            <h3>إضافة تاجر جديد</h3>
            <p className="muted">التاجر يدير منتجاته وطلباته فقط من لوحته الخاصة، ويستطيع تغيير سعر الصرف (يُسجَّل كل تغيير باسمه في سجل الأسعار)، ولا يرى إعدادات المتجر ولا التجار الآخرين. أعطه الرمز بعد الإضافة.</p>
            <div className="form-grid two">
              <div className="field"><label>اسم التاجر *</label><input onChange={(e) => setNewMerchantName(e.target.value)} value={newMerchantName} /></div>
              <div className="field"><label>رقم الهاتف (اختياري)</label><input dir="ltr" onChange={(e) => setNewMerchantPhone(e.target.value)} value={newMerchantPhone} /></div>
              <div className="field"><label>رمز دخول التاجر (8 أحرف على الأقل) *</label><input onChange={(e) => setNewMerchantCode(e.target.value)} type="password" value={newMerchantCode} /></div>
            </div>
            <button
              className="btn btn-primary"
              disabled={busy || newMerchantName.trim().length < 2 || newMerchantCode.length < 8}
              onClick={() => void createMerchant()}
              style={{ marginTop: 12 }}
            >
              + إضافة تاجر
            </button>
          </div>
          <div className="panel" style={{ marginTop: 12 }}>
            <h3>التجار</h3>
            {merchants.length === 0 ? <p className="muted">لا يوجد تجار بعد.</p> : null}
            {merchants.map((m) => {
              const owned = products.filter((p) => p.ownerId === m.id).length
              return (
                <div key={m.id} style={{ borderBottom: '1px solid #1e293b', padding: '10px 0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>
                      <b>{m.name}</b>
                      {m.phone ? <span className="muted" dir="ltr"> — {m.phone}</span> : null}
                      <span className="muted"> — {owned} منتج — {m.active ? 'نشط' : 'موقوف'}</span>
                      {(() => {
                        const st = merchantStats.get(m.id)
                        return st ? (
                          <span className="muted"> — إيراده: ${st.revenue.toFixed(2)} — {st.orders} طلب</span>
                        ) : (
                          <span className="muted"> — بلا مبيعات بعد</span>
                        )
                      })()}
                    </span>
                    <span className="row-actions">
                      <button className="btn btn-sm" onClick={() => setMerchantCodeEdit({ id: m.id, code: '' })}>تغيير الرمز</button>
                      <button className="btn btn-sm" onClick={() => void toggleMerchantActive(m)}>{m.active ? 'إيقاف' : 'تفعيل'}</button>
                      <button className="btn btn-sm btn-danger" onClick={() => void deleteMerchant(m)}>حذف</button>
                    </span>
                  </div>
                  {merchantCodeEdit?.id === m.id ? (
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        onChange={(e) => setMerchantCodeEdit({ ...merchantCodeEdit, code: e.target.value })}
                        placeholder="الرمز الجديد (8 أحرف على الأقل)"
                        style={{ flex: 1, minWidth: 200 }}
                        type="password"
                        value={merchantCodeEdit.code}
                      />
                      <button className="btn btn-sm btn-primary" disabled={busy || merchantCodeEdit.code.length < 8} onClick={() => void changeMerchantCode()}>حفظ الرمز</button>
                      <button className="btn btn-sm" onClick={() => setMerchantCodeEdit(null)}>إلغاء</button>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {ownerTab === 'payment-methods' && (
        <div className="panel">
          <h3>طرق الدفع 💳</h3>
          <p className="muted">
            طرق استلام التحويلات التي تظهر للزبون في إتمام الطلب — طرق المتجر (تظهر لكل الطلبات) وطرق كل تاجر (تظهر فقط في طلبات منتجاته). لا توجد طرق افتراضية: أضف أرقام الحسابات الحقيقية هنا.
          </p>
          <button className="btn btn-primary" onClick={() => setEditMethod(emptyMethod(null))} style={{ marginBottom: 12 }}>
            + إضافة طريقة دفع
          </button>
          {editMethod ? (
            <div className="panel" style={{ marginBottom: 12 }}>
              <h3>{editMethod.id ? 'تعديل طريقة دفع' : 'طريقة دفع جديدة'}</h3>
              <div className="form-grid two">
                <div className="field"><label>اسم الطريقة *</label><input onChange={(e) => setEditMethod({ ...editMethod, name: e.target.value })} placeholder="مثال: بنكك" value={editMethod.name ?? ''} /></div>
                <div className="field"><label>رقم الحساب *</label><input dir="ltr" onChange={(e) => setEditMethod({ ...editMethod, accountNumber: e.target.value })} value={editMethod.accountNumber ?? ''} /></div>
                <div className="field"><label>اسم صاحب الحساب</label><input onChange={(e) => setEditMethod({ ...editMethod, accountName: e.target.value })} value={editMethod.accountName ?? ''} /></div>
                <div className="field">
                  <label>صاحب الطريقة</label>
                  <select
                    onChange={(e) => setEditMethod({ ...editMethod, ownerId: e.target.value === 'store' ? null : e.target.value })}
                    value={editMethod.ownerId ?? 'store'}
                  >
                    <option value="store">طرق المتجر (تظهر لكل الطلبات)</option>
                    {merchants.map((m) => (
                      <option key={m.id} value={m.id}>التاجر: {m.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field"><label>ترتيب العرض</label><input inputMode="numeric" onChange={(e) => setEditMethod({ ...editMethod, sortOrder: Number(e.target.value) || 0 })} type="number" value={editMethod.sortOrder ?? 0} /></div>
              </div>
              <div className="field"><label>تعليمات للزبون (اختياري)</label><textarea onChange={(e) => setEditMethod({ ...editMethod, instructions: e.target.value })} placeholder="مثال: حوّل ثم أرفق صورة الإشعار" rows={2} value={editMethod.instructions ?? ''} /></div>
              <label className="checkbox-row"><input checked={editMethod.visible ?? true} onChange={(e) => setEditMethod({ ...editMethod, visible: e.target.checked })} type="checkbox" /> ظاهرة للزبائن في إتمام الطلب</label>
              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <button className="btn btn-primary" disabled={busy} onClick={() => void savePaymentMethod(false)}>حفظ</button>
                <button className="btn" onClick={() => setEditMethod(null)}>إلغاء</button>
              </div>
            </div>
          ) : null}
          {paymentMethods.length === 0 ? <p className="muted">لا توجد طرق دفع بعد — أضف أول طريقة برقم حساب حقيقي.</p> : null}
          {paymentMethods.map((m) => (
            <div key={m.id} style={{ borderBottom: '1px solid #1e293b', padding: '10px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span>
                  <b>{m.name}</b>
                  <span dir="ltr"> — {m.accountNumber}</span>
                  {m.accountName ? <span className="muted"> — {m.accountName}</span> : null}
                  <span className="muted"> — {m.ownerId ? `التاجر: ${merchants.find((x) => x.id === m.ownerId)?.name ?? m.ownerId.slice(0, 8)}` : 'طرق المتجر'}</span>
                  <span className="muted"> — {m.visible ? 'ظاهرة' : 'مخفية'}</span>
                  {m.instructions ? <span className="muted"> — {m.instructions}</span> : null}
                </span>
                <span className="row-actions">
                  <button className="btn btn-sm" onClick={() => setEditMethod({ ...m })}>تعديل</button>
                  <button className="btn btn-sm" onClick={() => void toggleMethodVisible(m, false)}>{m.visible ? 'إخفاء' : 'إظهار'}</button>
                  <button className="btn btn-sm btn-danger" onClick={() => void deletePaymentMethod(m, false)}>حذف</button>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {ownerTab === 'wallets' && (
        <div>
          <div className="panel" style={{ overflowX: 'auto' }}>
            <h3>طلبات شحن المحفظة</h3>
            {topups.length === 0 ? <p className="muted">لا توجد طلبات شحن بعد.</p> : null}
            {topups.length > 0 ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>المستخدم</th>
                    <th>المبلغ</th>
                    <th>الطريقة</th>
                    <th>المرجع</th>
                    <th>التاريخ</th>
                    <th>الحالة</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {topups.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <b>{t.userName}</b>
                        {t.userPhone ? <span className="muted" dir="ltr"> — {t.userPhone}</span> : null}
                      </td>
                      <td>${t.amountUsd}</td>
                      <td>{t.method}</td>
                      <td>{t.reference || '—'}</td>
                      <td>{new Date(t.createdAt).toLocaleString('ar')}</td>
                      <td>
                        {t.status === 'pending' ? 'قيد المراجعة' : t.status === 'approved' ? 'مقبول' : 'مرفوض'}
                      </td>
                      <td>
                        {t.status === 'pending' ? (
                          <div className="row-actions">
                            <button className="btn btn-sm btn-primary" onClick={() => void reviewTopup(t.id, true)}>
                              قبول
                            </button>
                            <button className="btn btn-sm btn-danger" onClick={() => void reviewTopup(t.id, false)}>
                              رفض
                            </button>
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
          <div className="panel" style={{ marginTop: 12, overflowX: 'auto' }}>
            <h3>أرصدة المستخدمين</h3>
            {walletUsers.length === 0 ? <p className="muted">لا توجد محافظ بعد — تُنشأ المحفظة تلقائياً عند تسجيل أول مستخدم.</p> : null}
            {walletUsers.length > 0 ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>المستخدم</th>
                    <th>الرصيد</th>
                    <th>آخر تحديث</th>
                  </tr>
                </thead>
                <tbody>
                  {walletUsers.map((w) => (
                    <tr key={w.userId}>
                      <td>
                        <b>{w.userName}</b>
                        {w.userPhone ? <span className="muted" dir="ltr"> — {w.userPhone}</span> : null}
                      </td>
                      <td>${w.balanceUsd}</td>
                      <td>{new Date(w.updatedAt).toLocaleString('ar')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
        </div>
      )}

      {ownerTab === 'topup-codes' && (
        <div>
          <div className="panel">
            <h3>توليد أكواد شحن</h3>
            <p className="muted">ولّد أكواداً بقيمة موحدة ووزّعها على الزبائن؛ يستبدل الزبون الكود من حسابه فيُضاف المبلغ إلى رصيده فوراً. الكود يُستعمل مرة واحدة فقط.</p>
            <div className="form-grid two">
              <div className="field"><label>المبلغ بالدولار *</label><input inputMode="decimal" onChange={(e) => setGenAmount(Number(e.target.value) || 0)} type="number" value={genAmount || ''} /></div>
              <div className="field"><label>العدد (1 – 100) *</label><input inputMode="numeric" onChange={(e) => setGenCount(Number(e.target.value) || 0)} type="number" value={genCount || ''} /></div>
            </div>
            <button
              className="btn btn-primary"
              disabled={busy || !genAmount || genAmount <= 0 || !genCount || genCount < 1 || genCount > 100}
              onClick={() => void generateTopupCodes()}
              style={{ marginTop: 12 }}
            >
              توليد أكواد
            </button>
          </div>
          <div className="panel" style={{ marginTop: 12, overflowX: 'auto' }}>
            <h3>أكواد الشحن</h3>
            {topupCodes.length === 0 ? <p className="muted">لا توجد أكواد شحن بعد — ولّد أول دفعة من النموذج أعلاه.</p> : null}
            {topupCodes.length > 0 ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>الكود</th>
                    <th>المبلغ</th>
                    <th>الحالة</th>
                    <th>الاستعمال</th>
                    <th>أُنشئ في</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {topupCodes.map((c) => (
                    <tr key={c.id}>
                      <td dir="ltr"><b>{c.code}</b></td>
                      <td>${c.amountUsd}</td>
                      <td>
                        {c.status === 'unused' ? 'غير مستعمل' : c.status === 'used' ? 'مستعمل' : 'ملغي'}
                      </td>
                      <td>
                        {c.status === 'used' ? (
                          <span>
                            <b>{c.userName}</b>
                            {c.userPhone ? <span className="muted" dir="ltr"> — {c.userPhone}</span> : null}
                            {c.usedAt ? <span className="muted"> — {new Date(c.usedAt).toLocaleString('ar')}</span> : null}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>{new Date(c.createdAt).toLocaleString('ar')}</td>
                      <td>
                        {c.status === 'unused' ? (
                          <div className="row-actions">
                            <button className="btn btn-sm" onClick={() => void revokeTopupCode(c.id)}>
                              إلغاء
                            </button>
                            <button className="btn btn-sm btn-danger" onClick={() => void deleteTopupCode(c)}>
                              حذف
                            </button>
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
        </div>
      )}

      {ownerTab === 'discounts' && (
        <div>
          <div className="panel">
            <h3>{editDiscount?.id ? 'تعديل كود خصم' : 'إضافة كود خصم جديد'}</h3>
            {editDiscount ? (
              <div>
                <div className="form-grid two">
                  <div className="field">
                    <label>الكود * (يُحفظ بأحرف إنجليزية كبيرة)</label>
                    <input
                      dir="ltr"
                      onChange={(e) => setEditDiscount({ ...editDiscount, code: e.target.value.toUpperCase() })}
                      placeholder="مثال: WELCOME10"
                      value={editDiscount.code ?? ''}
                    />
                  </div>
                  <div className="field">
                    <label>نوع الخصم</label>
                    <select
                      onChange={(e) => setEditDiscount({ ...editDiscount, type: e.target.value as DiscountCode['type'] })}
                      value={editDiscount.type ?? 'percent'}
                    >
                      <option value="percent">نسبة مئوية %</option>
                      <option value="fixed">مبلغ ثابت بالدولار</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>{editDiscount.type === 'fixed' ? 'المبلغ بالدولار *' : 'النسبة % *'}</label>
                    <input
                      inputMode="decimal"
                      onChange={(e) => setEditDiscount({ ...editDiscount, value: Number(e.target.value) || 0 })}
                      type="number"
                      value={editDiscount.value ?? ''}
                    />
                  </div>
                  <div className="field">
                    <label>الحد الأدنى للطلب بالدولار (اختياري)</label>
                    <input
                      inputMode="decimal"
                      onChange={(e) => setEditDiscount({ ...editDiscount, minOrderUsd: e.target.value ? Number(e.target.value) : null })}
                      type="number"
                      value={editDiscount.minOrderUsd ?? ''}
                    />
                  </div>
                  <div className="field">
                    <label>تاريخ الانتهاء (اختياري)</label>
                    <input
                      onChange={(e) => setEditDiscount({ ...editDiscount, expiresAt: e.target.value || null })}
                      type="datetime-local"
                      value={editDiscount.expiresAt ? editDiscount.expiresAt.slice(0, 16) : ''}
                    />
                  </div>
                  <div className="field">
                    <label>حد الاستخدام (اختياري — فارغ = بلا حد)</label>
                    <input
                      inputMode="numeric"
                      onChange={(e) => setEditDiscount({ ...editDiscount, maxUses: e.target.value ? Number(e.target.value) : null })}
                      type="number"
                      value={editDiscount.maxUses ?? ''}
                    />
                  </div>
                </div>
                <label className="checkbox-row">
                  <input
                    checked={editDiscount.active ?? true}
                    onChange={(e) => setEditDiscount({ ...editDiscount, active: e.target.checked })}
                    type="checkbox"
                  />{' '}
                  نشط
                </label>
                <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                  <button className="btn btn-primary" disabled={busy} onClick={() => void saveDiscount()}>
                    حفظ
                  </button>
                  <button className="btn" onClick={() => setEditDiscount(null)}>
                    إلغاء
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="btn btn-primary"
                onClick={() => setEditDiscount({ type: 'percent', value: 10, active: true })}
              >
                + إضافة كود خصم
              </button>
            )}
          </div>
          <div className="panel" style={{ overflowX: 'auto' }}>
            <h3>أكواد الخصم</h3>
            {discountCodes.length === 0 ? <p className="muted">لا توجد أكواد خصم بعد.</p> : null}
            {discountCodes.length > 0 ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>الكود</th>
                    <th>الخصم</th>
                    <th>حد أدنى</th>
                    <th>الانتهاء</th>
                    <th>المتبقي</th>
                    <th>الاستخدام</th>
                    <th>الحالة</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {discountCodes.map((d) => (
                    <tr key={d.id}>
                      <td dir="ltr"><b>{d.code}</b></td>
                      <td>{d.type === 'percent' ? `${d.value}%` : `$${d.value}`}</td>
                      <td>{d.minOrderUsd != null ? `$${d.minOrderUsd}` : '—'}</td>
                      <td>{d.expiresAt ? new Date(d.expiresAt).toLocaleString('ar') : 'بلا انتهاء'}</td>
                      <td>{d.expiresAt ? formatRemaining(new Date(d.expiresAt).getTime() - Date.now()) : '—'}</td>
                      <td>
                        {d.usesCount}
                        {d.maxUses != null ? ` / ${d.maxUses}` : ''}
                      </td>
                      <td>
                        {d.active
                          ? d.expiresAt && new Date(d.expiresAt).getTime() < Date.now()
                            ? 'منتهي'
                            : 'نشط'
                          : 'ملغي'}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button className="btn btn-sm" onClick={() => setEditDiscount({ ...d })}>
                            تعديل
                          </button>
                          <button className="btn btn-sm" onClick={() => void toggleDiscountActive(d)}>
                            {d.active ? 'إلغاء' : 'تفعيل'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
        </div>
      )}

      {ownerTab === 'customers' && (
        <div className="panel">
          <h3>العملاء ({customers.length})</h3>
          <p className="muted">قراءة فقط — تُعرض بيانات المسجّلين وأرصدتهم وطلباتهم.</p>
          {customersError ? (
            <div className="error">
              {customersError} — طبّق ترحيل قاعدة البيانات (migration-2026-12-02-admin-features.sql) أولاً.
            </div>
          ) : null}
          <div className="field">
            <label>بحث بالاسم أو الهاتف أو البريد</label>
            <input onChange={(e) => setCustomerQuery(e.target.value)} placeholder="ابحث…" value={customerQuery} />
          </div>
          {customers.length === 0 && !customersError ? <p className="muted">لا يوجد عملاء مسجلون بعد.</p> : null}
          {(() => {
            const q = customerQuery.trim()
            const filtered = customers.filter(
              (c) => !q || `${c.name} ${c.phone} ${c.email ?? ''}`.includes(q),
            )
            if (q && filtered.length === 0) return <p className="muted">لا توجد نتائج مطابقة.</p>
            if (filtered.length === 0) return null
            return (
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>العميل</th>
                      <th>البريد</th>
                      <th>الرصيد</th>
                      <th>الطلبات</th>
                      <th>إجمالي المشتريات</th>
                      <th>مسجل منذ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <b>{c.name || '—'}</b>
                          {c.phone ? (
                            <span className="muted" dir="ltr"> — {c.phone}</span>
                          ) : null}
                        </td>
                        <td dir="ltr">{c.email ?? '—'}</td>
                        <td>${c.balanceUsd}</td>
                        <td>{c.ordersCount}</td>
                        <td>${c.totalSpentUsd}</td>
                        <td>{new Date(c.createdAt).toLocaleDateString('ar')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          })()}
        </div>
      )}

      {ownerTab === 'reviews' && (
        <div className="panel">
          <h3>تقييمات المنتجات ⭐</h3>
          <p className="muted">تظهر في المتجر فقط التقييمات المعتمدة — اعتمد أو ارفض كل تقييم وارد. التقييمات تبدأ فارغة؛ لا توجد تقييمات وهمية.</p>
          <div className="admin-tabs" style={{ marginBottom: 12 }}>
            {(
              [
                ['pending', `قيد المراجعة (${reviews.filter((r) => r.status === 'pending').length})`],
                ['approved', `معتمدة (${reviews.filter((r) => r.status === 'approved').length})`],
                ['rejected', `مرفوضة (${reviews.filter((r) => r.status === 'rejected').length})`],
                ['all', `الكل (${reviews.length})`],
              ] as const
            ).map(([f, label]) => (
              <button
                className={`admin-tab ${reviewFilter === f ? 'active' : ''}`}
                key={f}
                onClick={() => setReviewFilter(f)}
              >
                {label}
              </button>
            ))}
          </div>
          {reviews.filter((r) => reviewFilter === 'all' || r.status === reviewFilter).length === 0 ? (
            <p className="muted">لا توجد تقييمات هنا.</p>
          ) : null}
          {reviews
            .filter((r) => reviewFilter === 'all' || r.status === reviewFilter)
            .map((r) => {
              const product = products.find((p) => p.id === r.productId)
              const who = profileMap.get(r.userId)
              const whoLabel = who?.name || who?.phone || r.userId.slice(0, 8)
              return (
                <div key={r.id} style={{ borderBottom: '1px solid #1e293b', padding: '10px 0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span>
                      <b>{product?.nameAr ?? 'منتج محذوف'}</b> — {'★'.repeat(r.rating)}
                      {'☆'.repeat(5 - r.rating)} — {whoLabel}
                    </span>
                    <span className="muted">{new Date(r.createdAt).toLocaleString('ar')}</span>
                  </div>
                  {r.comment ? <p style={{ margin: '6px 0', fontSize: 14 }}>{r.comment}</p> : null}
                  {r.status === 'pending' ? (
                    <div className="row-actions" style={{ marginTop: 6 }}>
                      <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => void reviewDecision(r.id, 'approved')}>
                        ✅ اعتماد
                      </button>
                      <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => void reviewDecision(r.id, 'rejected')}>
                        ❌ رفض
                      </button>
                    </div>
                  ) : (
                    <span className="muted" style={{ fontSize: 12 }}>
                      {r.status === 'approved' ? 'معتمد — يظهر في المتجر' : 'مرفوض'}
                    </span>
                  )}
                </div>
              )
            })}
        </div>
      )}

      {ownerTab === 'reports' && (
        <div>
          <div className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0 }}>تقارير المبيعات</h3>
              <span className="row-actions">
                {(
                  [
                    ['today', 'اليوم'],
                    ['7d', 'آخر 7 أيام'],
                    ['30d', 'آخر 30 يوم'],
                    ['all', 'كل الوقت'],
                  ] as const
                ).map(([p, label]) => (
                  <button
                    key={p}
                    className={`btn btn-sm ${reportPeriod === p ? 'btn-primary' : ''}`}
                    onClick={() => setReportPeriod(p)}
                  >
                    {label}
                  </button>
                ))}
                <button className="btn btn-sm" onClick={exportReportCsv}>
                  ⬇ تصدير CSV
                </button>
              </span>
            </div>
            <div className="stat-cards" style={{ marginTop: 14 }}>
              <div className="stat-card stat-revenue">
                <span className="stat-icon"><AdminSvg size={26}><IcoBanknote /></AdminSvg></span>
                <b>${reportStats.revenue.toFixed(2)}</b>
                <span>
                  الإيراد
                  {settings?.exchangeRate
                    ? ` (≈ ${Math.round(reportStats.revenue * settings.exchangeRate).toLocaleString('en-US')} جنيه)`
                    : ''}
                </span>
              </div>
              <div className="stat-card stat-new">
                <span className="stat-icon"><AdminSvg size={26}><IcoReceipt /></AdminSvg></span>
                <b>{reportStats.count}</b>
                <span>
                  عدد الطلبات
                  {reportStats.cancelled > 0 ? ` (${reportStats.cancelled} ملغاة)` : ''}
                </span>
              </div>
              <div className="stat-card stat-week">
                <span className="stat-icon"><AdminSvg size={26}><IcoCalculator /></AdminSvg></span>
                <b>${reportStats.avg.toFixed(2)}</b>
                <span>متوسط قيمة الطلب</span>
              </div>
              <div className="stat-card stat-topups">
                <span className="stat-icon"><AdminSvg size={26}><IcoTag /></AdminSvg></span>
                <b>${reportStats.discount.toFixed(2)}</b>
                <span>إجمالي الخصومات</span>
              </div>
            </div>
            <p className="muted" style={{ fontSize: 12 }}>
              التقارير مبنية على الطلبات المحمّلة (آخر 100 طلب) — الإيراد من الطلبات غير الملغاة.
            </p>
          </div>
          <div className="panel">
            <h3>أكثر المنتجات مبيعاً</h3>
            {topProducts.length === 0 ? (
              <p className="muted">لا توجد مبيعات في هذه الفترة.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>المنتج</th>
                    <th>الكمية</th>
                    <th>الإيراد</th>
                  </tr>
                </thead>
                <tbody>
                  {topProducts.map((p) => (
                    <tr key={p.name}>
                      <td><b>{p.name}</b></td>
                      <td>{p.qty}</td>
                      <td>${p.revenue.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="panel">
            <h3>أكثر التجار مبيعاً</h3>
            {topMerchants.length === 0 ? (
              <p className="muted">لا توجد مبيعات في هذه الفترة.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>التاجر</th>
                    <th>عدد الطلبات</th>
                    <th>الإيراد</th>
                  </tr>
                </thead>
                <tbody>
                  {topMerchants.map((m) => (
                    <tr key={m.name}>
                      <td><b>{m.name}</b></td>
                      <td>{m.orders}</td>
                      <td>${m.revenue.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {ownerTab === 'log' && (
        <div>
          <div className="panel">
            <h3>سجل النشاط</h3>
            {log.length === 0 ? <p className="muted">لا توجد إجراءات مسجلة بعد.</p> : null}
            {log.map((e) => (
              <div key={e.id} style={{ borderBottom: '1px solid #1e293b', padding: '8px 0', fontSize: 13 }}>
                <b>{e.action}</b> — {e.detail ?? ''}
                <div className="muted">{new Date(e.createdAt).toLocaleString('ar')}</div>
              </div>
            ))}
          </div>
          <div className="panel" style={{ marginTop: 12 }}>
            <h3>سجل نشاط التجار</h3>
            <p className="muted">حفظ منتج / تغيير سعر صرف / حذف منتج … من لوحات التجار (تُسجَّل خادمياً عبر log_merchant_activity).</p>
            {merchantActivity.length === 0 ? <p className="muted">لا يوجد نشاط مسجل من التجار بعد.</p> : null}
            {merchantActivity.map((e) => {
              const name = merchants.find((m) => m.id === e.merchantId)?.name ?? e.merchantId.slice(0, 8)
              return (
                <div key={e.id} style={{ borderBottom: '1px solid #1e293b', padding: '8px 0', fontSize: 13 }}>
                  <b>{name}</b> — {e.action} — {e.details}
                  <div className="muted">{new Date(e.createdAt).toLocaleString('ar')}</div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {ownerTab === 'code' && (
        <div className="panel">
          <h3>تغيير رمز الأدمن</h3>
          <p className="muted">الرمز الجديد 8 أحرف على الأقل. بعد التغيير تُبطل كل الجلسات وستحتاج لتسجيل الدخول بالرمز الجديد.</p>
          <div className="form-grid two">
            <div className="field"><label>الرمز الحالي</label><input onChange={(e) => setCode(e.target.value)} type="password" value={code} /></div>
            <div className="field"><label>الرمز الجديد (8 أحرف على الأقل)</label><input onChange={(e) => setNewCode(e.target.value)} type="password" value={newCode} /></div>
          </div>
          <button className="btn btn-primary" disabled={busy || newCode.length < 8 || !code} onClick={() => void changeCode()} style={{ marginTop: 12 }}>تغيير الرمز</button>
        </div>
      )}
      </div>
    </div>
  )
}

function OrdersTable({
  orders,
  onStatus,
  exchangeRate,
  paymentMethods,
}: {
  orders: Order[]
  onStatus: (id: string, status: OrderStatus) => void
  /** سعر الصرف الحالي (للفاتورة) — قد يكون null قبل تحميل الإعدادات */
  exchangeRate: number | null
  /** طرق الدفع (لعرض اسم الطريقة المختارة) — للتاجر: طرقه + طرق المتجر */
  paymentMethods: PaymentMethod[]
}) {
  const statuses: OrderStatus[] = ['new', 'preparing', 'delivering', 'done', 'cancelled']
  const [query, setQuery] = useState('')
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null)
  const filtered = orders.filter((o) => {
    const q = query.trim().replace(/#/g, '').toUpperCase()
    if (!q) return true
    return o.id.slice(0, 8).toUpperCase().includes(q)
  })
  return (
    <>
    <div className="panel">
      <h3>الطلبات</h3>
      {orders.length === 0 ? (
        <p className="muted">لا توجد طلبات بعد — الطلبات التي يؤكدها الزبائن من السلة تظهر هنا.</p>
      ) : (
        <div className="field">
          <label>بحث برقم الطلب</label>
          <input
            dir="ltr"
            onChange={(e) => setQuery(e.target.value)}
            placeholder="#XXXXXXXX"
            value={query}
          />
        </div>
      )}
      {orders.length > 0 && filtered.length === 0 ? (
        <p className="muted">لا توجد طلبات مطابقة لهذا الرقم.</p>
      ) : null}
      {filtered.map((o) => (
        <div key={o.id} style={{ borderBottom: '1px solid #1e293b', padding: '12px 0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <span>
              <b>طلب #{o.id.slice(0, 8).toUpperCase()}</b> — {o.customerName}
              <span className="muted" dir="ltr"> — {o.customerPhone}</span>
            </span>
            <span className="muted">{new Date(o.createdAt).toLocaleString('ar')}</span>
          </div>
          {o.customerEmail ? (
            <div style={{ fontSize: 12, marginTop: 4 }} className="muted">
              حساب الزبون: <span dir="ltr">{o.customerEmail}</span>
              {o.userId ? <span dir="ltr"> — {o.userId.slice(0, 8)}</span> : null}
            </div>
          ) : (
            <div style={{ fontSize: 12, marginTop: 4 }} className="muted">
              بدون حساب مسجَّل — طلب قبل إلزام تسجيل الدخول
            </div>
          )}
          <div style={{ fontSize: 13, marginTop: 6 }}>
            {o.items.map((it, i) => (
              <div key={i}>
                • {it.name} × {it.qty}
                {it.note ? ` — الفئة: ${it.note}` : ''}
                {it.price_usd != null ? ` — $${it.price_usd}` : ' — السعر يتأكد في الخاص'}
              </div>
            ))}
          </div>
          {(() => {
            const method = o.paymentMethodId
              ? paymentMethods.find((m) => m.id === o.paymentMethodId) ?? null
              : null
            if (!method && !o.receiptUrl) return null
            return (
              <div style={{ fontSize: 13, marginTop: 8 }}>
                {method ? (
                  <div>
                    💳 طريقة الدفع: <b>{method.name}</b>
                    <span dir="ltr"> — {method.accountNumber}</span>
                    {method.accountName ? <span className="muted"> — {method.accountName}</span> : null}
                  </div>
                ) : null}
                {o.receiptUrl ? (
                  <div style={{ marginTop: 6 }}>
                    🧾 إشعار التحويل —{' '}
                    <a href={o.receiptUrl} rel="noreferrer" target="_blank">
                      عرض الصورة كاملة
                    </a>
                    <img
                      alt="صورة إشعار التحويل"
                      src={o.receiptUrl}
                      style={{ maxWidth: 220, borderRadius: 12, display: 'block', marginTop: 6 }}
                    />
                  </div>
                ) : null}
              </div>
            )
          })()}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span>
              <b>الإجمالي: ${o.totalUsd}</b>
              {o.totalSdg != null ? <span className="muted"> (≈ {Math.round(o.totalSdg).toLocaleString('en-US')} جنيه)</span> : null}
              {o.discountUsd != null && o.discountUsd > 0 ? (
                <span className="muted">
                  {' '}— خصم ${o.discountUsd}
                  {o.discountCode ? <span dir="ltr"> ({o.discountCode})</span> : ''}
                </span>
              ) : null}
            </span>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              الحالة:
              <select onChange={(e) => onStatus(o.id, e.target.value as OrderStatus)} value={o.status}>
                {statuses.map((s) => (
                  <option key={s} value={s}>{ORDER_STATUS_LABELS[s]}</option>
                ))}
              </select>
            </label>
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button className="btn btn-sm" onClick={() => setInvoiceOrder(o)}>
                🧾 فاتورة
              </button>
              {o.customerPhone ? (
                <a
                  className="btn btn-sm"
                  href={waLink(
                    o.customerPhone,
                    `السلام عليكم، هذا متجر الرواد شوب بخصوص طلبك رقم #${o.id.slice(0, 8).toUpperCase()}. الحالة الجديدة: ${ORDER_STATUS_LABELS[o.status] ?? o.status}. شكراً لثقتك.`,
                  )}
                  rel="noreferrer"
                  target="_blank"
                >
                  📱 إرسال واتساب
                </a>
              ) : (
                <span className="muted" style={{ fontSize: 12 }}>لا يوجد رقم واتساب للزبون</span>
              )}
            </span>
          </div>
        </div>
      ))}
    </div>
      {invoiceOrder ? (
        <Invoice exchangeRate={exchangeRate} onClose={() => setInvoiceOrder(null)} order={invoiceOrder} />
      ) : null}
    </>
  )
}
