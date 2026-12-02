import { useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { formatSdg, formatUsd } from '../lib/format'
import { loadLoyaltyBalance, redeemLoyaltyPoints } from '../lib/store'
import { supabase } from '../lib/supabase'
import type { Settings } from '../lib/types'

type TopupStatus = 'pending' | 'approved' | 'rejected'

const TOPUP_LABELS: Record<TopupStatus, string> = {
  pending: 'قيد المراجعة',
  approved: 'مقبول',
  rejected: 'مرفوض',
}

interface Topup {
  id: string
  amountUsd: number
  method: string
  reference: string
  status: TopupStatus
  createdAt: string
}

/**
 * صفحة «محفظتي»: الرصيد الحالي بالدولار (+ ما يعادله بالجنيه)، نموذج
 * «اشحن محفظتك» (المبلغ بالدولار + طريقة الدفع بنكك + رقم مرجعي/ملاحظة)،
 * وسجل طلبات الشحن بحالاتها. الشحن يراجعه الأدمن ويضيف الرصيد عند القبول.
 */
export function WalletPage({
  user,
  settings,
  onBack,
  onGoLogin,
}: {
  user: User | null
  settings: Settings
  onBack: () => void
  onGoLogin: () => void
}) {
  const [balance, setBalance] = useState<number | null>(null)
  const [topups, setTopups] = useState<Topup[]>([])
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('bankak')
  const [reference, setReference] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [redeeming, setRedeeming] = useState(false)
  const [notice, setNotice] = useState('')
  const [redeemMsg, setRedeemMsg] = useState('')
  const [error, setError] = useState('')
  const [points, setPoints] = useState<number | null>(null)
  const [redeemPoints, setRedeemPoints] = useState('')
  const [redeemBusy, setRedeemBusy] = useState(false)
  const [redeemPointsMsg, setRedeemPointsMsg] = useState('')

  const redeemRate = settings.loyaltyRedeemRate ?? 100
  const earnRate = settings.loyaltyEarnPerUsd ?? 1

  const load = async () => {
    if (!user || !supabase) return
    const [w, t] = await Promise.all([
      supabase.from('wallets').select('balance_usd').eq('user_id', user.id).maybeSingle(),
      supabase
        .from('wallet_topups')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50),
    ])
    if (!w.error) setBalance(w.data ? Number((w.data as { balance_usd?: unknown }).balance_usd ?? 0) : 0)
    else setError('تعذّر تحميل المحفظة — قد يكون تحديث قاعدة البيانات لم يُطبَّق بعد.')
    if (!t.error && t.data) {
      setTopups(
        (t.data as Record<string, unknown>[]).map((r) => ({
          id: String(r.id),
          amountUsd: Number(r.amount_usd ?? 0),
          method: String(r.method ?? ''),
          reference: String(r.reference ?? ''),
          status: (String(r.status ?? 'pending') as TopupStatus) ?? 'pending',
          createdAt: String(r.created_at),
        })),
      )
    }
    void loadLoyaltyBalance().then((p) => setPoints(p))
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  const requestTopup = async () => {
    if (!user || !supabase) return
    const amt = Number(amount)
    if (!amt || amt <= 0) {
      setError('أدخل مبلغاً صحيحاً بالدولار.')
      return
    }
    setBusy(true)
    setNotice('')
    setError('')
    const { data, error } = await supabase.rpc('request_topup', {
      p_amount: amt,
      p_method: method,
      p_reference: reference.trim(),
    })
    setBusy(false)
    const res = data as { ok?: boolean; error?: string } | null
    if (error || !res?.ok) {
      setError(res?.error ?? 'تعذّر إرسال طلب الشحن — تحقق من الاتصال وحاول مرة أخرى.')
      return
    }
    setNotice('تم إرسال طلب الشحن — سيراجعه الأدمن ويضيف الرصيد عند القبول.')
    setAmount('')
    setReference('')
    void load()
  }

  /** استبدال كود شحن: يضيف مبلغ الكود إلى الرصيد فوراً (ذرياً من الخادم) */
  const redeemCode = async () => {
    if (!user || !supabase) return
    const c = code.trim().toUpperCase()
    if (!c) {
      setError('أدخل كود الشحن.')
      return
    }
    setRedeeming(true)
    setNotice('')
    setError('')
    setRedeemMsg('')
    const { data, error } = await supabase.rpc('redeem_topup_code', { p_code: c })
    setRedeeming(false)
    const res = data as { ok?: boolean; error?: string; amount_usd?: number; balance?: number } | null
    if (error || !res?.ok) {
      setError(res?.error ?? 'تعذّر استبدال الكود — تحقق من الكود وحاول مرة أخرى.')
      return
    }
    setRedeemMsg(
      `تم شحن رصيدك بـ ${formatUsd(Number(res.amount_usd ?? 0))} — رصيدك الجديد ${formatUsd(Number(res.balance ?? 0))}.`,
    )
    setCode('')
    void load()
  }

  /** استبدال نقاط الولاء برصيد محفظة (بمضاعفات سعر الاستبدال) */
  const redeemPointsNow = async (pts: number) => {
    if (!user) return
    if (!pts || pts <= 0 || pts % redeemRate !== 0) {
      setError(`النقاط تُستبدل بمضاعفات ${redeemRate} نقطة (${redeemRate} نقطة = $1).`)
      return
    }
    setRedeemBusy(true)
    setRedeemPointsMsg('')
    setError('')
    const res = await redeemLoyaltyPoints(pts)
    setRedeemBusy(false)
    if (!res.ok) {
      setError(res.error)
      return
    }
    setRedeemPointsMsg(
      `تم استبدال ${pts.toLocaleString('en-US')} نقطة بـ ${formatUsd(res.usd)} — رصيدك الجديد ${formatUsd(res.wallet)}، ونقاطك المتبقية ${res.balance.toLocaleString('en-US')}.`,
    )
    setRedeemPoints('')
    void load()
  }

  return (
    <div className="detail">
      <button className="back-btn" onClick={onBack}>→ رجوع للمتجر</button>
      <h1 style={{ textAlign: 'right' }}>💳 محفظتي</h1>

      {!user ? (
        <div className="panel">
          <p className="muted">سجّل الدخول أولاً لعرض محفظتك وشحن رصيدك.</p>
          <button className="btn btn-primary btn-block" onClick={onGoLogin}>
            تسجيل الدخول
          </button>
        </div>
      ) : (
        <>
          {error ? <div className="error">{error}</div> : null}
          {notice ? <div className="success">{notice}</div> : null}

          <div className="panel wallet-balance">
            <span className="muted">رصيدك الحالي</span>
            <b>{balance != null ? formatUsd(balance) : '—'}</b>
            {balance != null && settings.exchangeRate ? (
              <span className="muted">≈ {formatSdg(balance * settings.exchangeRate)}</span>
            ) : null}
          </div>

          <div className="panel">
            <h3>اشحن محفظتك</h3>
            <p className="muted">
              حوّل المبلغ عبر بنكك ثم أدخل المبلغ والرقم المرجعي — يراجع الأدمن طلبك ويضيف الرصيد عند التأكد من التحويل.
            </p>
            <div className="form-grid two">
              <div className="field">
                <label>المبلغ بالدولار *</label>
                <input
                  inputMode="decimal"
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="مثال: 20"
                  type="number"
                  value={amount}
                />
              </div>
              <div className="field">
                <label>طريقة الدفع</label>
                <select onChange={(e) => setMethod(e.target.value)} value={method}>
                  <option value="bankak">بنكك</option>
                  <option value="other">أخرى</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label>رقم مرجعي / ملاحظة</label>
              <input
                onChange={(e) => setReference(e.target.value)}
                placeholder="رقم عملية التحويل أو ملاحظة"
                value={reference}
              />
            </div>
            <button className="btn btn-primary btn-block" disabled={busy} onClick={() => void requestTopup()} style={{ marginTop: 12 }}>
              {busy ? 'جارٍ الإرسال…' : 'إرسال طلب الشحن'}
            </button>
          </div>

          <div className="panel">
            <h3>⭐ نقاط الولاء</h3>
            <p className="muted">
              تكسب {earnRate} نقطة لكل $1 من طلباتك المؤكدة، وتستبدل {redeemRate} نقطة بـ $1 رصيد محفظة.
            </p>
            <div className="wallet-balance" style={{ marginBottom: 12 }}>
              <span className="muted">نقاطك الحالية</span>
              <b>{points != null ? `${points.toLocaleString('en-US')} نقطة` : '—'}</b>
              {points != null && points >= redeemRate ? (
                <span className="muted">≈ {formatUsd(Math.floor(points / redeemRate))} رصيد محفظة</span>
              ) : null}
            </div>
            {redeemPointsMsg ? <div className="success">{redeemPointsMsg}</div> : null}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              {[1, 5, 10].map((usd) => {
                const pts = usd * redeemRate
                return (
                  <button
                    className="btn btn-sm"
                    disabled={redeemBusy || points == null || points < pts}
                    key={usd}
                    onClick={() => void redeemPointsNow(pts)}
                  >
                    استبدل {pts.toLocaleString('en-US')} نقطة بـ ${usd}
                  </button>
                )
              })}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                inputMode="numeric"
                onChange={(e) => setRedeemPoints(e.target.value)}
                placeholder={`عدد النقاط (مضاعفات ${redeemRate})`}
                style={{ flex: 1, minWidth: 160 }}
                type="number"
                value={redeemPoints}
              />
              <button
                className="btn btn-primary"
                disabled={redeemBusy || !redeemPoints}
                onClick={() => void redeemPointsNow(Number(redeemPoints) || 0)}
              >
                {redeemBusy ? 'جارٍ الاستبدال…' : 'استبدل النقاط'}
              </button>
            </div>
          </div>

          <div className="panel">
            <h3>اشحن رصيدك بكود</h3>
            <p className="muted">
              أدخل كود الشحن (مثل كروت القسائم) ليُضاف مبلغه إلى رصيدك فوراً — بدون انتظار مراجعة.
            </p>
            {redeemMsg ? <div className="success">{redeemMsg}</div> : null}
            <div className="field">
              <label>كود الشحن</label>
              <input dir="ltr" onChange={(e) => setCode(e.target.value)} placeholder="ALRWAD-XXXX-XXXX" value={code} />
            </div>
            <button className="btn btn-primary btn-block" disabled={redeeming} onClick={() => void redeemCode()} style={{ marginTop: 12 }}>
              {redeeming ? 'جارٍ الشحن…' : 'اشحن'}
            </button>
          </div>

          <div className="panel">
            <h3>سجل طلبات الشحن</h3>
            {topups.length === 0 ? (
              <p className="muted">لا توجد طلبات شحن بعد.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>المبلغ</th>
                    <th>الطريقة</th>
                    <th>المرجع</th>
                    <th>التاريخ</th>
                    <th>الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {topups.map((t) => (
                    <tr key={t.id}>
                      <td>{formatUsd(t.amountUsd)}</td>
                      <td>{t.method === 'bankak' ? 'بنكك' : t.method}</td>
                      <td>{t.reference || '—'}</td>
                      <td>{new Date(t.createdAt).toLocaleDateString('ar')}</td>
                      <td>{TOPUP_LABELS[t.status] ?? t.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  )
}
