import { formatSdg, formatUsd, messengerLink, priceLabel, usdToSdg, waLink } from '../lib/format'
import type { CartLine, Product, Settings } from '../lib/types'

export function CartPage({
  lines,
  products,
  settings,
  onQty,
  onRemove,
  onClear,
  onBack,
}: {
  lines: CartLine[]
  products: Product[]
  settings: Settings
  onQty: (slug: string, note: string, qty: number) => void
  onRemove: (slug: string, note: string) => void
  onClear: () => void
  onBack: () => void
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

  const waMessage = (() => {
    const parts = ['مرحباً الرواد ستور، أريد طلب:']
    for (const l of lines) {
      const p = bySlug.get(l.slug)
      if (!p) continue
      let line = `• ${p.nameAr} × ${l.qty}`
      if (l.note) line += ` — الفئة: ${l.note}`
      if (p.priceUsd != null) line += ` — ${priceLabel(p.priceKind, p.priceUsd)}`
      parts.push(line)
    }
    if (totalUsd > 0) parts.push(`الإجمالي: ${formatUsd(totalUsd)}`)
    if (totalSdg != null && totalUsd > 0) parts.push(`≈ ${formatSdg(totalSdg)} بالجنيه`)
    if (hasUnpriced) parts.push('ملاحظة: بعض المنتجات سعرها يتأكد في الخاص.')
    return parts.join('\n')
  })()

  return (
    <div className="detail">
      <button className="back-btn" onClick={onBack}>→ رجوع للمتجر</button>
      <h1 style={{ textAlign: 'right' }}>🛒 السلة</h1>
      {lines.length === 0 ? (
        <div className="empty">
          سلتك فارغة.
          <br />
          تصفح المنتجات وأضف ما يعجبك.
        </div>
      ) : (
        <>
          {lines.map((l) => {
            const p = bySlug.get(l.slug)
            if (!p) return null
            const lineUsd = p.priceUsd != null ? p.priceUsd * l.qty : null
            const lineSdg =
              lineUsd != null && settings.exchangeRate != null
                ? lineUsd * settings.exchangeRate
                : null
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
                      ? `${priceLabel(p.priceKind, p.priceUsd)}${p.priceNote ? ` — ${p.priceNote}` : ''}`
                      : 'السعر يتأكد في الخاص'}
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
                  {lineUsd != null ? formatUsd(lineUsd) : '—'}
                  {lineSdg != null ? <div style={{ fontSize: 11, color: '#94a3b8' }}>≈ {formatSdg(lineSdg)}</div> : null}
                </div>
              </div>
            )
          })}

          <div className="totals">
            <div><span>عدد المنتجات</span><b>{lines.reduce((n, l) => n + l.qty, 0)}</b></div>
            {totalUsd > 0 ? (
              <>
                <div><span>الإجمالي بالدولار</span><b>{formatUsd(totalUsd)}</b></div>
                {totalSdg != null ? (
                  <div className="grand"><span>الإجمالي بالجنيه</span><span>≈ {formatSdg(totalSdg)}</span></div>
                ) : null}
              </>
            ) : null}
            {hasUnpriced ? (
              <div><span>ملاحظة</span><b>بعض الأسعار تُؤكَّد في الخاص</b></div>
            ) : null}
          </div>

          <div className="order-row">
            <a className="btn btn-wa btn-block" href={waLink(settings.whatsapp, waMessage)} rel="noreferrer" target="_blank">
              اطلب عبر واتساب
            </a>
            <a className="btn btn-block" href={messengerLink(settings.messengerId)} rel="noreferrer" target="_blank">
              اطلب عبر ماسنجر
            </a>
          </div>
          <div style={{ marginTop: 10 }}>
            <button className="btn btn-danger btn-block" onClick={onClear}>إفراغ السلة</button>
          </div>
          <p className="muted" style={{ marginTop: 12 }}>
            بالضغط على «اطلب عبر واتساب» تُرسَل رسالة جاهزة فيها كل منتجاتك والكميات والإجمالي.
            الدفع بالجنيه عبر بنكك بعد تأكيد الطلب في الخاص.
          </p>
        </>
      )}
    </div>
  )
}
