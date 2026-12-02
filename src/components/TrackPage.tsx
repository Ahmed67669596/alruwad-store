import { useState } from 'react'
import { formatSdg, formatUsd } from '../lib/format'
import { rowToOrder } from '../lib/store'
import { supabase } from '../lib/supabase'
import { ORDER_STATUS_LABELS, type Order } from '../lib/types'

/**
 * تتبع الطلب برقم الطلب + رقم الواتساب — يعمل بدون تسجيل دخول.
 * الشرطان معاً إلزاميان (خصوصية الزبائن): لا يكشف أي طلب برقم الطلب وحده.
 */
export default function TrackPage({ initialNumber }: { initialNumber?: string }) {
  const [number, setNumber] = useState(initialNumber ?? '')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [order, setOrder] = useState<Order | null>(null)

  const track = async () => {
    const num = number.trim().replace(/#/g, '').toUpperCase()
    const ph = phone.trim()
    if (!num || !ph) {
      setError('أدخل رقم الطلب ورقم الواتساب المستخدم في الطلب.')
      return
    }
    if (!supabase) {
      setError('قاعدة البيانات غير متصلة حالياً — حاول لاحقاً.')
      return
    }
    setBusy(true)
    setError('')
    setOrder(null)
    const { data, error } = await supabase.rpc('track_order', { p_number: num, p_phone: ph })
    setBusy(false)
    const res = data as { ok?: boolean; error?: string; order?: Record<string, unknown> } | null
    if (error || !res?.ok || !res.order) {
      setError(res?.error ?? 'رقم الطلب أو رقم الواتساب غير صحيح')
      return
    }
    setOrder(rowToOrder(res.order))
  }

  return (
    <div className="detail">
      <h1>تتبع طلبك</h1>
      <p className="muted">
        أدخل رقم الطلب (مثل #64C0D04C) ورقم الواتساب الذي استخدمته في الطلب — الشرطان معاً مطلوبان لعرض حالة
        طلبك.
      </p>
      <div className="panel">
        {error ? <div className="error">{error}</div> : null}
        <div className="field">
          <label>رقم الطلب</label>
          <input
            dir="ltr"
            onChange={(e) => setNumber(e.target.value)}
            placeholder="#XXXXXXXX"
            value={number}
          />
        </div>
        <div className="field">
          <label>رقم الواتساب المستخدم في الطلب</label>
          <input
            dir="ltr"
            inputMode="tel"
            onChange={(e) => setPhone(e.target.value)}
            placeholder="249xxxxxxxxx"
            value={phone}
          />
        </div>
        <button className="btn btn-primary btn-block" disabled={busy} onClick={() => void track()}>
          {busy ? 'جارٍ البحث…' : 'تتبع'}
        </button>
      </div>
      {order ? (
        <div className="panel">
          <h3>
            طلب #{order.id.slice(0, 8).toUpperCase()} —{' '}
            <span style={{ color: 'var(--neon)' }}>
              {ORDER_STATUS_LABELS[order.status] ?? order.status}
            </span>
          </h3>
          <p className="muted">
            {order.customerName} — {new Date(order.createdAt).toLocaleDateString('ar-EG')}
            {order.paidViaWallet ? ' — مدفوع من المحفظة ✓' : ''}
          </p>
          <table className="table">
            <thead>
              <tr>
                <th>المنتج</th>
                <th>الكمية</th>
                <th>السعر</th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((it, i) => (
                <tr key={`${it.product_id}-${i}`}>
                  <td>
                    {it.name}
                    {it.note ? <div className="muted">{it.note}</div> : null}
                  </td>
                  <td>{it.qty}</td>
                  <td>{formatUsd((it.price_usd ?? 0) * it.qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="totals">
            <div>
              <span>المجموع</span>
              <b>{formatUsd(order.totalUsd)}</b>
            </div>
            {order.totalSdg != null ? (
              <div>
                <span>بالجنيه السوداني</span>
                <b>{formatSdg(order.totalSdg)}</b>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
