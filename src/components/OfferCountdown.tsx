import { useEffect, useState } from 'react'
import { loadActiveOffer } from '../lib/store'
import type { ActiveOffer } from '../lib/types'

/** تنسيق المدة المتبقية للعرض: «2 يوم 5 ساعة 14 دقيقة» / «5 ساعة 14 دقيقة 30 ثانية» */
export function formatRemaining(ms: number): string {
  if (ms <= 0) return 'انتهى العرض'
  const totalSec = Math.floor(ms / 1000)
  const days = Math.floor(totalSec / 86400)
  const hours = Math.floor((totalSec % 86400) / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  if (days > 0) return `${days} يوم ${hours} ساعة ${mins} دقيقة`
  if (hours > 0) return `${hours} ساعة ${mins} دقيقة ${secs} ثانية`
  return `${mins} دقيقة ${secs} ثانية`
}

/**
 * بانر العدّاد التنازلي لأقرب كود خصم نشط له تاريخ انتهاء.
 * يعيد استخدام أكواد الخصم الموجودة فقط — بلا أسعار أو خصومات مخترعة.
 * يختفي بصمت عند غياب أي عرض أو قبل تطبيق الترحيل.
 */
export function OfferCountdown() {
  const [offer, setOffer] = useState<ActiveOffer | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let alive = true
    void loadActiveOffer().then((o) => {
      if (alive) setOffer(o)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!offer) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [offer])

  if (!offer) return null
  const remaining = new Date(offer.expiresAt).getTime() - now
  if (remaining <= 0) return null
  const label = offer.type === 'percent' ? `خصم ${offer.value}%` : `خصم $${offer.value}`
  return (
    <div className="offer-countdown">
      <span>⏳ عرض خاص ينتهي خلال <b>{formatRemaining(remaining)}</b></span>
      <span>
        — استخدم كود <b dir="ltr">{offer.code}</b> ({label}) في السلة
      </span>
    </div>
  )
}
