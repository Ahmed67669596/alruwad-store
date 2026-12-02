import { useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { formatSdg, formatUsd, waLink } from '../lib/format'
import { priceMain, priceSub, type Currency } from '../lib/currency'
import { loadPaymentMethods, submitOrder, uploadReceipt } from '../lib/store'
import { supabase } from '../lib/supabase'
import type { CartLine, OrderItem, PaymentMethod, Product, Settings } from '../lib/types'
import { OfferCountdown } from './OfferCountdown'

export function CartPage({
  lines,
  products,
  settings,
  currency,
  user,
  onQty,
  onRemove,
  onClear,
  onBack,
  onGoLogin,
  onGoWallet,
  onGoTrack,
}: {
  lines: CartLine[]
  products: Product[]
  settings: Settings
  currency: Currency
  user: User | null
  onQty: (slug: string, note: string, qty: number) => void
  onRemove: (slug: string, note: string) => void
  onClear: () => void
  onBack: () => void
  onGoLogin: () => void
  onGoWallet: () => void
  onGoTrack: (num: string) => void
}) {
  const bySlug = new Map(products.map((p) => [p.slug, p]))
  const pricedLines = lines.filter((l) => bySlug.get(l.slug)?.priceUsd != null)
  const totalUsd = pricedLines.reduce(
    (n, l) => n + (bySlug.get(l.slug)?.priceUsd ?? 0) * l.qty,
    0,
  )
  const totalSdg =
    settings.exchangeRate != null ? totalUsd * settings.exchangeRate : null
  const hasUnpriced = lines.some((l) => bySlug.get(l.slug)?.priceUsd == null)

  const [custName, setCustName] = useState('')
  const [custPhone, setCustPhone] = useState('')
  const [placing, setPlacing] = useState(false)
  const [placedId, setPlacedId] = useState<string | null>(null)
  const [paidViaWallet, setPaidViaWallet] = useState(false)
  const [placeError, setPlaceError] = useState('')
  const [balance, setBalance] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)
  const [loginBusy, setLoginBusy] = useState(false)
  const [loginError, setLoginError] = useState('')

  // طرق الدفع الظاهرة: طرق المتجر + طرق تجّار منتجات السلة فقط.
  // إن كانت السلة من تاجر واحد تظهر طرقه مع طرق المتجر؛ وإن تعدد التجّار
  // تظهر طرق كل تجّار السلة — والزبون يختار الطريقة التي حوّل عليها.
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([])
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null)
  const [receiptFile, setReceiptFile] = useState<File | null>(null)
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null)
  const [receiptUploading, setReceiptUploading] = useState(false)
  const [receiptAttached, setReceiptAttached] = useState(false)

  useEffect(() => {
    void loadPaymentMethods().then(setPaymentMethods)
  }, [])

  const cartOwnerIds = useMemo(
    () =>
      new Set(
        lines
          .map((l) => bySlug.get(l.slug)?.ownerId ?? null)
          .filter((o): o is string => o !== null),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, products],
  )
  const applicableMethods = paymentMethods.filter(
    (m) => m.ownerId === null || cartOwnerIds.has(m.ownerId),
  )
  const selectedMethod = applicableMethods.find((m) => m.id === selectedMethodId) ?? null

  const onReceiptFile = (f: File | null) => {
    setReceiptFile(f)
    setReceiptAttached(false)
    if (receiptPreview) URL.revokeObjectURL(receiptPreview)
    setReceiptPreview(f ? URL.createObjectURL(f) : null)
  }

  // كود الخصم: يُتحقق منه خادمياً (validate_discount_code) ويُخصم من الإجمالي
  const [discountInput, setDiscountInput] = useState('')
  const [discountCode, setDiscountCode] = useState<string | null>(null)
  const [discountUsd, setDiscountUsd] = useState(0)
  const [discountMsg, setDiscountMsg] = useState('')
  const [discountErr, setDiscountErr] = useState('')
  const [discountApplying, setDiscountApplying] = useState(false)

  // الإجمالي بعد الخصم — هو ما يُحفظ في الطلب وما يُدفع من المحفظة
  const effUsd = Math.max(0, totalUsd - discountUsd)
  const effSdg = settings.exchangeRate != null ? effUsd * settings.exchangeRate : null

  const applyDiscount = async () => {
    if (!supabase || !discountInput.trim() || totalUsd <= 0) return
    setDiscountApplying(true)
    setDiscountErr('')
    setDiscountMsg('')
    try {
      const { data, error } = await supabase.rpc('validate_discount_code', {
        p_code: discountInput.trim(),
        p_total_usd: totalUsd,
      })
      if (error) {
        setDiscountErr('تعذّر التحقق من الكود — حاول مرة أخرى')
        return
      }
      const res = data as { ok?: boolean; discount_usd?: number; error?: string } | null
      if (!res?.ok) {
        setDiscountErr(res?.error ?? 'كود الخصم غير صحيح')
        return
      }
      setDiscountCode(discountInput.trim().toUpperCase())
      setDiscountUsd(Number(res.discount_usd ?? 0))
      setDiscountMsg(`تم تطبيق الخصم: -$${Number(res.discount_usd ?? 0)}`)
    } finally {
      setDiscountApplying(false)
    }
  }

  const removeDiscount = () => {
    setDiscountCode(null)
    setDiscountUsd(0)
    setDiscountInput('')
    setDiscountMsg('')
    setDiscountErr('')
  }

  /** بعد تأكيد الطلب: سجّل استخدام الكود مرة واحدة (صامت عند الفشل — الطلب نفسه مسجَّل) */
  const recordDiscountUse = async () => {
    if (!supabase || !discountCode) return
    try {
      await supabase.rpc('use_discount_code', { p_code: discountCode })
    } catch {
      /* تجاهل — الاستخدام يُراجَع من اللوحة */
    }
  }

  const orderNum = placedId ? placedId.slice(0, 8).toUpperCase() : ''

  const copyOrderNumber = async () => {
    try {
      await navigator.clipboard.writeText(`#${orderNum}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setPlaceError('تعذّر النسخ — انسخ الرقم يدوياً.')
    }
  }

  // رصيد المحفظة للمستخدم المسجل (صامت عند غياب الجدول قبل تطبيق الترحيل)
  useEffect(() => {
    if (!user || !supabase) {
      setBalance(null)
      return
    }
    let alive = true
    void supabase
      .from('wallets')
      .select('balance_usd')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return
        if (error) {
          setBalance(null)
          return
        }
        setBalance(data ? Number(data.balance_usd ?? 0) : 0)
      })
    return () => {
      alive = false
    }
  }, [user])

  const phoneDigits = custPhone.replace(/[^\d]/g, '')
  const canConfirm = user != null && custName.trim().length >= 2 && phoneDigits.length >= 9 && !placing
  const canPayWallet =
    user != null && effUsd > 0 && balance != null && balance >= effUsd && !placing

  /** حفظ وجهة العودة إلى السلة قبل مغادرة صفحة الدخول
   * (يقرأها App عند حدث SIGNED_IN ويعيد الزبون إلى السلة) */
  const rememberCartReturn = () => {
    try {
      localStorage.setItem('alruwad-return-to', '/cart')
    } catch {
      /* تجاهل — العودة للسلة ميزة إضافية فقط */
    }
  }

  /** الدخول بجوجل مباشرة من السلة — بعد الدخول يعود الزبون إلى السلة */
  const loginWithGoogle = async () => {
    if (!supabase) return
    rememberCartReturn()
    setLoginBusy(true)
    setLoginError('')
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: 'https://alrwad-shop.vercel.app/' },
    })
    setLoginBusy(false)
    if (error) setLoginError('تسجيل الدخول بجوجل غير مفعّل بعد — جرّب البريد الإلكتروني.')
  }

  /** الدخول بالإيميل: إلى صفحة الدخول (فيها نموذج البريد) ثم عودة للسلة */
  const goEmailLogin = () => {
    rememberCartReturn()
    onGoLogin()
  }

  const buildItems = (): OrderItem[] =>
    lines
      .map((l) => {
        const p = bySlug.get(l.slug)
        if (!p) return null
        return {
          product_id: p.id,
          name: p.nameAr,
          price_usd: p.priceUsd,
          qty: l.qty,
          note: l.note || undefined,
        } as OrderItem
      })
      .filter((x): x is OrderItem => x !== null)

  const confirmOrder = async () => {
    // لا طلب بلا مستخدم مسجَّل — اللوحة نفسها لا تظهر للضيف، وهذا حاجز ثانٍ
    if (!canConfirm || !user) return
    setPlacing(true)
    setPlaceError('')
    // ارفع صورة الإشعار أولاً (إن أُرفقت) ثم أنشئ الطلب برابطها؛
    // فشل الرفع لا يلغي الطلب — يُسجَّل بلا إشعار ويُرفق لاحقاً من التتبع.
    let receiptUrl: string | null = null
    if (receiptFile) {
      setReceiptUploading(true)
      const up = await uploadReceipt(receiptFile)
      setReceiptUploading(false)
      if (up.ok) {
        receiptUrl = up.url
        setReceiptAttached(true)
      } else {
        setPlaceError(`${up.error} — تم تسجيل طلبك بلا إشعار، ويمكنك إرفاقه لاحقاً من صفحة تتبع الطلب.`)
      }
    }
    const res = await submitOrder({
      customerName: custName.trim(),
      customerPhone: phoneDigits,
      items: buildItems(),
      totalUsd: effUsd,
      totalSdg: effSdg,
      userId: user.id,
      customerEmail: user.email ?? null,
      discountCode,
      discountUsd,
      paymentMethodId: selectedMethod?.id ?? null,
      receiptUrl,
    })
    setPlacing(false)
    if (!res.ok) {
      setPlaceError(res.error)
      return
    }
    if (res.discountSaved) void recordDiscountUse()
    setPlacedId(res.id)
    setPaidViaWallet(false)
    onClear()
  }

  /** الدفع من المحفظة: يُنشئ الطلب أولاً ثم يخصم المبلغ عبر دالة pay_with_wallet */
  const confirmWithWallet = async () => {
    if (!canPayWallet || !user || !supabase) return
    setPlacing(true)
    setPlaceError('')
    const res = await submitOrder({
      customerName: custName.trim() || user.email || 'عميل',
      customerPhone: phoneDigits || '',
      items: buildItems(),
      totalUsd: effUsd,
      totalSdg: effSdg,
      userId: user.id,
      customerEmail: user.email ?? null,
      discountCode,
      discountUsd,
    })
    if (!res.ok) {
      setPlacing(false)
      setPlaceError(res.error)
      return
    }
    if (res.discountSaved) void recordDiscountUse()
    const { data, error } = await supabase.rpc('pay_with_wallet', { p_order_id: res.id })
    setPlacing(false)
    const rpc = data as { ok?: boolean; error?: string } | null
    if (error || !rpc?.ok) {
      // الطلب مسجَّل أصلاً؛ الدفع من المحفظة فقط هو ما تعذّر — يبقى طلباً عادياً
      setPlacedId(res.id)
      setPaidViaWallet(false)
      setPlaceError(
        rpc?.error ?? 'تعذّر الدفع من المحفظة — تم تسجيل طلبك وسنراسلك للتأكيد والدفع.',
      )
      onClear()
      return
    }
    setPlacedId(res.id)
    setPaidViaWallet(true)
    onClear()
  }

  return (
    <div className="detail">
      <button className="back-btn" onClick={onBack}>→ رجوع للمتجر</button>
      <h1 style={{ textAlign: 'right' }}>🛒 السلة</h1>
      {placedId ? (
        <div className="panel">
          <h3>✅ تم تأكيد طلبك{paidViaWallet ? ' والدفع من المحفظة' : ''}</h3>
          {placeError ? <div className="error">{placeError}</div> : null}
          <div className="order-number-box">
            <div className="order-label">رقم طلبك — احتفظ به لتتبع طلبك</div>
            <div className="order-number">#{orderNum}</div>
            <div className="order-actions">
              <button className="btn btn-sm" onClick={() => void copyOrderNumber()}>
                {copied ? 'تم النسخ ✓' : 'انسخ الرقم'}
              </button>
              <button className="btn btn-sm" onClick={() => onGoTrack(orderNum)}>
                تتبع طلبك بهذا الرقم
              </button>
            </div>
          </div>
          <p>
            {paidViaWallet
              ? 'تم خصم المبلغ من رصيد محفظتك — احتفظ برقم الطلب للمتابعة.'
              : 'احتفظ برقم الطلب — سنراسلك على واتساب للتأكيد والدفع.'}
            {receiptAttached ? ' تم إرفاق صورة إشعار التحويل ✓ — سيراجعها الأدمن.' : ''}
          </p>
          <a className="btn btn-wa btn-block" href={waLink(settings.whatsapp, `مرحباً الرواد شوب، أحتاج مساعدة بخصوص طلبي #${placedId.slice(0, 8).toUpperCase()}.`)} rel="noreferrer" target="_blank">
            تواصل مع الدعم
          </a>
          <div style={{ marginTop: 10 }}>
            <button className="btn btn-block" onClick={onBack}>متابعة التصفح</button>
          </div>
        </div>
      ) : lines.length === 0 ? (
        <div className="empty">
          سلتك فارغة… لسّه ما اخترت شيئاً؟
          <br />
          تصفح المنتجات وأضف ما يعجبك — والأسعار واضحة قدامك.
        </div>
      ) : (
        <>
          <OfferCountdown />

          {lines.map((l) => {
            const p = bySlug.get(l.slug)
            if (!p) return null
            const lineUsd = p.priceUsd != null ? p.priceUsd * l.qty : null
            return (
              <div className="cart-line" key={`${l.slug}::${l.note}`}>
                {p.imageUrl ? (
                  <img alt={p.nameAr} src={p.imageUrl} />
                ) : (
                  <span className="mini-mark">{p.markLetter ?? 'R'}</span>
                )}
                <div className="cart-line-info">
                  <b>{p.nameAr}</b>
                  {l.note ? <small>الفئة: {l.note}</small> : null}
                  <small>
                    {p.priceUsd != null
                      ? priceMain(p.priceUsd, p.priceKind, currency, settings.exchangeRate)
                      : 'السعر يتأكد في الخاص'}
                    {p.priceNote ? ` — ${p.priceNote}` : ''}
                  </small>
                  <div className="qty-row" style={{ marginTop: 8 }}>
                    <button className="qty-btn" onClick={() => onQty(l.slug, l.note, l.qty - 1)} style={{ width: 40, height: 40, fontSize: 18 }}>−</button>
                    <span className="qty-val" style={{ fontSize: 16 }}>{l.qty}</span>
                    <button className="qty-btn" onClick={() => onQty(l.slug, l.note, l.qty + 1)} style={{ width: 40, height: 40, fontSize: 18 }}>+</button>
                    <button
                      onClick={() => onRemove(l.slug, l.note)}
                      style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: 13, fontWeight: 700 }}
                    >
                      حذف
                    </button>
                  </div>
                </div>
                <div className="cart-line-price">
                  {lineUsd != null ? priceMain(lineUsd, 'exact', currency, settings.exchangeRate) : '—'}
                  {(() => {
                    const sub = lineUsd != null ? priceSub(lineUsd, 'exact', currency, settings.exchangeRate) : null
                    return sub ? <div style={{ fontSize: 11, color: '#a3b1c2' }}>{sub}</div> : null
                  })()}
                </div>
              </div>
            )
          })}

          {/* كود خصم */}
          {totalUsd > 0 ? (
            <div className="panel" style={{ marginTop: 16 }}>
              <h3>🏷️ كود خصم</h3>
              {discountCode ? (
                <div>
                  <p className="success" style={{ margin: 0 }}>
                    الكود <b dir="ltr">{discountCode}</b> مطبّق — خصم <b>${discountUsd}</b>
                  </p>
                  <button className="btn btn-sm" onClick={removeDiscount} style={{ marginTop: 8 }}>
                    إزالة الكود
                  </button>
                </div>
              ) : (
                <div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      dir="ltr"
                      onChange={(e) => setDiscountInput(e.target.value.toUpperCase())}
                      onKeyDown={(e) => e.key === 'Enter' && void applyDiscount()}
                      placeholder="مثال: WELCOME10"
                      style={{ flex: 1, minWidth: 160 }}
                      value={discountInput}
                    />
                    <button
                      className="btn btn-primary"
                      disabled={discountApplying || !discountInput.trim()}
                      onClick={() => void applyDiscount()}
                    >
                      {discountApplying ? 'جارٍ التحقق…' : 'تطبيق'}
                    </button>
                  </div>
                  {discountErr ? <div className="error" style={{ marginTop: 8 }}>{discountErr}</div> : null}
                  {discountMsg ? <div className="success" style={{ marginTop: 8 }}>{discountMsg}</div> : null}
                </div>
              )}
            </div>
          ) : null}

          <div className="totals">
            <div><span>عدد المنتجات</span><b>{lines.reduce((n, l) => n + l.qty, 0)}</b></div>
            {totalUsd > 0 ? (
              <>
                <div>
                  <span>الإجمالي {currency === 'SDG' ? 'بالجنيه' : 'بالدولار'}</span>
                  <b>{priceMain(totalUsd, 'exact', currency, settings.exchangeRate)}</b>
                </div>
                {(() => {
                  const sub = priceSub(totalUsd, 'exact', currency, settings.exchangeRate)
                  return sub ? (
                    <div><span>{currency === 'SDG' ? 'بالدولار' : 'بالجنيه'}</span><b>{sub}</b></div>
                  ) : null
                })()}
                {discountUsd > 0 ? (
                  <>
                    <div>
                      <span>الخصم {discountCode ? <span dir="ltr">({discountCode})</span> : ''}</span>
                      <b style={{ color: '#22c55e' }}>−{priceMain(discountUsd, 'exact', currency, settings.exchangeRate)}</b>
                    </div>
                    <div>
                      <span>الإجمالي بعد الخصم</span>
                      <b>{priceMain(effUsd, 'exact', currency, settings.exchangeRate)}</b>
                    </div>
                    {(() => {
                      const sub = priceSub(effUsd, 'exact', currency, settings.exchangeRate)
                      return sub ? (
                        <div><span>{currency === 'SDG' ? 'بالدولار' : 'بالجنيه'}</span><b>{sub}</b></div>
                      ) : null
                    })()}
                  </>
                ) : null}
              </>
            ) : null}
            {hasUnpriced ? (
              <div><span>ملاحظة</span><b>بعض الأسعار تُؤكَّد في الخاص</b></div>
            ) : null}
          </div>

          {user && balance != null && totalUsd > 0 ? (
            <div className="panel" style={{ marginTop: 16 }}>
              <h3>💳 الدفع من المحفظة</h3>
              <p className="muted">
                رصيد محفظتك: <b>{formatUsd(balance)}</b>
                {settings.exchangeRate ? ` (≈ ${formatSdg(balance * settings.exchangeRate)})` : ''}
              </p>
              {canPayWallet ? (
                <button className="btn btn-primary btn-block" disabled={placing} onClick={() => void confirmWithWallet()}>
                  {placing ? 'جارٍ الدفع…' : `ادفع من المحفظة (${priceMain(effUsd, 'exact', currency, settings.exchangeRate)})`}
                </button>
              ) : (
                <p className="muted">
                  رصيدك لا يكفي لهذا الطلب.{' '}
                  <button
                    onClick={onGoWallet}
                    style={{ background: 'none', border: 'none', color: '#38bdf8', fontWeight: 700, fontSize: 14, padding: 0 }}
                  >
                    اشحن محفظتك
                  </button>
                </p>
              )}
            </div>
          ) : null}

          {!user ? (
            <div className="panel" style={{ marginTop: 16 }}>
              <h3>🔐 سجّل الدخول لإتمام الطلب</h3>
              <p className="muted">
                إتمام الطلب يتطلب تسجيل الدخول بحسابك — حتى نعرف صاحب كل طلب ونحميك من الاحتيال.
                التصفح والسلة مفتوحان للجميع، لكن تأكيد الطلب للمستخدمين المسجَّلين فقط.
              </p>
              {loginError ? <div className="error">{loginError}</div> : null}
              <button className="btn btn-primary btn-block" disabled={loginBusy} onClick={() => void loginWithGoogle()}>
                {loginBusy ? 'جارٍ التحويل…' : 'المتابعة مع Google'}
              </button>
              <div className="login-divider" style={{ textAlign: 'center' }}>أو</div>
              <button className="btn btn-block" disabled={loginBusy} onClick={goEmailLogin}>
                الدخول بالبريد الإلكتروني
              </button>
              <p className="muted" style={{ marginTop: 12 }}>
                بعد تسجيل الدخول تعود إلى هذه السلة مباشرة لتأكيد طلبك.
              </p>
            </div>
          ) : (
            <div className="panel" style={{ marginTop: 16 }}>
              <h3>تأكيد الطلب</h3>
              <p className="muted">أدخل اسمك ورقم واتساب ليتم تسجيل طلبك في المتجر، وسنراسلك للتأكيد والدفع.</p>
              {placeError ? <div className="error">{placeError}</div> : null}
              <div className="form-grid two">
                <div className="field"><label>الاسم *</label><input onChange={(e) => setCustName(e.target.value)} placeholder="اسمك الكامل" value={custName} /></div>
                <div className="field"><label>رقم الواتساب *</label><input dir="ltr" inputMode="tel" onChange={(e) => setCustPhone(e.target.value)} placeholder="مثال: 2499XXXXXXXX" value={custPhone} /></div>
              </div>

              {/* طريقة الدفع + إشعار التحويل — اختياريان؛ بلا طرق ظاهرة يبقى الدفع عبر واتساب كما كان */}
              <div style={{ marginTop: 16 }}>
                <h3 style={{ marginBottom: 8 }}>💳 طريقة الدفع</h3>
                {applicableMethods.length === 0 ? (
                  <p className="muted">لا توجد طرق دفع مضافة بعد — أكّد طلبك وتواصل واتساب للدفع.</p>
                ) : (
                  <>
                    <p className="muted">حوّل المبلغ إلى إحدى الطرق التالية ثم أرفق صورة الإشعار بالأسفل.</p>
                    {applicableMethods.map((m) => (
                      <label
                        key={m.id}
                        style={{
                          display: 'block',
                          border: selectedMethodId === m.id ? '2px solid #38bdf8' : '1px solid #1e293b',
                          borderRadius: 12,
                          padding: 12,
                          marginBottom: 8,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          checked={selectedMethodId === m.id}
                          onChange={() => setSelectedMethodId(m.id)}
                          style={{ marginLeft: 8 }}
                          type="radio"
                        />
                        <b>{m.name}</b>
                        {m.ownerId ? <span className="muted"> — طريقة التاجر</span> : null}
                        <div dir="ltr" style={{ textAlign: 'right', marginTop: 4 }}>
                          <b>{m.accountNumber}</b>
                          {m.accountName ? <span className="muted"> — {m.accountName}</span> : null}
                        </div>
                        {m.instructions ? <div className="muted" style={{ marginTop: 4 }}>{m.instructions}</div> : null}
                      </label>
                    ))}
                    <div className="field" style={{ marginTop: 12 }}>
                      <label>صورة إشعار التحويل (اختياري — JPG أو PNG أو WebP، حد أقصى 2 ميغابايت)</label>
                      <label className="btn btn-sm" style={{ display: 'inline-flex', marginTop: 6 }}>
                        {receiptUploading ? 'جارٍ الرفع…' : receiptFile ? 'تغيير الصورة' : 'إرفاق صورة الإشعار'}
                        <input
                          accept="image/jpeg,image/png,image/webp"
                          hidden
                          onChange={(e) => onReceiptFile(e.target.files?.[0] ?? null)}
                          type="file"
                        />
                      </label>
                      {receiptFile ? (
                        <button className="btn btn-sm" onClick={() => onReceiptFile(null)} style={{ marginRight: 8 }}>
                          إزالة
                        </button>
                      ) : null}
                      {receiptPreview ? (
                        <img alt="معاينة إشعار التحويل" src={receiptPreview} style={{ maxWidth: 220, marginTop: 8, borderRadius: 12, display: 'block' }} />
                      ) : null}
                      <p className="muted" style={{ marginTop: 6 }}>
                        إن لم ترفق الإشعار الآن يمكنك إرفاقه لاحقاً من صفحة تتبع الطلب برقم الطلب ورقم الواتساب.
                      </p>
                    </div>
                  </>
                )}
              </div>

              <button className="btn btn-primary btn-block" disabled={!canConfirm} onClick={() => void confirmOrder()} style={{ marginTop: 12 }}>
                {placing ? 'جارٍ تأكيد الطلب…' : 'تأكيد الطلب'}
              </button>
            </div>
          )}

          <div style={{ marginTop: 10 }}>
            <button className="btn btn-danger btn-block" onClick={onClear}>إفراغ السلة</button>
          </div>
        </>
      )}
    </div>
  )
}
