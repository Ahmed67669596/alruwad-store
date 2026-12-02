import { useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { priceMain, priceSub, type Currency } from '../lib/currency'
import { loadApprovedReviews, loadMyReview, loadRelatedProducts, submitReview } from '../lib/store'
import type { Product, Review, Settings } from '../lib/types'
import { ProductCard, ProductImage } from './ProductCard'

const starsText = (n: number) => '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(5 - Math.max(0, Math.min(5, n)))

/**
 * صفحة تفاصيل منتج على طراز الراية: 3 أعمدة (RTL: الصورة يميناً، الوصف وسطاً،
 * الخيارات يساراً)، زر رجوع + مسار تنقل، صورة كبيرة بإطار نيون، شارة «✓ متوفر»،
 * قسم «اختر الفئة» (سعر ثابت: زر واحد بسعره؛ سعر متغير: «السعر يتأكد في الخاص»
 * + حقل نص حر للفئة)، زر عريض «أضف إلى السلة» بلا اختيار كمية هنا
 * (الكمية تُعدَّل في السلة)، وقسم قابل للطي «معلومات وسياسات».
 * + التقييمات المعتمدة (ونموذج تقييم للمسجّلين — يعود للمراجعة عند التعديل)
 * + «زبائن اشتروا أيضاً» من طلبات حقيقية (وإكمال من نفس الفئة عند الحاجة)
 * + زر قلب للمفضلة.
 */
export function ProductDetail({
  product,
  products,
  settings,
  currency,
  user,
  wishlisted,
  onToggleWishlist,
  onBack,
  onGoHome,
  onGoShop,
  onOpenProduct,
  onAdd,
}: {
  product: Product
  products: Product[]
  settings: Settings
  currency: Currency
  user: User | null
  wishlisted: boolean
  onToggleWishlist: (slug: string) => void
  onBack: () => void
  onGoHome: () => void
  onGoShop: () => void
  onOpenProduct: (slug: string) => void
  onAdd: (slug: string, qty: number, note: string) => void
}) {
  const [note, setNote] = useState('')
  const [added, setAdded] = useState(false)
  const [policiesOpen, setPoliciesOpen] = useState(false)

  const [reviews, setReviews] = useState<Review[]>([])
  const [myReview, setMyReview] = useState<Review | null>(null)
  const [myRating, setMyRating] = useState(5)
  const [myComment, setMyComment] = useState('')
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewMsg, setReviewMsg] = useState('')
  const [reviewErr, setReviewErr] = useState('')

  const [relatedIds, setRelatedIds] = useState<string[]>([])

  const priced = product.priceUsd != null
  const sub = priceSub(product.priceUsd, product.priceKind, currency, settings.exchangeRate)

  useEffect(() => {
    let alive = true
    setReviews([])
    setMyReview(null)
    setReviewMsg('')
    setReviewErr('')
    void loadApprovedReviews(product.id).then((r) => {
      if (alive) setReviews(r)
    })
    if (user) {
      void loadMyReview(product.id, user.id).then((r) => {
        if (!alive || !r) return
        setMyReview(r)
        setMyRating(r.rating)
        setMyComment(r.comment)
      })
    }
    void loadRelatedProducts(product.id).then((rel) => {
      if (alive) setRelatedIds(rel.map((r) => r.productId))
    })
    return () => {
      alive = false
    }
  }, [product.id, user])

  /** «اشتروا أيضاً»: من الطلبات الحقيقية أولاً، ثم إكمال من نفس الفئة حتى 4 */
  const related = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]))
    const fromOrders = relatedIds
      .map((id) => byId.get(id))
      .filter((p): p is Product => p != null && p.visible && p.id !== product.id)
    if (fromOrders.length >= 4) return fromOrders.slice(0, 4)
    const seen = new Set(fromOrders.map((p) => p.id))
    seen.add(product.id)
    const sameCat = products
      .filter((p) => p.visible && p.category === product.category && !seen.has(p.id))
      .sort((a, b) => Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder)
    return [...fromOrders, ...sameCat].slice(0, 4)
  }, [relatedIds, products, product.id, product.category])

  const avgRating = reviews.length > 0 ? reviews.reduce((n, r) => n + r.rating, 0) / reviews.length : null

  const handleAdd = () => {
    onAdd(product.slug, 1, note.trim())
    setAdded(true)
    setTimeout(() => setAdded(false), 2500)
  }

  const handleReview = async () => {
    if (!user) return
    if (myRating < 1 || myRating > 5) {
      setReviewErr('اختر عدد النجوم من 1 إلى 5.')
      return
    }
    setReviewBusy(true)
    setReviewErr('')
    setReviewMsg('')
    const res = await submitReview(product.id, myRating, myComment.trim())
    setReviewBusy(false)
    if (!res.ok) {
      setReviewErr(res.error)
      return
    }
    setMyReview({ id: myReview?.id ?? 'mine', productId: product.id, userId: user.id, rating: myRating, comment: myComment.trim(), status: 'pending', createdAt: new Date().toISOString() })
    setReviewMsg('تم إرسال تقييمك — سيظهر هنا بعد موافقة الأدمن.')
  }

  return (
    <div className="detail detail-raya">
      <button className="back-btn" onClick={onBack}>→ رجوع للمتجر</button>
      <nav className="crumbs">
        <button onClick={onGoHome}>الرئيسية</button>
        <span>‹</span>
        <button onClick={onGoShop}>المتجر</button>
        <span>‹</span>
        <span className="crumb-current">{product.nameAr}</span>
      </nav>

      <div className="detail-grid">
        <div className="detail-img-col">
          <div className="detail-img">
            <ProductImage large product={product} />
          </div>
        </div>

        <div className="detail-desc-col">
          <h1>{product.nameAr}</h1>
          {product.nameEn ? <div className="en-name">{product.nameEn}</div> : null}
          <span className="avail-badge">✓ متوفر</span>
          {avgRating != null ? (
            <div className="review-summary">
              <span className="stars">{starsText(Math.round(avgRating))}</span>
              <span className="muted">
                {avgRating.toFixed(1)} من 5 — {reviews.length} {reviews.length === 1 ? 'تقييم' : 'تقييمات'}
              </span>
            </div>
          ) : null}
          <div className="desc-card">
            <h3>وصف المنتج</h3>
            <p className="detail-desc">{product.description || '—'}</p>
          </div>
        </div>

        <div className="detail-buy-col">
          <div className="buy-card">
            <h3>اختر الفئة</h3>
            {priced ? (
              <button className="pkg-btn selected" type="button">
                <span>{product.priceNote || 'الفئة القياسية'}</span>
                <b>{priceMain(product.priceUsd, product.priceKind, currency, settings.exchangeRate)}</b>
                {sub ? <small>{sub}</small> : null}
              </button>
            ) : (
              <>
                <div className="unpriced-note">السعر يتأكد في الخاص</div>
                <p className="muted">سعر هذا المنتج حسب الفئة — اكتب الفئة المطلوبة بالأسفل.</p>
                <div className="field">
                  <label>الفئة أو المبلغ المطلوب</label>
                  <input
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="مثال: 2180 جوهرة"
                    value={note}
                  />
                </div>
              </>
            )}
            {priced && settings.exchangeRate ? (
              <p className="muted">
                السعر بالجنيه حسب سعر الصرف اليوم ({settings.exchangeRate.toLocaleString('en-US')} جنيه للدولار).
              </p>
            ) : null}
            <button className="btn btn-primary btn-block" onClick={handleAdd}>
              {added ? '✓ أُضيف إلى السلة' : '🛒 أضف إلى السلة'}
            </button>
            <button className="btn btn-block" onClick={() => onToggleWishlist(product.slug)} style={{ marginTop: 8 }}>
              {wishlisted ? '❤️ في مفضلتك — اضغط للإزالة' : '🤍 أضف إلى المفضلة'}
            </button>
          </div>

          <div className="policies">
            <button className="policies-head" onClick={() => setPoliciesOpen((o) => !o)}>
              معلومات وسياسات
              <span>{policiesOpen ? '▲' : '▼'}</span>
            </button>
            {policiesOpen ? (
              <div className="policies-body">
                <p>
                  بعد تأكيد طلبك نراسلك على واتساب للتأكيد والدفع عبر بنكك، ويتم التفعيل
                  أو الشحن بعد إتمام الدفع. تأكد من صحة البيانات التي تدخلها (مثل معرف
                  اللاعب أو بيانات الحساب) لأن الشحن يتم على البيانات المدخلة، ولا يمكن
                  التراجع عن عملية شحن نُفذت ببيانات خاطئة من العميل.
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {related.length > 0 ? (
        <div className="section" style={{ paddingInline: 0 }}>
          <div className="section-head">
            <h2>زبائن اشتروا أيضاً</h2>
          </div>
          <div className="grid">
            {related.map((p) => (
              <ProductCard currency={currency} key={p.slug} onOpen={onOpenProduct} product={p} settings={settings} />
            ))}
          </div>
        </div>
      ) : null}

      <div className="section" style={{ paddingInline: 0 }}>
        <div className="section-head">
          <h2>⭐ التقييمات</h2>
          {avgRating != null ? <span>{avgRating.toFixed(1)} من 5 ({reviews.length})</span> : <span>لا توجد تقييمات بعد</span>}
        </div>
        {reviews.length === 0 ? (
          <p className="muted">لا توجد تقييمات معتمدة بعد — كن أول من يقيّم هذا المنتج.</p>
        ) : (
          reviews.map((r) => (
            <div className="review-item" key={r.id}>
              <span className="stars">{starsText(r.rating)}</span>
              <p>{r.comment || '—'}</p>
              <span className="muted">{new Date(r.createdAt).toLocaleDateString('ar')}</span>
            </div>
          ))
        )}
        <div className="panel review-form">
          {user ? (
            <>
              <h3>{myReview ? 'تقييمك (التعديل يعيده للمراجعة)' : 'قيّم هذا المنتج'}</h3>
              {myReview?.status === 'pending' ? (
                <p className="muted">تقييمك قيد المراجعة من الأدمن — سيظهر هنا بعد الاعتماد.</p>
              ) : null}
              <div className="field">
                <label>عدد النجوم</label>
                <div className="stars-picker">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      className={n <= myRating ? 'active' : ''}
                      key={n}
                      onClick={() => setMyRating(n)}
                      type="button"
                    >
                      ★
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label>تعليقك (اختياري)</label>
                <textarea
                  onChange={(e) => setMyComment(e.target.value)}
                  placeholder="شاركنا تجربتك مع هذا المنتج…"
                  rows={3}
                  value={myComment}
                />
              </div>
              {reviewErr ? <div className="error">{reviewErr}</div> : null}
              {reviewMsg ? <div className="success">{reviewMsg}</div> : null}
              <button className="btn btn-primary" disabled={reviewBusy} onClick={() => void handleReview()}>
                {reviewBusy ? 'جارٍ الإرسال…' : myReview ? 'تحديث تقييمي' : 'إرسال التقييم'}
              </button>
            </>
          ) : (
            <p className="muted">
              سجّل الدخول لتقييم هذا المنتج ومشاركة تجربتك مع الزبائن الآخرين.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
