import { useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { formatSdg, formatUsd } from '../lib/format'
import { loadLoyaltyBalance, rowToOrder } from '../lib/store'
import { supabase } from '../lib/supabase'
import { ORDER_STATUS_LABELS, type Order, type Product, type Settings } from '../lib/types'
import type { Currency } from '../lib/currency'
import { Invoice } from './Invoice'
import { ProductCard } from './ProductCard'

/** صفحة «حسابي»: الملف الشخصي (الاسم ورقم الواتساب) + نقاط الولاء + المفضلة + طلباتي + رابط المحفظة. */
export function AccountPage({
  user,
  settings,
  currency,
  products,
  wishlist,
  onBack,
  onGoLogin,
  onGoWallet,
  onGoTrack,
  onOpenProduct,
  onToggleWishlist,
}: {
  user: User | null
  settings: Settings
  currency: Currency
  products: Product[]
  wishlist: string[]
  onBack: () => void
  onGoLogin: () => void
  onGoWallet: () => void
  onGoTrack: (num: string) => void
  onOpenProduct: (slug: string) => void
  onToggleWishlist: (slug: string) => void
}) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [orders, setOrders] = useState<Order[]>([])
  const [paidMap, setPaidMap] = useState<Record<string, boolean>>({})
  const [points, setPoints] = useState<number | null>(null)
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null)

  const wishlistedProducts = products.filter((p) => wishlist.includes(p.id))
  const redeemRate = settings.loyaltyRedeemRate ?? 100

  useEffect(() => {
    if (!user || !supabase) return
    let alive = true
    void loadLoyaltyBalance().then((pts) => {
      if (alive) setPoints(pts)
    })
    return () => {
      alive = false
    }
  }, [user])

  useEffect(() => {
    if (!user || !supabase) return
    let alive = true
    void (async () => {
      const [p, o] = await Promise.all([
        supabase.from('profiles').select('name, phone').eq('id', user.id).maybeSingle(),
        supabase
          .from('orders')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(50),
      ])
      if (!alive) return
      if (p.error) {
        setError('تعذّر تحميل بيانات الحساب — قد يكون تحديث قاعدة البيانات لم يُطبَّق بعد.')
      } else if (p.data) {
        setName(String((p.data as { name?: unknown }).name ?? ''))
        setPhone(String((p.data as { phone?: unknown }).phone ?? ''))
      }
      if (!o.error && o.data) {
        const rows = o.data as Record<string, unknown>[]
        setOrders(rows.map(rowToOrder))
        const pm: Record<string, boolean> = {}
        for (const r of rows) pm[String(r.id)] = Boolean(r.paid_via_wallet)
        setPaidMap(pm)
      }
    })()
    return () => {
      alive = false
    }
  }, [user])

  const saveProfile = async () => {
    if (!user || !supabase) return
    setSaving(true)
    setNotice('')
    setError('')
    const { error } = await supabase
      .from('profiles')
      .upsert({ id: user.id, name: name.trim(), phone: phone.trim() })
    setSaving(false)
    if (error) setError('تعذّر حفظ الملف الشخصي — تحقق من الاتصال وحاول مرة أخرى.')
    else setNotice('تم حفظ بياناتك.')
  }

  return (
    <div className="detail">
      <button className="back-btn" onClick={onBack}>→ رجوع للمتجر</button>
      <h1 style={{ textAlign: 'right' }}>👤 حسابي</h1>

      {!user ? (
        <div className="panel">
          <p className="muted">سجّل الدخول أولاً لعرض حسابك وطلباتك ومحفظتك.</p>
          <button className="btn btn-primary btn-block" onClick={onGoLogin}>
            تسجيل الدخول
          </button>
        </div>
      ) : (
        <>
          {error ? <div className="error">{error}</div> : null}
          {notice ? <div className="success">{notice}</div> : null}

          <div className="panel">
            <h3>الملف الشخصي</h3>
            <p className="muted">البريد: <span dir="ltr">{user.email ?? '—'}</span></p>
            <div className="form-grid two">
              <div className="field">
                <label>الاسم</label>
                <input onChange={(e) => setName(e.target.value)} placeholder="اسمك الكامل" value={name} />
              </div>
              <div className="field">
                <label>رقم الواتساب</label>
                <input dir="ltr" inputMode="tel" onChange={(e) => setPhone(e.target.value)} placeholder="2499XXXXXXXX" value={phone} />
              </div>
            </div>
            <button className="btn btn-primary" disabled={saving} onClick={() => void saveProfile()} style={{ marginTop: 12 }}>
              {saving ? 'جارٍ الحفظ…' : 'حفظ البيانات'}
            </button>
            <div className="wallet-balance" style={{ marginTop: 12 }}>
              <span className="muted">⭐ نقاط الولاء</span>
              <b>{points != null ? `${points.toLocaleString('en-US')} نقطة` : '—'}</b>
              {points != null && points > 0 ? (
                <span className="muted">
                  ≈ {formatUsd(Math.floor(points / redeemRate))} رصيد محفظة — تُستبدل من صفحة المحفظة
                  ({redeemRate} نقطة = $1)
                </span>
              ) : (
                <span className="muted">
                  اكسب {settings.loyaltyEarnPerUsd ?? 1} نقطة لكل $1 من طلباتك المؤكدة
                </span>
              )}
            </div>
            <div style={{ marginTop: 10 }}>
              <button className="btn btn-block" onClick={onGoWallet}>💳 محفظتي</button>
            </div>
          </div>

          <div className="panel">
            <h3>❤️ المفضلة ({wishlistedProducts.length})</h3>
            {wishlistedProducts.length === 0 ? (
              <p className="muted">لا توجد منتجات في مفضلتك بعد — اضغط قلب 🤍 على أي منتج لحفظه هنا.</p>
            ) : (
              <div className="grid">
                {wishlistedProducts.map((p) => (
                  <ProductCard
                    currency={currency}
                    key={p.slug}
                    onOpen={onOpenProduct}
                    onToggleWishlist={onToggleWishlist}
                    product={p}
                    settings={settings}
                    wishlisted
                  />
                ))}
              </div>
            )}
          </div>

          <div className="panel">
            <h3>طلباتي</h3>
            {orders.length === 0 ? (
              <p className="muted">لا توجد طلبات بعد — الطلبات التي تؤكدها من السلة تظهر هنا.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>رقم الطلب</th>
                    <th>التاريخ</th>
                    <th>المجموع</th>
                    <th>الحالة</th>
                    <th>تتبع</th>
                    <th>فاتورة</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td dir="ltr">#{o.id.slice(0, 8).toUpperCase()}</td>
                      <td>{new Date(o.createdAt).toLocaleDateString('ar')}</td>
                      <td>
                        {formatUsd(o.totalUsd)}
                        {o.totalSdg != null ? <div style={{ fontSize: 11, color: '#94a3b8' }}>≈ {formatSdg(o.totalSdg)}</div> : null}
                        {paidMap[o.id] ? <div style={{ fontSize: 11, color: '#22c55e' }}>مدفوع من المحفظة</div> : null}
                      </td>
                      <td>{ORDER_STATUS_LABELS[o.status] ?? o.status}</td>
                      <td>
                        <button className="btn btn-sm" onClick={() => onGoTrack(o.id.slice(0, 8).toUpperCase())}>
                          تتبع
                        </button>
                      </td>
                      <td>
                        <button className="btn btn-sm" onClick={() => setInvoiceOrder(o)}>
                          🧾 فاتورة
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
      {invoiceOrder ? (
        <Invoice exchangeRate={settings.exchangeRate} onClose={() => setInvoiceOrder(null)} order={invoiceOrder} />
      ) : null}
    </div>
  )
}
