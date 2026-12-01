import { useState } from 'react'
import { formatSdg, formatUsd, messengerLink, priceLabel, usdToSdg, waLink } from '../lib/format'
import type { Product, Settings } from '../lib/types'
import { ProductImage } from './ProductCard'

export function ProductDetail({
  product,
  settings,
  onBack,
  onAdd,
}: {
  product: Product
  settings: Settings
  onBack: () => void
  onAdd: (slug: string, qty: number, note: string) => void
}) {
  const [qty, setQty] = useState(1)
  const [note, setNote] = useState('')
  const [added, setAdded] = useState(false)

  const priced = product.priceUsd != null
  const sdg = priced ? usdToSdg(product.priceUsd as number, settings.exchangeRate) : null

  const singleWa = waLink(
    settings.whatsapp,
    product.waMessage || `مرحباً الرواد ستور، أريد طلب: ${product.nameAr}.`,
  )

  const handleAdd = () => {
    onAdd(product.slug, qty, note.trim())
    setAdded(true)
    setTimeout(() => setAdded(false), 2500)
  }

  return (
    <div className="detail">
      <button className="back-btn" onClick={onBack}>→ رجوع للمتجر</button>
      <div className="detail-img">
        <ProductImage large product={product} />
      </div>
      <h1>{product.nameAr}</h1>
      {product.nameEn ? <div className="en-name">{product.nameEn}</div> : null}
      <p className="detail-desc">{product.description}</p>

      <div className="price-box">
        {priced ? (
          <>
            <div className="usd">
              {priceLabel(product.priceKind, product.priceUsd)}
              {product.priceNote ? ` — ${product.priceNote}` : ''}
            </div>
            {sdg != null ? <div className="sdg">≈ {formatSdg(sdg)} بالجنيه</div> : null}
            <div className="note">
              السعر بالجنيه حسب سعر الصرف اليوم
              {settings.exchangeRate ? ` (${settings.exchangeRate.toLocaleString('en-US')} جنيه للدولار)` : ''}.
            </div>
          </>
        ) : (
          <>
            <div className="usd">السعر يتأكد في الخاص</div>
            <div className="note">سعر هذا المنتج حسب الفئة — اكتب الفئة المطلوبة بالأسفل.</div>
          </>
        )}
      </div>

      {!priced ? (
        <div className="field">
          <label>الفئة أو المبلغ المطلوب</label>
          <input
            onChange={(e) => setNote(e.target.value)}
            placeholder="مثال: 2180 جوهرة"
            value={note}
          />
        </div>
      ) : null}

      <div className="qty-row">
        <span style={{ fontWeight: 700 }}>الكمية:</span>
        <button className="qty-btn" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
        <span className="qty-val">{qty}</span>
        <button className="qty-btn" onClick={() => setQty((q) => q + 1)}>+</button>
        {priced && sdg != null ? (
          <span className="muted">الإجمالي: {formatUsd((product.priceUsd as number) * qty)} ≈ {formatSdg(sdg * qty)}</span>
        ) : null}
      </div>

      <div className="order-row">
        <button className="btn btn-primary btn-block" onClick={handleAdd}>
          {added ? '✓ أُضيف إلى السلة' : 'أضف إلى السلة'}
        </button>
        <a className="btn btn-wa btn-block" href={singleWa} rel="noreferrer" target="_blank">
          اطلب عبر واتساب
        </a>
        <a className="btn btn-block" href={messengerLink(settings.messengerId)} rel="noreferrer" target="_blank">
          اطلب عبر ماسنجر
        </a>
      </div>
    </div>
  )
}
