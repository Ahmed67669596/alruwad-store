import { useState } from 'react'
import { priceMain, priceSub, type Currency } from '../lib/currency'
import type { Product, Settings } from '../lib/types'
import { ProductImage } from './ProductCard'

/**
 * صفحة تفاصيل منتج على طراز الراية: 3 أعمدة (RTL: الصورة يميناً، الوصف وسطاً،
 * الخيارات يساراً)، زر رجوع + مسار تنقل، صورة كبيرة بإطار نيون، شارة «✓ متوفر»،
 * قسم «اختر الفئة» (سعر ثابت: زر واحد بسعره؛ سعر متغير: «السعر يتأكد في الخاص»
 * + حقل نص حر للفئة)، زر عريض «أضف إلى السلة» بلا اختيار كمية هنا
 * (الكمية تُعدَّل في السلة)، وقسم قابل للطي «معلومات وسياسات».
 */
export function ProductDetail({
  product,
  settings,
  currency,
  onBack,
  onGoHome,
  onGoShop,
  onAdd,
}: {
  product: Product
  settings: Settings
  currency: Currency
  onBack: () => void
  onGoHome: () => void
  onGoShop: () => void
  onAdd: (slug: string, qty: number, note: string) => void
}) {
  const [note, setNote] = useState('')
  const [added, setAdded] = useState(false)
  const [policiesOpen, setPoliciesOpen] = useState(false)

  const priced = product.priceUsd != null
  const sub = priceSub(product.priceUsd, product.priceKind, currency, settings.exchangeRate)

  const handleAdd = () => {
    onAdd(product.slug, 1, note.trim())
    setAdded(true)
    setTimeout(() => setAdded(false), 2500)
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
    </div>
  )
}
