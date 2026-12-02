import { useState } from 'react'
import { supabase, supabaseConfigured } from '../lib/supabase'

/**
 * صفحة تسجيل الدخول على طراز الراية: خلفية داكنة متدرجة، «مرحباً بعودتك!»،
 * زر «المتابعة مع Google» (OAuth عبر Supabase) + «المتابعة بالبريد الإلكتروني»
 * (رابط سحري عبر signInWithOtp). لا كلمات مرور تُخزَّن عندنا.
 * ملاحظة: زر جوجل لن يعمل حتى تُضاف بيانات OAuth في لوحة Supabase
 * (Authentication → Providers → Google) — انظر DEPLOY_NOTES.md.
 */
export function LoginPage({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const google = async () => {
    if (!supabase) return
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: 'https://alrwad-shop.vercel.app/' },
    })
    setBusy(false)
    if (error) setError('تسجيل الدخول بجوجل غير مفعّل بعد — جرّب البريد الإلكتروني.')
  }

  const emailLogin = async () => {
    if (!supabase) return
    if (!email.includes('@')) {
      setError('أدخل بريداً إلكترونياً صحيحاً.')
      return
    }
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: 'https://alrwad-shop.vercel.app/' },
    })
    setBusy(false)
    if (error) setError('تعذّر إرسال الرابط — تحقق من البريد وحاول مرة أخرى.')
    else setSent(true)
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <img alt="الرواد شوب" className="login-logo" src="/brand/logo-v6.webp" />
        <h1>مرحباً بعودتك!</h1>
        <p className="muted">تسجيل الدخول مطلوب لإتمام أي طلب — نعرف صاحب الطلب ونحميك من الاحتيال. محفظتك وطلباتك بانتظارك.</p>
        {!supabaseConfigured ? (
          <div className="error">تسجيل الدخول غير متاح في وضع المعاينة (لا يوجد اتصال بقاعدة البيانات).</div>
        ) : sent ? (
          <div className="success">
            أرسلنا لك رابط الدخول إلى <b dir="ltr">{email}</b> — افتح بريدك واضغط الرابط لتسجيل الدخول.
          </div>
        ) : (
          <>
            {error ? <div className="error">{error}</div> : null}
            <button className="btn btn-google btn-block" disabled={busy} onClick={() => void google()}>
              <span className="g-mark">G</span>
              المتابعة مع Google
            </button>
            <div className="login-divider">أو</div>
            <div className="field">
              <label>البريد الإلكتروني</label>
              <input
                dir="ltr"
                onChange={(e) => setEmail(e.target.value)}
                placeholder="example@gmail.com"
                type="email"
                value={email}
              />
            </div>
            <button className="btn btn-email btn-block" disabled={busy} onClick={() => void emailLogin()}>
              المتابعة بالبريد الإلكتروني
            </button>
            <p className="muted" style={{ marginTop: 12 }}>
              إذا كنت تمتلك حساب Gmail قديم، يمكنك استخدامه. لا نخزّن كلمات مرور — الدخول برابط يُرسل إلى بريدك.
            </p>
          </>
        )}
        <button className="back-btn" onClick={onBack} style={{ marginTop: 16 }}>
          → العودة للرئيسية
        </button>
      </div>
    </div>
  )
}
