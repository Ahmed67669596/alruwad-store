import { useMemo, useState } from 'react'
import { formatSdg, formatUsd } from '../lib/format'
import type { Product, Settings } from '../lib/types'
import { ProductCard } from './ProductCard'

export function Storefront({
  products,
  categories,
  announcements,
  settings,
  live,
  onOpenProduct,
  onGoCart,
}: {
  products: Product[]
  categories: { key: string; name: string; blurb: string; sortOrder: number }[]
  announcements: { id: string; text: string }[]
  settings: Settings
  live: boolean
  onOpenProduct: (slug: string) => void
  onGoCart: () => void
}) {
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState<string>('all')
  const [calcUsd, setCalcUsd] = useState('')
  const [calcRate, setCalcRate] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim()
    return products.filter((p) => {
      if (cat !== 'all' && p.category !== cat) return false
      if (!q) return true
      return (
        p.nameAr.includes(q) ||
        (p.nameEn ?? '').toLowerCase().includes(q.toLowerCase()) ||
        p.description.includes(q)
      )
    })
  }, [products, query, cat])

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of products) m.set(p.category, (m.get(p.category) ?? 0) + 1)
    return m
  }, [products])

  const rate = calcRate ? Number(calcRate) : settings.exchangeRate
  const calcResult =
    calcUsd && rate ? Number(calcUsd) * rate : null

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
          ستارلينك. الدفع بالجنيه عبر بنكك، والطلب عبر واتساب أو ماسنجر.
        </p>
        <div className="hero-cta">
          <button className="btn btn-primary" onClick={onGoCart}>
            🛒 السلة
          </button>
          <a className="btn" href={settings.facebookUrl} rel="noreferrer" target="_blank">
            تابعنا على فيسبوك
          </a>
        </div>
      </div>

      <div className="section">
        <div className="section-head">
          <h2>التصنيفات</h2>
        </div>
        <div className="cats">
          <button className={`cat-tile ${cat === 'all' ? 'active' : ''}`} onClick={() => setCat('all')}>
            <b>كل المنتجات</b>
            <span className="count">{products.length} منتج</span>
          </button>
          {categories.map((c) => (
            <button
              className={`cat-tile ${cat === c.key ? 'active' : ''}`}
              key={c.key}
              onClick={() => setCat(c.key)}
            >
              <b>{c.name}</b>
              <small>{c.blurb}</small>
              <span className="count">{counts.get(c.key) ?? 0} منتج</span>
            </button>
          ))}
        </div>
      </div>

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
          <h2>المنتجات المميزة</h2>
          <span>{filtered.length} منتج</span>
        </div>
        {filtered.length === 0 ? (
          <div className="empty">لا توجد نتائج مطابقة لبحثك.</div>
        ) : (
          <div className="grid">
            {filtered.map((p) => (
              <ProductCard key={p.slug} onOpen={onOpenProduct} product={p} settings={settings} />
            ))}
          </div>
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
          <div className="step"><b>3 — راسلنا</b><p>من السلة ابعت الطلب برسالة واتساب جاهزة أو عبر ماسنجر.</p></div>
          <div className="step"><b>4 — ادفع ببنكك</b><p>نرسل لك التفاصيل والسعر بالجنيه، وتدفع عبر بنكك ويتم التفعيل.</p></div>
        </div>
      </div>

      <div className="footer">
        الرواد ستور — ALRUWAD STORE
        <br />
        واتساب: ‎+249967669595‏
        <br />
        <a href={settings.facebookUrl} rel="noreferrer" target="_blank">صفحتنا على فيسبوك</a>
      </div>
    </>
  )
}
