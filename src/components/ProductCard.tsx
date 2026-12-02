import { useState } from 'react'
import { priceMain, priceSub, type Currency } from '../lib/currency'
import type { Product, Settings } from '../lib/types'

export function ProductImage({ product, large = false }: { product: Product; large?: boolean }) {
  const [imgFailed, setImgFailed] = useState(false)
  if (product.imageUrl && !imgFailed) {
    return <img alt={product.nameAr} src={product.imageUrl} onError={() => setImgFailed(true)} />
  }
  return (
    <span className="card-mark" style={large ? { fontSize: 120 } : undefined}>
      {product.markLetter ?? 'R'}
    </span>
  )
}

/**
 * بطاقة منتج على طراز الراية: صورة عمودية طويلة (~3:4) بخلفية متدرجة داكنة
 * وحدود نيون رفيعة، شعار المتجر الصغير أعلى البطاقة، شعار العلامة في الوسط،
 * شريط أسفله فيه نطاق المتجر ثم اسم المنتج بخط عريض، والسعر تحته
 * (الاستثناء من بطاقة الراية: الأسعار تظل ظاهرة بقرار المالك).
 * البطاقة كلها رابط لصفحة التفاصيل.
 */
export function ProductCard({
  product,
  settings,
  currency,
  onOpen,
  wishlisted = false,
  onToggleWishlist,
}: {
  product: Product
  settings: Settings
  currency: Currency
  onOpen: (slug: string) => void
  /** true عندما يكون المنتج في مفضلة المستخدم الحالي */
  wishlisted?: boolean
  /** يُمرَّر من المتجر فقط — غيابه يخفي زر القلب */
  onToggleWishlist?: (slug: string) => void
}) {
  return (
    <div className="rcard" onClick={() => onOpen(product.slug)} role="button">
      <div className="rcard-img">
        <img alt="" className="rcard-shop-mark" src="/brand/logo-v6.webp" />
        {onToggleWishlist ? (
          <button
            aria-label={wishlisted ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
            className={`wishlist-btn ${wishlisted ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              onToggleWishlist(product.slug)
            }}
            type="button"
          >
            {wishlisted ? '❤️' : '🤍'}
          </button>
        ) : null}
        <ProductImage product={product} />
      </div>
      <div className="rcard-strip" dir="ltr">alrwad-shop.vercel.app</div>
      <div className="rcard-name">{product.nameAr}</div>
      <div className="rcard-price">
        {priceMain(product.priceUsd, product.priceKind, currency, settings.exchangeRate)}
        {(() => {
          const sub = priceSub(product.priceUsd, product.priceKind, currency, settings.exchangeRate)
          return sub ? <small>{sub}</small> : null
        })()}
        {product.priceNote ? <small>{product.priceNote}</small> : null}
      </div>
    </div>
  )
}
