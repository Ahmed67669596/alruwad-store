import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { AccountPage } from './components/AccountPage'
import { CartPage } from './components/CartPage'
import { LoginPage } from './components/LoginPage'
import { ProductDetail } from './components/ProductDetail'
import { SecurityPage } from './components/SecurityPage'
import { Storefront } from './components/Storefront'
import TrackPage from './components/TrackPage'
import { WalletPage } from './components/WalletPage'
import './index.css'
import { addToCart, cartCount, loadCart, removeLine, saveCart, setQty } from './lib/cart'
import { loadCurrency, saveCurrency, type Currency } from './lib/currency'
import { loadStoreData, loadWishlistIds, setWishlisted, type StoreData } from './lib/store'
import { messengerLink, waLink } from './lib/format'
import { supabase } from './lib/supabase'
import type { CartLine } from './lib/types'

/* أيقونات الشريط السفلي — مرسومة بخط رفيع (outline) بأسلوب راية شوب،
   بألوان هوية الرواد شوب (تورث لون الزر: خافتة عند عدم النشاط، سماوية عند النشاط) */
function NavSvg({ children, size = 24 }: { children: ReactNode; size?: number }) {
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

type Route =
  | { name: 'home' }
  | { name: 'shop' }
  | { name: 'product'; slug: string }
  | { name: 'cart' }
  | { name: 'login' }
  | { name: 'account' }
  | { name: 'wallet' }
  | { name: 'security' }
  | { name: 'track'; number?: string }

function parseHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '')
  if (h.startsWith('product/')) return { name: 'product', slug: decodeURIComponent(h.slice(8)) }
  if (h === 'shop') return { name: 'shop' }
  if (h === 'cart') return { name: 'cart' }
  if (h === 'login') return { name: 'login' }
  if (h === 'account') return { name: 'account' }
  if (h === 'wallet') return { name: 'wallet' }
  if (h === 'security') return { name: 'security' }
  if (h === 'track') return { name: 'track' }
  if (h.startsWith('track/')) return { name: 'track', number: decodeURIComponent(h.slice(6)) }
  return { name: 'home' }
}

function go(hash: string) {
  window.location.hash = hash
  window.scrollTo(0, 0)
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash)
  const [data, setData] = useState<StoreData | null>(null)
  const [cart, setCart] = useState<CartLine[]>(() => loadCart())
  const [user, setUser] = useState<User | null>(null)
  const [currency, setCurrency] = useState<Currency>(() => loadCurrency())
  const [query, setQuery] = useState('')
  const [shopCat, setShopCat] = useState('all')
  const [menuOpen, setMenuOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)
  const [currencyOpen, setCurrencyOpen] = useState(false)
  /** معرّفات منتجات مفضلة المستخدم الحالي (فارغ للضيف) */
  const [wishlist, setWishlist] = useState<string[]>([])

  useEffect(() => {
    const onHash = () => setRoute(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    void loadStoreData().then(setData)
  }, [])

  // استعادة جلسة Supabase Auth تلقائياً عند التحميل ومتابعة تغيّرها
  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data: s }) => setUser(s.session?.user ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null)
      // بعد تسجيل الدخول: إن كان الزبون قادماً من السلة لإتمام طلب، أعِده إليها.
      // المفتاح يُضبط من السلة قبل الذهاب لصفحة الدخول، ويُمسح بعد قراءته؛
      // يُحترم فقط عند حدث SIGNED_IN (لا عند استعادة جلسة قديمة).
      if (event === 'SIGNED_IN') {
        try {
          const rt = localStorage.getItem('alruwad-return-to')
          if (rt === '/cart') {
            localStorage.removeItem('alruwad-return-to')
            go('/cart')
          }
        } catch {
          /* تجاهل — العودة للسلة ميزة إضافية فقط */
        }
      }
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  // تحميل المفضلة عند تغيّر المستخدم (للمسجّلين فقط)
  useEffect(() => {
    if (!user) {
      setWishlist([])
      return
    }
    let alive = true
    void loadWishlistIds(user.id).then((ids) => {
      if (alive) setWishlist(ids)
    })
    return () => {
      alive = false
    }
  }, [user])

  /** تبديل المفضلة — الضيف يُوجَّه لتسجيل الدخول */
  const toggleWishlist = useCallback(
    (slug: string) => {
      if (!user) {
        go('/login')
        return
      }
      const product = data?.products.find((p) => p.slug === slug)
      if (!product) return
      const has = wishlist.includes(product.id)
      setWishlist((w) => (has ? w.filter((id) => id !== product.id) : [...w, product.id]))
      void setWishlisted(user.id, product.id, !has).then((ok) => {
        if (!ok) setWishlist((w) => (has ? [...w, product.id] : w.filter((id) => id !== product.id)))
      })
    },
    [user, data, wishlist],
  )

  useEffect(() => {
    saveCart(cart)
  }, [cart])

  useEffect(() => {
    saveCurrency(currency)
  }, [currency])

  const updateCart = useCallback((next: CartLine[]) => setCart(next), [])

  const openShop = useCallback((cat: string) => {
    setShopCat(cat)
    setMenuOpen(false)
    go('/shop')
  }, [])

  const onSearch = useCallback(
    (q: string) => {
      setQuery(q)
      if (route.name !== 'home' && route.name !== 'shop') go('/shop')
    },
    [route.name],
  )

  const signOut = useCallback(async () => {
    setMenuOpen(false)
    if (supabase) await supabase.auth.signOut()
    setUser(null)
    go('/')
  }, [])

  if (!data) {
    return (
      <div className="app">
        <div className="empty">جارٍ تحميل المتجر…</div>
      </div>
    )
  }

  const { products, categories, announcements, settings } = data
  const count = cartCount(cart)

  const currentProduct =
    route.name === 'product' ? products.find((p) => p.slug === route.slug) : undefined

  const nav = (hash: string) => {
    setMenuOpen(false)
    go(hash)
  }

  const goTrack = (num?: string) => go(num ? `/track/${num}` : '/track')

  const supportLinks = [
    { label: 'واتساب الدعم', href: waLink(settings.whatsapp, 'مرحباً الرواد شوب، أحتاج مساعدة.'), cls: 'support-wa' },
    { label: 'ماسنجر الدعم', href: messengerLink(settings.messengerId), cls: 'support-ms' },
    { label: 'تليجرام الدعم', href: 'https://t.me/i249i', cls: 'support-tg' },
    { label: 'صفحتنا على فيسبوك', href: settings.facebookUrl, cls: 'support-fb' },
  ]

  return (
    <div className="app">
      <header className="header">
        <div className="header-inner">
          <button aria-label="القائمة" className="menu-btn" onClick={() => setMenuOpen(true)}>
            ☰
          </button>
          <div className="brand" onClick={() => go('/')} style={{ cursor: 'pointer' }}>
            <img alt="الرواد شوب" src="/brand/logo-v6.webp" />
            <div className="brand-name">
              الرواد شوب
              <small>ALRWAD SHOP</small>
            </div>
          </div>
          <div className="header-spacer" />
          <button className="currency-btn" onClick={() => setCurrencyOpen(true)} title="تغيير العملة">
            ⇄ {currency === 'USD' ? 'USD' : 'SDG'}
          </button>
          <button
            aria-label="حسابي"
            className="account-btn"
            onClick={() => go(user ? '/account' : '/login')}
            title={user ? 'حسابي' : 'تسجيل الدخول'}
          >
            <NavSvg size={22}>
              <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </NavSvg>
          </button>
        </div>
        <div className="header-search">
          <input
            aria-label="بحث عن المنتجات"
            className="search-input"
            onChange={(e) => onSearch(e.target.value)}
            placeholder="دوّر على منتجك… جرّب: ببجي أو ChatGPT"
            value={query}
          />
          <button className="search-btn" onClick={() => openShop('all')}>
            بحث
          </button>
        </div>
      </header>

      {menuOpen ? <div className="menu-backdrop" onClick={() => setMenuOpen(false)} /> : null}
      <aside className={`menu-drawer ${menuOpen ? 'open' : ''}`}>
        <div className="menu-head">
          <img alt="الرواد شوب" src="/brand/logo-v6.webp" />
          <b>الرواد شوب</b>
          <button aria-label="إغلاق القائمة" className="menu-close" onClick={() => setMenuOpen(false)}>
            ✕
          </button>
        </div>
        <button className={route.name === 'home' ? 'menu-item active' : 'menu-item'} onClick={() => nav('/')}>
          <span className="menu-item-icon"><NavSvg size={22}>
            <path d="m3 9.5 9-7 9 7V20a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
            <path d="M9 22v-9h6v9" />
          </NavSvg></span>
          الرئيسية
        </button>
        <button className={route.name === 'shop' ? 'menu-item active' : 'menu-item'} onClick={() => openShop('all')}>
          <span className="menu-item-icon"><NavSvg size={22}>
            <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
            <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
            <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
            <path d="M2 7h20" />
            <path d="M22 7v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 10 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 6 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 2 12V7" />
          </NavSvg></span>
          المتجر
        </button>
        <button className="menu-item" onClick={() => openShop('all')}>
          <span className="menu-item-icon"><NavSvg size={22}>
            <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.2 3.9A2 2 0 0 0 7.52 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
          </NavSvg></span>
          التصنيفات
        </button>
        <button className={route.name === 'account' ? 'menu-item active' : 'menu-item'} onClick={() => nav('/account')}>
          <span className="menu-item-icon"><NavSvg size={22}>
            <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </NavSvg></span>
          حسابي
        </button>
        <button className={route.name === 'wallet' ? 'menu-item active' : 'menu-item'} onClick={() => nav('/wallet')}>
          <span className="menu-item-icon"><NavSvg size={22}>
            <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" />
            <path d="M3 5v14a2 2 0 0 0 2 2h16v-5" />
            <path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
          </NavSvg></span>
          محفظتي
        </button>
        <button className={route.name === 'security' ? 'menu-item active' : 'menu-item'} onClick={() => nav('/security')}>
          <span className="menu-item-icon"><NavSvg size={22}>
            <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </NavSvg></span>
          الخصوصية والأمان
        </button>
        <button className={route.name === 'track' ? 'menu-item active' : 'menu-item'} onClick={() => nav('/track')}>
          <span className="menu-item-icon"><NavSvg size={22}>
            <path d="m7.5 4.27 9 5.15" />
            <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
            <path d="m3.3 7 8.7 5 8.7-5" />
            <path d="M12 22V12" />
          </NavSvg></span>
          تتبع طلبك
        </button>
        <button
          className="menu-item"
          onClick={() => {
            setMenuOpen(false)
            setContactOpen(true)
          }}
        >
          <span className="menu-item-icon"><NavSvg size={22}>
            <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
          </NavSvg></span>
          الدعم
        </button>
        <div className="menu-foot">
          {user ? (
            <button className="menu-item" onClick={() => void signOut()}>
              <span className="menu-item-icon"><NavSvg size={22}>
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" x2="9" y1="12" y2="12" />
              </NavSvg></span>
              تسجيل الخروج
            </button>
          ) : (
            <button className="menu-item" onClick={() => nav('/login')}>
              <span className="menu-item-icon"><NavSvg size={22}>
                <path d="m15.5 7.5 3 3L22 7l-3-3" />
                <path d="m21 2-9.6 9.6" />
                <circle cx="7.5" cy="15.5" r="5.5" />
              </NavSvg></span>
              تسجيل الدخول
            </button>
          )}
          <div className="muted">ALRWAD SHOP</div>
        </div>
      </aside>

      {route.name === 'home' && (
        <Storefront
          announcements={announcements}
          categories={categories}
          currency={currency}
          live={data.live}
          mode="home"
          onOpenProduct={(slug) => go(`/product/${slug}`)}
          onOpenShop={openShop}
          onQueryChange={setQuery}
          onShopCat={setShopCat}
          onToggleWishlist={toggleWishlist}
          products={products}
          query={query}
          settings={settings}
          shopCat={shopCat}
          wishlist={wishlist}
        />
      )}

      {route.name === 'shop' && (
        <Storefront
          announcements={announcements}
          categories={categories}
          currency={currency}
          live={data.live}
          mode="shop"
          onOpenProduct={(slug) => go(`/product/${slug}`)}
          onOpenShop={openShop}
          onQueryChange={setQuery}
          onShopCat={setShopCat}
          onToggleWishlist={toggleWishlist}
          products={products}
          query={query}
          settings={settings}
          shopCat={shopCat}
          wishlist={wishlist}
        />
      )}

      {route.name === 'product' && currentProduct && (
        <ProductDetail
          currency={currency}
          onAdd={(slug, qty, note) => updateCart(addToCart(cart, slug, qty, note))}
          onBack={() => go('/shop')}
          onGoHome={() => go('/')}
          onGoShop={() => openShop('all')}
          onOpenProduct={(slug) => go(`/product/${slug}`)}
          onToggleWishlist={toggleWishlist}
          product={currentProduct}
          products={products}
          settings={settings}
          user={user}
          wishlisted={wishlist.includes(currentProduct.id)}
        />
      )}

      {route.name === 'product' && !currentProduct && (
        <div className="empty">
          المنتج غير موجود.
          <br />
          <button className="btn" onClick={() => go('/')} style={{ marginTop: 12 }}>رجوع للمتجر</button>
        </div>
      )}

      {route.name === 'cart' && (
        <CartPage
          currency={currency}
          lines={cart}
          onBack={() => go('/shop')}
          onClear={() => updateCart([])}
          onGoLogin={() => go('/login')}
          onGoWallet={() => go('/wallet')}
          onGoTrack={(num) => goTrack(num)}
          onQty={(slug, note, qty) => updateCart(setQty(cart, slug, note, qty))}
          onRemove={(slug, note) => updateCart(removeLine(cart, slug, note))}
          products={products}
          settings={settings}
          user={user}
        />
      )}

      {route.name === 'login' && <LoginPage onBack={() => go('/')} />}

      {route.name === 'account' && (
        <AccountPage
          currency={currency}
          onBack={() => go('/')}
          onGoLogin={() => go('/login')}
          onGoTrack={(num) => goTrack(num)}
          onGoWallet={() => go('/wallet')}
          onOpenProduct={(slug) => go(`/product/${slug}`)}
          onToggleWishlist={toggleWishlist}
          products={products}
          settings={settings}
          user={user}
          wishlist={wishlist}
        />
      )}

      {route.name === 'wallet' && (
        <WalletPage onBack={() => go('/')} onGoLogin={() => go('/login')} settings={settings} user={user} />
      )}

      {route.name === 'security' && <SecurityPage onBack={() => go('/')} />}

      {route.name === 'track' && <TrackPage initialNumber={route.number} />}

      <footer className="footer">
        <div className="footer-cols">
          <div className="footer-col">
            <div className="footer-brand">
              <img alt="الرواد شوب" src="/brand/logo-v6.webp" />
              <b>الرواد شوب</b>
            </div>
            <p className="muted">
              متجرك الموثوق لتفعيل اشتراكات الذكاء الاصطناعي وشحن الألعاب والبطاقات
              الرقمية وسداد فواتير ستارلينك في السودان. اطلب من داخل الموقع مباشرة.
            </p>
          </div>
          <div className="footer-col">
            <b>روابط سريعة</b>
            <button onClick={() => go('/')}>الرئيسية</button>
            <button onClick={() => openShop('all')}>المتجر</button>
            <button onClick={() => openShop('all')}>التصنيفات</button>
            <button onClick={() => go('/account')}>حسابي</button>
            <button onClick={() => go('/wallet')}>محفظتي</button>
            <button onClick={() => go('/security')}>الخصوصية والأمان</button>
            <button onClick={() => go('/track')}>تتبع طلبك</button>
          </div>
          <div className="footer-col">
            <b>تواصل مع الدعم</b>
            {supportLinks.map((l) => (
              <a href={l.href} key={l.label} rel="noreferrer" target="_blank">
                {l.label}
              </a>
            ))}
          </div>
        </div>
        <div className="footer-bottom">© 2026 الرواد شوب. جميع الحقوق محفوظة.</div>
      </footer>

      <nav className="bottom-nav">
        <button className={route.name === 'home' ? 'active' : ''} onClick={() => go('/')}>
          <span>
            <NavSvg>
              <path d="m3 9.5 9-7 9 7V20a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
              <path d="M9 22v-9h6v9" />
            </NavSvg>
          </span>
          الرئيسية
        </button>
        <button className={route.name === 'shop' ? 'active' : ''} onClick={() => openShop('all')}>
          <span>
            <NavSvg>
              <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
              <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
              <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
              <path d="M2 7h20" />
              <path d="M22 7v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 10 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 6 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 2 12V7" />
            </NavSvg>
          </span>
          المتجر
        </button>
        <button className={route.name === 'cart' ? 'active' : ''} onClick={() => go('/cart')}>
          <span>
            <NavSvg>
              <circle cx="8" cy="21" r="1" />
              <circle cx="19" cy="21" r="1" />
              <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
            </NavSvg>
            {count > 0 ? <i className="nav-count">{count}</i> : null}
          </span>
          السلة
        </button>
        <button className={route.name === 'wallet' ? 'active' : ''} onClick={() => go('/wallet')}>
          <span>
            <NavSvg>
              <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" />
              <path d="M3 5v14a2 2 0 0 0 2 2h16v-5" />
              <path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
            </NavSvg>
          </span>
          المحفظة
        </button>
        <button onClick={() => setContactOpen(true)}>
          <span>
            <NavSvg>
              <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
            </NavSvg>
          </span>
          تواصل
        </button>
      </nav>

      {contactOpen ? (
        <>
          <div className="sheet-backdrop" onClick={() => setContactOpen(false)} />
          <div className="contact-sheet">
            <div className="sheet-head">
              <b>تواصل مع الدعم</b>
              <button aria-label="إغلاق" className="menu-close" onClick={() => setContactOpen(false)}>
                ✕
              </button>
            </div>
            {supportLinks.map((l) => (
              <a className={`btn btn-block ${l.cls}`} href={l.href} key={l.label} rel="noreferrer" target="_blank">
                {l.label}
              </a>
            ))}
            <p className="muted" style={{ textAlign: 'center', marginTop: 10 }}>
              لتتبع طلبك احتفظ برقم الطلب.
              <br />
              نرد خلال 24 ساعة.
            </p>
          </div>
        </>
      ) : null}

      {currencyOpen ? (
        <>
          <div className="sheet-backdrop" onClick={() => setCurrencyOpen(false)} />
          <div className="currency-modal">
            <div className="sheet-head">
              <b>اختر العملة</b>
              <button aria-label="إغلاق" className="menu-close" onClick={() => setCurrencyOpen(false)}>
                ✕
              </button>
            </div>
            <button
              className={`currency-option ${currency === 'USD' ? 'active' : ''}`}
              onClick={() => {
                setCurrency('USD')
                setCurrencyOpen(false)
              }}
            >
              دولار أمريكي (USD) {currency === 'USD' ? '✓' : ''}
            </button>
            <button
              className={`currency-option ${currency === 'SDG' ? 'active' : ''}`}
              onClick={() => {
                setCurrency('SDG')
                setCurrencyOpen(false)
              }}
            >
              جنيه سوداني (SDG) {currency === 'SDG' ? '✓' : ''}
            </button>
            <p className="muted" style={{ textAlign: 'center', marginTop: 10 }}>
              سيتم تحديث جميع الأسعار تلقائياً عند تغيير العملة.
            </p>
          </div>
        </>
      ) : null}
    </div>
  )
}
