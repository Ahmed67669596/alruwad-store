import { useCallback, useEffect, useState } from 'react'
import { Admin } from './components/Admin'
import { CartPage } from './components/CartPage'
import { ProductDetail } from './components/ProductDetail'
import { Storefront } from './components/Storefront'
import './index.css'
import { addToCart, cartCount, loadCart, removeLine, saveCart, setQty } from './lib/cart'
import { loadStoreData, type StoreData } from './lib/store'
import { messengerLink, waLink } from './lib/format'
import type { CartLine } from './lib/types'

type Route =
  | { name: 'home' }
  | { name: 'product'; slug: string }
  | { name: 'cart' }
  | { name: 'admin' }

function parseHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '')
  if (h.startsWith('product/')) return { name: 'product', slug: decodeURIComponent(h.slice(8)) }
  if (h === 'cart') return { name: 'cart' }
  if (h === 'admin') return { name: 'admin' }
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

  useEffect(() => {
    const onHash = () => setRoute(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    void loadStoreData().then(setData)
  }, [])

  useEffect(() => {
    saveCart(cart)
  }, [cart])

  const updateCart = useCallback((next: CartLine[]) => setCart(next), [])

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

  return (
    <div className="app">
      <header className="header">
        <div className="header-inner">
          <div className="brand" onClick={() => go('/')} style={{ cursor: 'pointer' }}>
            <img alt="الرواد ستور" src="/brand/logo-v6.webp" />
            <div className="brand-name">
              الرواد ستور
              <small>ALRUWAD STORE</small>
            </div>
          </div>
          <div className="header-spacer" />
          <button className="cart-btn" onClick={() => go('/cart')}>
            🛒 السلة
            {count > 0 ? <span className="cart-count">{count}</span> : null}
          </button>
        </div>
      </header>

      {route.name === 'home' && (
        <Storefront
          announcements={announcements}
          categories={categories}
          onGoCart={() => go('/cart')}
          onOpenProduct={(slug) => go(`/product/${slug}`)}
          products={products}
          settings={settings}
        />
      )}

      {route.name === 'product' && currentProduct && (
        <ProductDetail
          onAdd={(slug, qty, note) => updateCart(addToCart(cart, slug, qty, note))}
          onBack={() => go('/')}
          product={currentProduct}
          settings={settings}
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
          lines={cart}
          onBack={() => go('/')}
          onClear={() => updateCart([])}
          onQty={(slug, note, qty) => updateCart(setQty(cart, slug, note, qty))}
          onRemove={(slug, note) => updateCart(removeLine(cart, slug, note))}
          products={products}
          settings={settings}
        />
      )}

      {route.name === 'admin' && <Admin />}

      {route.name !== 'admin' && (
        <div className="sticky-bar">
          <a className="btn btn-wa" href={waLink(settings.whatsapp, 'مرحباً الرواد ستور، أريد الاستفسار عن منتجاتكم.')} rel="noreferrer" target="_blank">
            واتساب: ‎+249967669595‏
          </a>
          <a className="btn" href={messengerLink(settings.messengerId)} rel="noreferrer" target="_blank">
            ماسنجر
          </a>
          <button className="btn btn-primary" onClick={() => go('/cart')}>
            السلة {count > 0 ? `(${count})` : ''}
          </button>
        </div>
      )}
    </div>
  )
}
