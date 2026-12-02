import { useEffect, useMemo, useState } from 'react'
import { formatSdg, formatUsd } from '../lib/format'
import { priceMain, type Currency } from '../lib/currency'
import type { Product, Settings } from '../lib/types'
import { OfferCountdown } from './OfferCountdown'
import { ProductCard, ProductImage } from './ProductCard'

const HERO_SLUGS = ['chatgpt-plus', 'starlink-residential', 'freefire-direct']

/** صورة بلاطة الفئة: صورة أبرز منتج فيها، وشعار المتجر احتياطياً إن فشلت الصورة أو لم توجد */
function CategoryTileImage({ src }: { src: string | undefined }) {
  const [failed, setFailed] = useState(false)
  const url = src && !failed ? src : '/brand/logo-v6.webp'
  return <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
}

type SortKey = 'popular' | 'priceAsc' | 'priceDesc' | 'name'

export function Storefront({
  products,
  categories,
  announcements,
  settings,
  live,
  currency,
  query,
  onQueryChange,
  mode,
  shopCat,
  onShopCat,
  onOpenShop,
  onOpenProduct,
  wishlist,
  onToggleWishlist,
}: {
  products: Product[]
  categories: { key: string; name: string; blurb: string; sortOrder: number }[]
  announcements: { id: string; text: string }[]
  settings: Settings
  live: boolean
  currency: Currency
  query: string
  onQueryChange: (q: string) => void
  mode: 'home' | 'shop'
  shopCat: string
  onShopCat: (c: string) => void
  onOpenShop: (cat: string) => void
  onOpenProduct: (slug: string) => void
  /** معرّفات منتجات مفضلة المستخدم الحالي (فارغ للضيف) */
  wishlist: string[]
  /** تبديل المفضلة — يوجّه الضيف لتسجيل الدخول */
  onToggleWishlist: (slug: string) => void
}) {
  const [sort, setSort] = useState<SortKey>('popular')
  const [page, setPage] = useState(1)
  const [slide, setSlide] = useState(0)
  const [calcUsd, setCalcUsd] = useState('')
  const [calcRate, setCalcRate] = useState('')

  const searching = query.trim().length > 0

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of products) m.set(p.category, (m.get(p.category) ?? 0) + 1)
    return m
  }, [products])

  /** صورة كل فئة = صورة أبرز منتج فيها (المميز أولاً ثم الأقل ترتيباً) من بيانات المنتجات المحمّلة */
  const categoryImages = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of categories) {
      const rep = products
        .filter((p) => p.category === c.key && p.imageUrl)
        .sort((a, b) => Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder)[0]
      if (rep?.imageUrl) m.set(c.key, rep.imageUrl)
    }
    return m
  }, [products, categories])

  const filtered = useMemo(() => {
    const q = query.trim()
    const qLower = q.toLowerCase()
    return products.filter((p) => {
      if (shopCat !== 'all' && p.category !== shopCat) return false
      if (!q) return true
      return (
        p.nameAr.includes(q) ||
        (p.nameEn ?? '').toLowerCase().includes(qLower) ||
        p.description.includes(q) ||
        (p.brand ?? '').includes(q)
      )
    })
  }, [products, query, shopCat])

  const sorted = useMemo(() => {
    const arr = [...filtered]
    if (sort === 'priceAsc') arr.sort((a, b) => (a.priceUsd ?? Infinity) - (b.priceUsd ?? Infinity))
    else if (sort === 'priceDesc') arr.sort((a, b) => (b.priceUsd ?? -1) - (a.priceUsd ?? -1))
    else if (sort === 'name') arr.sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'))
    else arr.sort((a, b) => Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder)
    return arr
  }, [filtered, sort])

  const pageCount = Math.max(1, Math.ceil(sorted.length / 10))
  const pageItems = sorted.slice((page - 1) * 10, page * 10)

  useEffect(() => {
    setPage(1)
  }, [shopCat, query, sort])

  const featured = useMemo(
    () =>
      [...products]
        .sort((a, b) => Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder)
        .slice(0, 18),
    [products],
  )

  const heroSlides = useMemo(() => {
    const picked = HERO_SLUGS.map((s) => products.find((p) => p.slug === s)).filter(
      (p): p is Product => Boolean(p),
    )
    return picked.length >= 2 ? picked : products.slice(0, 3)
  }, [products])

  useEffect(() => {
    if (heroSlides.length < 2) return
    const t = setTimeout(() => setSlide((s) => (s + 1) % heroSlides.length), 5000)
    return () => clearTimeout(t)
  }, [slide, heroSlides.length])

  const rate = calcRate ? Number(calcRate) : settings.exchangeRate
  const calcResult = calcUsd && rate ? Number(calcUsd) * rate : null

  const tickerText = announcements.map((a) => a.text).join('  •  ')

  const categoryGrid = (compact = false) => (
    <div className="section">
      <div className="section-head">
        <h2>تصفح الفئات</h2>
        <span>{categories.length} فئات</span>
      </div>
      <div className={`cat-grid${compact ? ' compact' : ''}`}>
        {categories.map((c) => (
          <button
            className={`cat-tile ${shopCat === c.key ? 'active' : ''}`}
            key={c.key}
            onClick={() => (mode === 'home' ? onOpenShop(c.key) : onShopCat(c.key))}
          >
            <span className="cat-icon cat-img">
              <CategoryTileImage src={categoryImages.get(c.key)} />
            </span>
            <b>{c.name}</b>
            <small>{counts.get(c.key) ?? 0} منتج</small>
          </button>
        ))}
        <button className="cat-tile cat-all" onClick={() => (mode === 'home' ? onOpenShop('all') : onShopCat('all'))}>
          <span className="cat-icon">▦</span>
          <b>عرض جميع الفئات</b>
          <small>{products.length} منتج</small>
        </button>
      </div>
    </div>
  )

  const productGrid = (items: Product[]) => (
    <div className="grid">
      {items.map((p) => (
        <ProductCard
          currency={currency}
          key={p.slug}
          onOpen={onOpenProduct}
          onToggleWishlist={onToggleWishlist}
          product={p}
          settings={settings}
          wishlisted={wishlist.includes(p.id)}
        />
      ))}
    </div>
  )

  return (
    <>
      {!live ? (
        <div className="announce warn">
          ⚠️ وضع عدم الاتصال — تعذّر الوصول لقاعدة البيانات الحية، والأسعار المعروضة قد تكون قديمة.
        </div>
      ) : null}

      {mode === 'home' && !searching && tickerText ? (
        <div className="ticker" aria-hidden="true">
          <div className="ticker-track">
            <span>🔥 {tickerText}</span>
            <span>🔥 {tickerText}</span>
          </div>
        </div>
      ) : null}

      {mode === 'home' && !searching ? <OfferCountdown /> : null}

      {mode === 'home' && !searching && heroSlides.length > 0 ? (
        <div className="section hero-wrap">
          <div className="carousel">
            {heroSlides.map((p, i) => (
              <div className={`slide ${i === slide ? 'active' : ''}`} key={p.slug}>
                <div className="slide-text">
                  <span className="slide-eyebrow">
                    {categories.find((c) => c.key === p.category)?.name ?? 'الرواد شوب'}
                  </span>
                  <h2>{p.nameAr}</h2>
                  <p>{p.description}</p>
                  <div className="slide-price">
                    {priceMain(p.priceUsd, p.priceKind, currency, settings.exchangeRate)}
                  </div>
                  <button className="btn btn-primary" onClick={() => onOpenProduct(p.slug)}>
                    تسوق الآن
                  </button>
                </div>
                <div className="slide-img">
                  <ProductImage product={p} />
                </div>
              </div>
            ))}
            {heroSlides.length > 1 ? (
              <>
                <button
                  aria-label="السابق"
                  className="slide-arrow prev"
                  onClick={() => setSlide((slide - 1 + heroSlides.length) % heroSlides.length)}
                >
                  ‹
                </button>
                <button
                  aria-label="التالي"
                  className="slide-arrow next"
                  onClick={() => setSlide((slide + 1) % heroSlides.length)}
                >
                  ›
                </button>
                <div className="slide-dots">
                  {heroSlides.map((p, i) => (
                    <button
                      aria-label={`شريحة ${i + 1}`}
                      className={`dot ${i === slide ? 'active' : ''}`}
                      key={p.slug}
                      onClick={() => setSlide(i)}
                    />
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {searching ? (
        <div className="section">
          <div className="section-head">
            <h2>نتائج البحث عن «{query.trim()}»</h2>
            <span>{filtered.length} منتج</span>
          </div>
          {filtered.length === 0 ? (
            <div className="empty">
              لا توجد نتائج مطابقة لبحثك.
              <br />
              <button className="btn" onClick={() => onQueryChange('')} style={{ marginTop: 12 }}>
                مسح البحث
              </button>
            </div>
          ) : (
            <>
              {productGrid(pageItems)}
              {pageCount > 1 ? (
                <div className="pagination">
                  <span>عرض 10 منتج</span>
                  {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
                    <button className={n === page ? 'active' : ''} key={n} onClick={() => setPage(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : mode === 'home' ? (
        <>
          {categoryGrid()}

          <div className="section">
            <div className="section-head">
              <h2>المنتجات المميزة</h2>
              <span>{featured.length} منتج</span>
            </div>
            {featured.length === 0 ? (
              <div className="empty">لا توجد منتجات بعد.</div>
            ) : (
              productGrid(featured)
            )}
          </div>

          <div className="section">
            <div className="section-head">
              <h2>لماذا تختار متجرنا؟</h2>
            </div>
            <div className="trust">
              <div className="trust-item">
                <span className="trust-icon">⚡</span>
                <b>توصيل فوري</b>
                <p>تفعيل وشحن سريع فور تأكيد طلبك والدفع.</p>
              </div>
              <div className="trust-item">
                <span className="trust-icon">💰</span>
                <b>أسعار تنافسية</b>
                <p>أسعار واضحة بالدولار والجنيه دون رسوم خفية.</p>
              </div>
              <div className="trust-item">
                <span className="trust-icon">🔒</span>
                <b>دفع آمن</b>
                <p>اطلب من داخل الموقع برقم طلب، وادفع عبر بنكك بأمان.</p>
              </div>
            </div>
            <p className="muted" style={{ marginTop: 12 }}>
              الرواد شوب متجرك الموثوق لتفعيل اشتراكات الذكاء الاصطناعي وشحن الألعاب
              والبطاقات الرقمية وسداد فواتير ستارلينك في السودان — اطلب من داخل الموقع
              مباشرة وتابع طلبك مع الدعم.
            </p>
          </div>

          <div className="section">
            <div className="section-head">
              <h2>حاسبة الأسعار</h2>
            </div>
            <div className="calc calc-compact">
              <div className="calc-row">
                <input
                  inputMode="decimal"
                  onChange={(e) => setCalcUsd(e.target.value)}
                  placeholder="المبلغ بالدولار"
                  type="number"
                  value={calcUsd}
                />
                <input
                  inputMode="decimal"
                  onChange={(e) => setCalcRate(e.target.value)}
                  placeholder={settings.exchangeRate ? `سعر الصرف: ${settings.exchangeRate}` : 'سعر الصرف (جنيه/دولار)'}
                  type="number"
                  value={calcRate}
                />
              </div>
              {calcResult != null && (
                <div className="calc-result">
                  {formatUsd(Number(calcUsd))} = {formatSdg(calcResult)}
                </div>
              )}
              <div className="calc-note">
                السعر بالجنيه حسب سعر الصرف اليوم
                {settings.exchangeRate ? ` (${settings.exchangeRate.toLocaleString('en-US')} جنيه للدولار)` : ''}
                ، وقابل للتغيير من لوحة الإدارة. الأسعار النهائية تُؤكَّد في الخاص.
              </div>
            </div>
          </div>

          <div className="section">
            <div className="section-head">
              <h2>كيف تطلب؟</h2>
            </div>
            <div className="steps">
              <div className="step"><b>1 — سجّل الدخول</b><p>سجّل دخولك بحساب Google أو بالبريد الإلكتروني — الدخول مطلوب لإتمام أي طلب، حتى نعرف صاحب الطلب ونحميك من الاحتيال.</p></div>
              <div className="step"><b>2 — اختر المنتج</b><p>تصفح المنتجات واضغط على المنتج المطلوب لرؤية تفاصيله وسعره.</p></div>
              <div className="step"><b>3 — أضف للسلة وأكّد طلبك</b><p>حدد الفئة المطلوبة وأضف المنتج إلى السلة، ثم أدخل اسمك ورقم واتساب في السلة ويتم تسجيل طلبك داخل الموقع.</p></div>
              <div className="step"><b>4 — ادفع ببنكك</b><p>نرسل لك التفاصيل والسعر بالجنيه، وتدفع عبر بنكك ويتم التفعيل.</p></div>
            </div>
          </div>
        </>
      ) : (
        <>
          {categoryGrid(true)}

          <div className="section">
            <div className="chips">
              <button className={`chip ${shopCat === 'all' ? 'active' : ''}`} onClick={() => onShopCat('all')}>
                الكل
              </button>
              {categories.map((c) => (
                <button
                  className={`chip ${shopCat === c.key ? 'active' : ''}`}
                  key={c.key}
                  onClick={() => onShopCat(c.key)}
                >
                  {c.name} ({counts.get(c.key) ?? 0})
                </button>
              ))}
            </div>
            <div className="shop-bar">
              <div className="section-head" style={{ margin: 0 }}>
                <h2>
                  {shopCat === 'all'
                    ? 'المنتجات'
                    : categories.find((c) => c.key === shopCat)?.name ?? 'المنتجات'}
                </h2>
                <span>{filtered.length} منتج</span>
              </div>
              <select
                aria-label="ترتيب المنتجات"
                className="sort-select"
                onChange={(e) => setSort(e.target.value as SortKey)}
                value={sort}
              >
                <option value="popular">الأكثر شعبية أولاً</option>
                <option value="priceAsc">السعر من الأقل</option>
                <option value="priceDesc">السعر من الأعلى</option>
                <option value="name">الاسم</option>
              </select>
            </div>
            {filtered.length === 0 ? (
              <div className="empty">لا توجد منتجات في هذا التصنيف بعد.</div>
            ) : (
              <>
                {productGrid(pageItems)}
                <div className="pagination">
                  <span>عرض 10 منتج</span>
                  {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
                    <button className={n === page ? 'active' : ''} key={n} onClick={() => setPage(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </>
  )
}
