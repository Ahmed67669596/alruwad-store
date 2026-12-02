import { formatSdg, formatUsd } from '../lib/format'
import { ORDER_STATUS_LABELS, type Order } from '../lib/types'

/**
 * فاتورة طلب قابلة للطباعة — تُفتح في نافذة منبثقة داخل الصفحة،
 * وزر «طباعة / حفظ PDF» يستدعي طباعة المتصفح (حفظ كـ PDF من نافذة الطباعة).
 * بلا مكتبة PDF خارجية. تُستخدم من لوحة الأدمن ومن «طلباتي» في حساب الزبون.
 */
export function Invoice({
  order,
  exchangeRate,
  onClose,
}: {
  order: Order
  exchangeRate: number | null
  onClose: () => void
}) {
  const num = order.id.slice(0, 8).toUpperCase()
  const sdg = order.totalSdg ?? (exchangeRate != null ? order.totalUsd * exchangeRate : null)
  return (
    <div className="invoice-overlay" onClick={onClose}>
      <div className="invoice-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="invoice-head">
          <div>
            <b className="invoice-brand">الرواد شوب</b>
            <div className="muted" dir="ltr">ALRWAD SHOP</div>
          </div>
          <div style={{ textAlign: 'left' }}>
            <b>فاتورة طلب</b>
            <div dir="ltr">#{num}</div>
          </div>
        </div>
        <div className="invoice-meta">
          <span>التاريخ: {new Date(order.createdAt).toLocaleString('ar')}</span>
          <span>الزبون: {order.customerName}</span>
          <span dir="ltr">واتساب: {order.customerPhone}</span>
          {order.customerEmail ? <span dir="ltr">حساب الزبون: {order.customerEmail}</span> : null}
          <span>الحالة: {ORDER_STATUS_LABELS[order.status] ?? order.status}</span>
          {order.paidViaWallet ? <span>✅ مدفوع من المحفظة</span> : null}
        </div>
        <table className="table invoice-table">
          <thead>
            <tr>
              <th>المنتج</th>
              <th>الكمية</th>
              <th>السعر</th>
              <th>الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((it, i) => (
              <tr key={i}>
                <td>
                  {it.name}
                  {it.note ? <div className="muted" style={{ fontSize: 12 }}>الفئة: {it.note}</div> : null}
                </td>
                <td>{it.qty}</td>
                <td>{it.price_usd != null ? formatUsd(it.price_usd) : 'يتأكد في الخاص'}</td>
                <td>
                  {it.price_usd != null ? formatUsd(it.price_usd * it.qty) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="invoice-totals">
          {order.discountUsd != null && order.discountUsd > 0 ? (
            <div>
              <span>
                الخصم {order.discountCode ? <span dir="ltr">({order.discountCode})</span> : ''}
              </span>
              <b>−{formatUsd(order.discountUsd)}</b>
            </div>
          ) : null}
          <div>
            <span>الإجمالي بالدولار</span>
            <b>{formatUsd(order.totalUsd)}</b>
          </div>
          <div>
            <span>الإجمالي بالجنيه</span>
            <b>{sdg != null ? formatSdg(sdg) : '—'}</b>
          </div>
        </div>
        <p className="muted invoice-foot">شكراً لتسوقك من الرواد شوب — احتفظ برقم الطلب لتتبع طلبك.</p>
        <div className="invoice-actions">
          <button className="btn btn-primary" onClick={() => window.print()}>
            🖨️ طباعة / حفظ PDF
          </button>
          <button className="btn" onClick={onClose}>إغلاق</button>
        </div>
      </div>
    </div>
  )
}
