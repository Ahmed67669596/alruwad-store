import { useMemo, useState } from 'react'
import { formatSdg, formatUsd, messengerLink, waLink } from '../lib/format'
import type { Product, Settings } from '../lib/types'
import { ProductCard } from './ProductCard'

function brandsOf(list: Product[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of list) {
    const b = (p.brand ?? '').trim()
    if (b && !seen.has(b)) {
      seen.add(b)
      out.push(b)
    }
  }
  return out
}

export function Storefront({
  products,
  categories,
  announcements,
  settings,
  live,
  onOpenProduct,
  drawerOpen,
  onCloseDrawer,
}: {
  products: Product[]
  categories: { key: string; name: string; blurb: string; sortOrder: number }[]
  announcements: { id: string; text: string }[]
  settings: Settings
  live: boolean
  onOpenProduct: (slug: string) => void
  drawerOpen: boolean
  onCloseDrawer: () => void
}) {
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState<string>('all')
  const [brand, setBrand] = useState<string | null>(null)
  const [calcUsd, setCalcUsd] = useState('')
  const [calcRate, setCalcRate] = useState('')

  const selectCat = (c: string) => {
    setCat(c)
    setBrand(null)
    onCloseDrawer()
  }

  const selectBrand = (b: string) => {
    setBrand(b)
    onCloseDrawer()
  }

  const filtered = useMemo(() => {
    const q = query.trim()
    return products.filter((p) => {
      if (cat !== 'all' && p.category !== cat) return false
      if (brand && (p.brand ?? '').trim() !== brand) return false
      if (!q) return true
      return (
        p.nameAr.includes(q) ||
        (p.nameEn ?? '').toLowerCase().includes(q.toLowerCase()) ||
        p.description.includes(q) ||
        (p.brand ?? '').includes(q)
      )
    })
  }, [products, query, cat, brand])

  // تجميع المنتجات المعروضة حسب العلامة؛ بلا علامة تذهب تحت «أخرى»
  const grouped = useMemo(() => {
    const groups = new Map<string, Product[]>()
    for (const p of filtered) {
      const b = (p.brand ?? '').trim() || 'أخرى'
      const arr = groups.get(b) ?? []
      arr.push(p)
      groups.set(b, arr)
    }
    return [...groups.entries()]
  }, [filtered])

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of products) m.set(p.category, (m.get(p.category) ?? 0) + 1)
    return m
  }, [products])

  // العلامات الظاهرة تحت العنصر المختار في الشريط الجانبي
  const activeBrands = useMemo(() => {
    if (cat === 'all') return brandsOf(products)
    return brandsOf(products.filter((p) => p.category === cat))
  }, [products, cat])

  const rate = calcRate ? Number(calcRate) : settings.exchangeRate
  const calcResult =
    calcUsd && rate ? Number(calcUsd) * rate : null

  const brandSubList = (brands: string[]) => (
    <>
      {brands.map((b) => (
        <button
          className={`side-sub ${brand === b ? 'active' : ''}`}
          key={b}
          onClick={() => selectBrand(b)}
        >
          {b}
        </button>
      ))}
    </>
  )

  return (
    <>
      {!live ? (
        <div className="announce" style={{ background: '#451a03', color: '#fde68a' }}>
          ⚠️ وضع عدم الاتصال — تعذّر الوصول لقاعدة البيانات الحية، والأسعار المعروضة قد تكون قديمة.
        </div>
      ) : null}
      {announcements.map((a) => (
        <div className="announce" key={a.id}>
          {a.text}
        </div>
      ))}

      <div className="hero">
        <img alt="الرواد ستور" className="cover" src="/brand/cover-v6.webp" />
        <h1>
          الرواد ستور <span>ALRUWAD STORE</span>
        </h1>
        <p>
          تفعيل اشتراكات الذكاء الاصطناعي، شحن ألعاب وبطاقات رقمية، وسداد فواتير
          ستارلينك. الدفع بالجنيه عبر بنكك، اطلب من داخل الموقع مباشرة.
        </p>
      </div>

      <div className="layout">
        <aside className={`sidebar ${drawerOpen ? 'open' : ''}`}>
          <div className="sidebar-head">
            <h3>التصنيفات</h3>
            <button className="drawer-close" onClick={onCloseDrawer}>✕</button>
          </div>
          <button className={`side-item ${cat === 'all' ? 'active' : ''}`} onClick={() => selectCat('all')}>
            <span>كل المنتجات</span>
            <span className="count">{products.length}</span>
          </button>
          {cat === 'all' ? brandSubList(activeBrands) : null}
          {categories.map((c) => (
            <div key={c.key}>
              <button
                className={`side-item ${cat === c.key ? 'active' : ''}`}
                onClick={() => selectCat(c.key)}
              >
                <span>{c.name}</span>
                <span className="count">{counts.get(c.key) ?? 0}</span>
              </button>
              {cat === c.key ? brandSubList(activeBrands) : null}
            </div>
          ))}
        </aside>
        {drawerOpen ? <div className="drawer-backdrop" onClick={onCloseDrawer} /> : null}

        <div className="main">
          <div className="section">
            <input
              className="search-box"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث عن منتج… (مثال: فري فاير، ChatGPT)"
              value={query}
            />
          </div>

          <div className="section">
            <div className="section-head">
              <h2>
                {cat === 'all' ? 'المنتجات' : categories.find((c) => c.key === cat)?.name ?? 'المنتجات'}
                {brand ? ` — ${brand}` : ''}
              </h2>
              <span>{filtered.length} منتج</span>
            </div>
            {filtered.length === 0 ? (
              <div className="empty">لا توجد نتائج مطابقة لبحثك.</div>
            ) : (
              grouped.map(([b, items]) => (
                <div className="brand-group" key={b}>
                  <h3 className="brand-head">{b}</h3>
                  <div className="grid">
                    {items.map((p) => (
                      <ProductCard key={p.slug} onOpen={onOpenProduct} product={p} settings={settings} />
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="section">
            <div className="section-head">
              <h2>حاسبة الأسعار</h2>
            </div>
            <div className="calc">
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
              <div className="step"><b>1 — اختر المنتج</b><p>تصفح المنتجات واضغط على المنتج المطلوب لرؤية تفاصيله وسعره.</p></div>
              <div className="step"><b>2 — أضف للسلة</b><p>حدد الكمية والفئة المطلوبة وأضف المنتج إلى السلة.</p></div>
              <div className="step"><b>3 — أكّد طلبك</b><p>أدخل اسمك ورقم واتساب في السلة ويتم تسجيل طلبك داخل الموقع.</p></div>
              <div className="step"><b>4 — ادفع ببنكك</b><p>نرسل لك التفاصيل والسعر بالجنيه، وتدفع عبر بنكك ويتم التفعيل.</p></div>
            </div>
          </div>
        </div>
      </div>

      <div className="footer">
        <b>تابعنا / تواصل مع الدعم</b>
        <div className="footer-links">
          <a href={settings.facebookUrl} rel="noreferrer" target="_blank">صفحتنا على فيسبوك</a>
          <a href={waLink(settings.whatsapp, 'مرحباً الرواد ستور، أحتاج مساعدة.')} rel="noreferrer" target="_blank">واتساب الدعم</a>
          <a href={messengerLink(settings.messengerId)} rel="noreferrer" target="_blank">ماسنجر الدعم</a>
          <a href="https://t.me/i249i" rel="noreferrer" target="_blank">تليجرام الدعم</a>
        </div>
        <div className="muted">الرواد ستور — ALRUWAD STORE</div>
      </div>
    </>
  )
}
