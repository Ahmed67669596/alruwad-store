import { useEffect, useState } from 'react'
import { formatSdg, formatUsd } from '../lib/format'
import { attachReceipt, loadPaymentMethods, rowToOrder, uploadReceipt } from '../lib/store'
import { supabase } from '../lib/supabase'
import { ORDER_STATUS_LABELS, type Order, type PaymentMethod } from '../lib/types'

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
  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [receiptFile, setReceiptFile] = useState<File | null>(null)
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null)
  const [attaching, setAttaching] = useState(false)
  const [attachMsg, setAttachMsg] = useState('')
  const [attachErr, setAttachErr] = useState('')

  useEffect(() => {
    void loadPaymentMethods().then(setMethods)
  }, [])

  const orderMethod = order?.paymentMethodId
    ? methods.find((m) => m.id === order.paymentMethodId) ?? null
    : null

  const onReceiptFile = (f: File | null) => {
    setReceiptFile(f)
    if (receiptPreview) URL.revokeObjectURL(receiptPreview)
    setReceiptPreview(f ? URL.createObjectURL(f) : null)
  }

  const attach = async () => {
    if (!order || !receiptFile) return
    setAttaching(true)
    setAttachMsg('')
    setAttachErr('')
    const up = await uploadReceipt(receiptFile)
    if (!up.ok) {
      setAttaching(false)
      setAttachErr(up.error)
      return
    }
    const res = await attachReceipt(number.trim(), phone.trim(), up.url)
    setAttaching(false)
    if (!res.ok) {
      setAttachErr(res.error)
      return
    }
    setOrder({ ...order, receiptUrl: up.url })
    setReceiptFile(null)
    if (receiptPreview) URL.revokeObjectURL(receiptPreview)
    setReceiptPreview(null)
    setAttachMsg('تم إرفاق صورة الإشعار ✓ — سيراجعها الأدمن.')
  }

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
            {orderMethod ? (
              <div>
                <span>طريقة الدفع</span>
                <b>
                  {orderMethod.name} — <span dir="ltr">{orderMethod.accountNumber}</span>
                </b>
              </div>
            ) : null}
          </div>

          {/* إشعار التحويل: عرضه إن أُرفق، وإرفاقه لاحقاً إن لم يُرفق */}
          <div style={{ marginTop: 16 }}>
            <h3 style={{ marginBottom: 8 }}>🧾 إشعار التحويل</h3>
            {order.receiptUrl ? (
              <a href={order.receiptUrl} rel="noreferrer" target="_blank">
                <img
                  alt="صورة إشعار التحويل"
                  src={order.receiptUrl}
                  style={{ maxWidth: 260, borderRadius: 12 }}
                />
              </a>
            ) : (
              <>
                <p className="muted">لم يُرفق إشعار تحويل لهذا الطلب بعد — أرفق صورة الإشعار هنا ليُراجعها الأدمن.</p>
                {attachErr ? <div className="error">{attachErr}</div> : null}
                {attachMsg ? <div className="success">{attachMsg}</div> : null}
                <label className="btn btn-sm" style={{ display: 'inline-flex' }}>
                  {receiptFile ? 'تغيير الصورة' : 'اختر صورة الإشعار'}
                  <input
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => onReceiptFile(e.target.files?.[0] ?? null)}
                    type="file"
                  />
                </label>
                {receiptPreview ? (
                  <img alt="معاينة إشعار التحويل" src={receiptPreview} style={{ maxWidth: 220, marginTop: 8, borderRadius: 12, display: 'block' }} />
                ) : null}
                {receiptFile ? (
                  <button className="btn btn-primary btn-block" disabled={attaching} onClick={() => void attach()} style={{ marginTop: 10 }}>
                    {attaching ? 'جارٍ الرفع…' : 'إرفاق الإشعار'}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
