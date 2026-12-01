import { useCallback, useEffect, useMemo, useState } from 'react'
import { adminClient, getAdminToken, setAdminToken, supabase, supabaseConfigured } from '../lib/supabase'
import type { AdminLogEntry, Category, Product, Settings } from '../lib/types'

type Tab = 'overview' | 'products' | 'categories' | 'announcements' | 'settings' | 'log' | 'code'

interface RpcResult {
  ok: boolean
  token?: string | null
  error?: string | null
  locked_until?: string | null
  code_set?: boolean
}

async function callRpc(fn: string, args: Record<string, string>): Promise<RpcResult> {
  if (!supabase) return { ok: false, error: 'Supabase غير مضبوطة' }
  const { data, error } = await supabase.rpc(fn, args)
  if (error) return { ok: false, error: error.message }
  return (data as RpcResult) ?? { ok: false, error: 'لا يوجد رد' }
}

const emptyProduct = (): Partial<Product> => ({
  slug: '',
  nameAr: '',
  nameEn: '',
  category: '',
  catLabel: '',
  description: '',
  priceKind: 'exact',
  priceUsd: null,
  priceNote: '',
  priceTag: '',
  imageUrl: '',
  markLetter: '',
  visible: true,
  featured: false,
  sortOrder: 0,
  waMessage: '',
})

export function Admin() {
  const [codeSet, setCodeSet] = useState<boolean | null>(null)
  const [lockedUntil, setLockedUntil] = useState<string | null>(null)
  const [authed, setAuthed] = useState(false)
  const [code, setCode] = useState('')
  const [newCode, setNewCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [tab, setTab] = useState<Tab>('overview')

  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [announcements, setAnnouncements] = useState<{ id: string; text: string; active: boolean; sortOrder: number }[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [log, setLog] = useState<AdminLogEntry[]>([])
  const [loading, setLoading] = useState(false)

  const [editProduct, setEditProduct] = useState<Partial<Product> | null>(null)
  const [editCat, setEditCat] = useState<{ key: string; name: string; blurb: string } | null>(null)
  const [newCatName, setNewCatName] = useState('')
  const [newCatBlurb, setNewCatBlurb] = useState('')
  const [newAnnText, setNewAnnText] = useState('')
  const [uploading, setUploading] = useState(false)

  const checkStatus = useCallback(async () => {
    if (!supabaseConfigured || !supabase) return
    const { data } = await supabase.rpc('admin_status')
    const st = (data ?? {}) as { code_set?: boolean; locked?: boolean; locked_until?: string | null }
    setCodeSet(st.code_set ?? false)
    setLockedUntil(st.locked_until ?? null)
    if (getAdminToken()) setAuthed(true)
  }, [])

  useEffect(() => {
    void checkStatus()
  }, [checkStatus])

  const loadAll = useCallback(async () => {
    const client = adminClient()
    if (!client) return
    setLoading(true)
    try {
      const [p, c, a, s, l] = await Promise.all([
        client.from('products').select('*').order('sort_order'),
        client.from('categories').select('*').order('sort_order'),
        client.from('announcements').select('*').order('sort_order'),
        client.from('settings').select('key, value'),
        client.from('admin_log').select('*').order('created_at', { ascending: false }).limit(50),
      ])
      if (p.data) {
        setProducts(
          (p.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            slug: String(r.slug),
            nameAr: String(r.name_ar),
            nameEn: (r.name_en as string | null) ?? null,
            category: String(r.category),
            catLabel: (r.cat_label as string | null) ?? null,
            description: String(r.description ?? ''),
            priceKind: (r.price_kind as Product['priceKind']) ?? 'exact',
            priceUsd: (r.price_usd as number | null) ?? null,
            priceNote: String(r.price_note ?? ''),
            priceTag: (r.price_tag as string | null) ?? null,
            imageUrl: (r.image_url as string | null) ?? null,
            markClass: String(r.mark_class ?? 'generic'),
            markLetter: (r.mark_letter as string | null) ?? null,
            visible: Boolean(r.visible),
            featured: Boolean(r.featured),
            sortOrder: Number(r.sort_order ?? 0),
            waMessage: String(r.wa_message ?? ''),
          })),
        )
      }
      if (c.data) {
        setCategories(
          (c.data as Record<string, unknown>[]).map((r) => ({
            key: String(r.key),
            name: String(r.name),
            blurb: String(r.blurb ?? ''),
            sortOrder: Number(r.sort_order ?? 0),
          })),
        )
      }
      if (a.data) {
        setAnnouncements(
          (a.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            text: String(r.text),
            active: Boolean(r.active),
            sortOrder: Number(r.sort_order ?? 0),
          })),
        )
      }
      if (s.data) {
        const map = new Map((s.data as { key: string; value: string }[]).map((r) => [r.key, r.value]))
        const rate = map.get('exchange_rate')
        setSettings({
          exchangeRate: rate ? Number(rate) : null,
          whatsapp: map.get('whatsapp') ?? '',
          messengerId: map.get('messenger_id') ?? '',
          facebookUrl: map.get('facebook_url') ?? '',
        })
      }
      if (l.data) {
        setLog(
          (l.data as Record<string, unknown>[]).map((r) => ({
            id: String(r.id),
            action: String(r.action),
            detail: (r.detail as string | null) ?? null,
            createdAt: String(r.created_at),
          })),
        )
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (authed) void loadAll()
  }, [authed, loadAll])

  const logAction = useCallback(async (action: string, detail: string) => {
    const client = adminClient()
    if (!client) return
    await client.from('admin_log').insert({ action, detail })
  }, [])

  const handleLogin = async () => {
    setBusy(true)
    setError('')
    try {
      const res = codeSet ? await callRpc('verify_admin_code', { p_code: code }) : await callRpc('set_admin_code', { p_code: code })
      if (!res.ok || !res.token) {
        setError(res.error ?? 'رمز غير صحيح')
        if (res.locked_until) setLockedUntil(res.locked_until)
        return
      }
      setAdminToken(res.token)
      setAuthed(true)
      setCode('')
      if (!codeSet) setCodeSet(true)
    } finally {
      setBusy(false)
    }
  }

  const logout = () => {
    setAdminToken(null)
    setAuthed(false)
  }

  const stats = useMemo(() => {
    const perCat = new Map<string, number>()
    for (const p of products) perCat.set(p.category, (perCat.get(p.category) ?? 0) + 1)
    return {
      total: products.length,
      visible: products.filter((p) => p.visible).length,
      hidden: products.filter((p) => !p.visible).length,
      featured: products.filter((p) => p.featured).length,
      priced: products.filter((p) => p.priceUsd != null).length,
      perCategory: perCat,
    }
  }, [products])

  const saveProduct = async () => {
    const client = adminClient()
    if (!client || !editProduct) return
    setBusy(true)
    setError('')
    try {
      const row = {
        slug: (editProduct.slug ?? '').trim(),
        name_ar: (editProduct.nameAr ?? '').trim(),
        name_en: (editProduct.nameEn ?? '').trim() || null,
        category: editProduct.category ?? categories[0]?.key ?? 'other',
        cat_label: (editProduct.catLabel ?? '').trim() || null,
        description: editProduct.description ?? '',
        price_kind: editProduct.priceKind ?? 'exact',
        price_usd: editProduct.priceUsd ?? null,
        price_note: editProduct.priceNote ?? '',
        price_tag: (editProduct.priceTag ?? '').trim() || null,
        image_url: (editProduct.imageUrl ?? '').trim() || null,
        mark_class: 'generic',
        mark_letter: (editProduct.markLetter ?? '').trim() || null,
        visible: editProduct.visible ?? true,
        featured: editProduct.featured ?? false,
        sort_order: editProduct.sortOrder ?? 0,
        wa_message: editProduct.waMessage ?? '',
      }
      if (!row.slug || !row.name_ar) {
        setError('اسم المنتج والـ slug مطلوبان')
        return
      }
      if (editProduct.id) {
        const { error: e } = await client.from('products').update(row).eq('id', editProduct.id)
        if (e) throw new Error(e.message)
        await logAction('تعديل منتج', row.name_ar)
      } else {
        const { error: e } = await client.from('products').insert(row)
        if (e) throw new Error(e.message)
        await logAction('إضافة منتج', row.name_ar)
      }
      setEditProduct(null)
      setNotice('تم حفظ المنتج')
      await loadAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حدث خطأ')
    } finally {
      setBusy(false)
    }
  }

  const deleteProduct = async (p: Product) => {
    const client = adminClient()
    if (!client) return
    if (!confirm(`حذف المنتج «${p.nameAr}» نهائياً؟`)) return
    await client.from('products').delete().eq('id', p.id)
    await logAction('حذف منتج', p.nameAr)
    await loadAll()
  }

  const toggleVisibility = async (p: Product) => {
    const client = adminClient()
    if (!client) return
    await client.from('products').update({ visible: !p.visible }).eq('id', p.id)
    await logAction(p.visible ? 'إخفاء منتج' : 'إظهار منتج', p.nameAr)
    await loadAll()
  }

  const toggleFeatured = async (p: Product) => {
    const client = adminClient()
    if (!client) return
    await client.from('products').update({ featured: !p.featured }).eq('id', p.id)
    await logAction(p.featured ? 'إلغاء تمييز منتج' : 'تمييز منتج', p.nameAr)
    await loadAll()
  }

  const uploadImage = async (file: File) => {
    const client = adminClient()
    if (!client || !editProduct) return
    setUploading(true)
    try {
      const ext = file.name.split('.').pop() ?? 'webp'
      const path = `${editProduct.slug || 'product'}-${Date.now()}.${ext}`
      const { error: e } = await client.storage.from('product-images').upload(path, file, {
        cacheControl: '3600',
        upsert: false,
      })
      if (e) throw new Error(e.message)
      const { data } = client.storage.from('product-images').getPublicUrl(path)
      setEditProduct({ ...editProduct, imageUrl: data.publicUrl })
      setNotice('تم رفع الصورة — احفظ المنتج لتأكيدها')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'فشل رفع الصورة')
    } finally {
      setUploading(false)
    }
  }

  const createCategory = async () => {
    const client = adminClient()
    if (!client) return
    const name = newCatName.trim()
    if (!name) return
    const key = `cat-${Date.now().toString(36)}`
    const { error: e } = await client
      .from('categories')
      .insert({ key, name, blurb: newCatBlurb.trim(), sort_order: categories.length * 10 })
    if (e) {
      setError(e.message)
      return
    }
    await logAction('إضافة تصنيف', name)
    setNewCatName('')
    setNewCatBlurb('')
    await loadAll()
  }

  const renameCategory = async () => {
    const client = adminClient()
    if (!client || !editCat) return
    const { error: e } = await client
      .from('categories')
      .update({ name: editCat.name.trim(), blurb: editCat.blurb.trim() })
      .eq('key', editCat.key)
    if (e) {
      setError(e.message)
      return
    }
    await logAction('تعديل تصنيف', editCat.name)
    setEditCat(null)
    await loadAll()
  }

  const deleteCategory = async (key: string, name: string, force: boolean) => {
    const client = adminClient()
    if (!client) return
    const linked = products.filter((p) => p.category === key).length
    if (linked > 0 && !force) {
      if (!confirm(`التصنيف «${name}» مرتبط بـ ${linked} منتج. حذف قسري سيترك المنتجات بدون تصنيف ظاهر. هل أنت متأكد؟`)) return
    } else if (!confirm(`حذف التصنيف «${name}»؟`)) return
    const { error: e } = await client.from('categories').delete().eq('key', key)
    if (e) {
      setError(e.message)
      return
    }
    await logAction('حذف تصنيف', name)
    await loadAll()
  }

  const saveSettings = async () => {
    const client = adminClient()
    if (!client || !settings) return
    setBusy(true)
    try {
      const rows = [
        { key: 'exchange_rate', value: settings.exchangeRate != null ? String(settings.exchangeRate) : '' },
        { key: 'whatsapp', value: settings.whatsapp },
        { key: 'messenger_id', value: settings.messengerId },
        { key: 'facebook_url', value: settings.facebookUrl },
      ]
      for (const r of rows) {
        const { error: e } = await client
          .from('settings')
          .upsert({ key: r.key, value: r.value }, { onConflict: 'key' })
        if (e) throw new Error(e.message)
      }
      await logAction('تعديل الإعدادات', `سعر الصرف: ${settings.exchangeRate ?? '—'}`)
      setNotice('تم حفظ الإعدادات')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حدث خطأ')
    } finally {
      setBusy(false)
    }
  }

  const saveAnnouncement = async (text: string) => {
    const client = adminClient()
    if (!client || !text.trim()) return
    const { error: e } = await client
      .from('announcements')
      .insert({ text: text.trim(), active: true, sort_order: announcements.length * 10 })
    if (e) {
      setError(e.message)
      return
    }
    await logAction('إضافة إعلان', text.trim().slice(0, 60))
    setNewAnnText('')
    await loadAll()
  }

  const toggleAnnouncement = async (id: string, active: boolean) => {
    const client = adminClient()
    if (!client) return
    await client.from('announcements').update({ active: !active }).eq('id', id)
    await loadAll()
  }

  const deleteAnnouncement = async (id: string) => {
    const client = adminClient()
    if (!client) return
    if (!confirm('حذف هذا الإعلان؟')) return
    await client.from('announcements').delete().eq('id', id)
    await loadAll()
  }

  const changeCode = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await callRpc('change_admin_code', { p_current: code, p_new: newCode })
      if (!res.ok) {
        setError(res.error ?? 'تعذر تغيير الرمز')
        return
      }
      setNotice('تم تغيير رمز الأدمن — استخدم الرمز الجديد في المرة القادمة')
      setCode('')
      setNewCode('')
    } finally {
      setBusy(false)
    }
  }

  if (!supabaseConfigured) {
    return (
      <div className="admin">
        <h1>لوحة أدمن الرواد ستور</h1>
        <div className="error">
          لوحة الأدمن تحتاج اتصال Supabase. اضبط متغيرات البيئة VITE_SUPABASE_URL و
          VITE_SUPABASE_ANON_KEY في ملف ‎.env‎ ثم أعد النشر.
        </div>
      </div>
    )
  }

  if (!authed) {
    return (
      <div className="admin" style={{ maxWidth: 480 }}>
        <h1>🔐 دخول الأدمن</h1>
        <p className="muted">
          {codeSet === false
            ? 'هذه أول مرة — اختر رمز أدمن خاصاً بك (4 أحرف على الأقل). احفظه جيداً، فهو مفتاح اللوحة.'
            : 'أدخل رمز الأدمن للمتابعة.'}
        </p>
        {lockedUntil ? (
          <div className="error">اللوحة مقفلة مؤقتاً بعد محاولات خاطئة — حتى {new Date(lockedUntil).toLocaleString('ar')}</div>
        ) : null}
        {error ? <div className="error">{error}</div> : null}
        <div className="field">
          <label>{codeSet === false ? 'رمز أدمن جديد' : 'رمز الأدمن'}</label>
          <input
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && code.length >= 4 && void handleLogin()}
            placeholder="••••"
            type="password"
            value={code}
          />
        </div>
        <div style={{ marginTop: 14 }}>
          <button className="btn btn-primary btn-block" disabled={busy || code.length < 4} onClick={() => void handleLogin()}>
            {busy ? 'جارٍ التحقق…' : codeSet === false ? 'تعيين الرمز والدخول' : 'دخول'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="admin">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1>لوحة أدمن الرواد ستور</h1>
        <button className="btn btn-sm" onClick={logout}>تسجيل الخروج</button>
      </div>
      {notice ? <div className="success">{notice}</div> : null}
      {error ? <div className="error">{error}</div> : null}

      <div className="admin-tabs">
        {(
          [
            ['overview', 'نظرة عامة'],
            ['products', 'المنتجات'],
            ['categories', 'التصنيفات'],
            ['announcements', 'الإعلانات'],
            ['settings', 'الإعدادات'],
            ['log', 'سجل النشاط'],
            ['code', 'تغيير الرمز'],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button className={`admin-tab ${tab === t ? 'active' : ''}`} key={t} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>

      {loading ? <p className="muted">جارٍ التحميل…</p> : null}

      {tab === 'overview' && (
        <div className="panel">
          <h3>إحصائيات المتجر</h3>
          <div className="stat-grid">
            <div className="stat"><b>{stats.total}</b><span>إجمالي المنتجات</span></div>
            <div className="stat"><b>{stats.visible}</b><span>ظاهرة</span></div>
            <div className="stat"><b>{stats.hidden}</b><span>مخفية</span></div>
            <div className="stat"><b>{stats.featured}</b><span>مميزة</span></div>
            <div className="stat"><b>{stats.priced}</b><span>بسعر ثابت</span></div>
            <div className="stat"><b>{stats.total - stats.priced}</b><span>سعرها حسب الفئة</span></div>
            <div className="stat"><b>{categories.length}</b><span>تصنيفات</span></div>
            <div className="stat"><b>{settings?.exchangeRate?.toLocaleString('en-US') ?? '—'}</b><span>سعر الصرف (جنيه/دولار)</span></div>
          </div>
          <h3 style={{ marginTop: 18 }}>المنتجات حسب التصنيف</h3>
          {categories.map((c) => (
            <div key={c.key} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #1e293b' }}>
              <span>{c.name}</span>
              <b>{stats.perCategory.get(c.key) ?? 0}</b>
            </div>
          ))}
        </div>
      )}

      {tab === 'products' && (
        <div>
          <button
            className="btn btn-primary"
            onClick={() => setEditProduct({ ...emptyProduct(), category: categories[0]?.key ?? 'other' })}
            style={{ marginBottom: 12 }}
          >
            + إضافة منتج جديد
          </button>
          {editProduct ? (
            <div className="panel">
              <h3>{editProduct.id ? 'تعديل منتج' : 'منتج جديد'}</h3>
              <div className="form-grid two">
                <div className="field"><label>الاسم بالعربي *</label><input onChange={(e) => setEditProduct({ ...editProduct, nameAr: e.target.value })} value={editProduct.nameAr ?? ''} /></div>
                <div className="field"><label>الاسم بالإنجليزي</label><input onChange={(e) => setEditProduct({ ...editProduct, nameEn: e.target.value })} value={editProduct.nameEn ?? ''} /></div>
                <div className="field"><label>الـ slug *</label><input dir="ltr" onChange={(e) => setEditProduct({ ...editProduct, slug: e.target.value })} value={editProduct.slug ?? ''} /></div>
                <div className="field">
                  <label>التصنيف</label>
                  <select onChange={(e) => setEditProduct({ ...editProduct, category: e.target.value })} value={editProduct.category ?? ''}>
                    {categories.map((c) => (
                      <option key={c.key} value={c.key}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field"><label>نوع السعر</label>
                  <select onChange={(e) => setEditProduct({ ...editProduct, priceKind: e.target.value as Product['priceKind'] })} value={editProduct.priceKind ?? 'exact'}>
                    <option value="exact">سعر ثابت</option>
                    <option value="from">ابتداءً من</option>
                    <option value="approx">حوالي</option>
                  </select>
                </div>
                <div className="field"><label>السعر بالدولار (فارغ = حسب الفئة)</label><input inputMode="decimal" onChange={(e) => setEditProduct({ ...editProduct, priceUsd: e.target.value ? Number(e.target.value) : null })} type="number" value={editProduct.priceUsd ?? ''} /></div>
                <div className="field"><label>ملاحظة السعر (مثال: شهرياً)</label><input onChange={(e) => setEditProduct({ ...editProduct, priceNote: e.target.value })} value={editProduct.priceNote ?? ''} /></div>
                <div className="field"><label>شارة السعر (مثال: السعر حسب الخدمة)</label><input onChange={(e) => setEditProduct({ ...editProduct, priceTag: e.target.value })} value={editProduct.priceTag ?? ''} /></div>
                <div className="field"><label>حرف الشعار (عند غياب الصورة)</label><input onChange={(e) => setEditProduct({ ...editProduct, markLetter: e.target.value })} value={editProduct.markLetter ?? ''} /></div>
                <div className="field"><label>ترتيب العرض</label><input inputMode="numeric" onChange={(e) => setEditProduct({ ...editProduct, sortOrder: Number(e.target.value) || 0 })} type="number" value={editProduct.sortOrder ?? 0} /></div>
              </div>
              <div className="field"><label>الوصف</label><textarea onChange={(e) => setEditProduct({ ...editProduct, description: e.target.value })} rows={3} value={editProduct.description ?? ''} /></div>
              <div className="field"><label>رسالة الواتساب الجاهزة</label><textarea onChange={(e) => setEditProduct({ ...editProduct, waMessage: e.target.value })} rows={2} value={editProduct.waMessage ?? ''} /></div>
              <div className="field">
                <label>صورة المنتج</label>
                <input onChange={(e) => setEditProduct({ ...editProduct, imageUrl: e.target.value })} placeholder="رابط صورة (أو ارفع من جهازك بالأسفل)" value={editProduct.imageUrl ?? ''} />
                <div style={{ marginTop: 8 }}>
                  <label className="btn btn-sm" style={{ display: 'inline-flex' }}>
                    {uploading ? 'جارٍ الرفع…' : 'رفع صورة من الجهاز'}
                    <input
                      accept="image/*"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) void uploadImage(f)
                      }}
                      type="file"
                    />
                  </label>
                </div>
                {editProduct.imageUrl ? <img alt="معاينة" src={editProduct.imageUrl} style={{ maxWidth: 160, marginTop: 8, borderRadius: 12 }} /> : null}
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                <label className="checkbox-row"><input checked={editProduct.visible ?? true} onChange={(e) => setEditProduct({ ...editProduct, visible: e.target.checked })} type="checkbox" /> ظاهر في المتجر</label>
                <label className="checkbox-row"><input checked={editProduct.featured ?? false} onChange={(e) => setEditProduct({ ...editProduct, featured: e.target.checked })} type="checkbox" /> مميز</label>
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <button className="btn btn-primary" disabled={busy} onClick={() => void saveProduct()}>حفظ</button>
                <button className="btn" onClick={() => setEditProduct(null)}>إلغاء</button>
              </div>
            </div>
          ) : null}
          <div className="panel" style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>المنتج</th><th>التصنيف</th><th>السعر</th><th>الحالة</th><th>إجراءات</th></tr></thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id}>
                    <td><b>{p.nameAr}</b><br /><span className="muted">{p.slug}</span></td>
                    <td>{categories.find((c) => c.key === p.category)?.name ?? p.category}</td>
                    <td>{p.priceUsd != null ? `$${p.priceUsd}` : 'حسب الفئة'}</td>
                    <td>{p.visible ? 'ظاهر' : 'مخفي'}{p.featured ? ' ★' : ''}</td>
                    <td>
                      <div className="row-actions">
                        <button className="btn btn-sm" onClick={() => setEditProduct({ ...p })}>تعديل</button>
                        <button className="btn btn-sm" onClick={() => void toggleVisibility(p)}>{p.visible ? 'إخفاء' : 'إظهار'}</button>
                        <button className="btn btn-sm" onClick={() => void toggleFeatured(p)}>{p.featured ? 'إلغاء التمييز' : 'تمييز'}</button>
                        <button className="btn btn-sm btn-danger" onClick={() => void deleteProduct(p)}>حذف</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'categories' && (
        <div className="panel">
          <h3>التصنيفات</h3>
          <div className="form-grid two">
            <div className="field"><label>اسم تصنيف جديد</label><input onChange={(e) => setNewCatName(e.target.value)} value={newCatName} /></div>
            <div className="field"><label>وصف قصير</label><input onChange={(e) => setNewCatBlurb(e.target.value)} value={newCatBlurb} /></div>
          </div>
          <button className="btn btn-primary" disabled={!newCatName.trim()} onClick={() => void createCategory()} style={{ marginTop: 10 }}>+ إضافة تصنيف</button>
          <div style={{ marginTop: 16 }}>
            {categories.map((c) => {
              const count = products.filter((p) => p.category === c.key).length
              return (
                <div key={c.key} style={{ borderBottom: '1px solid #1e293b', padding: '10px 0' }}>
                  {editCat?.key === c.key ? (
                    <div className="form-grid two">
                      <div className="field"><label>الاسم</label><input onChange={(e) => setEditCat({ ...editCat, name: e.target.value })} value={editCat.name} /></div>
                      <div className="field"><label>الوصف</label><input onChange={(e) => setEditCat({ ...editCat, blurb: e.target.value })} value={editCat.blurb} /></div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="btn btn-sm btn-primary" onClick={() => void renameCategory()}>حفظ</button>
                        <button className="btn btn-sm" onClick={() => setEditCat(null)}>إلغاء</button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span><b>{c.name}</b> <span className="muted">— {c.blurb} ({count} منتج)</span></span>
                      <span className="row-actions">
                        <button className="btn btn-sm" onClick={() => setEditCat({ key: c.key, name: c.name, blurb: c.blurb })}>تعديل</button>
                        <button className="btn btn-sm btn-danger" onClick={() => void deleteCategory(c.key, c.name, count > 0)}>حذف</button>
                      </span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {tab === 'announcements' && (
        <div className="panel">
          <h3>الإعلانات (شريط أعلى المتجر)</h3>
          <div className="field"><label>إعلان جديد</label><textarea onChange={(e) => setNewAnnText(e.target.value)} rows={2} value={newAnnText} /></div>
          <button className="btn btn-primary" disabled={!newAnnText.trim()} onClick={() => void saveAnnouncement(newAnnText)} style={{ marginTop: 10 }}>+ إضافة إعلان</button>
          <div style={{ marginTop: 16 }}>
            {announcements.map((a) => (
              <div key={a.id} style={{ borderBottom: '1px solid #1e293b', padding: '10px 0', display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ flex: 1 }}>{a.text} <span className="muted">({a.active ? 'نشط' : 'متوقف'})</span></span>
                <span className="row-actions">
                  <button className="btn btn-sm" onClick={() => void toggleAnnouncement(a.id, a.active)}>{a.active ? 'إيقاف' : 'تفعيل'}</button>
                  <button className="btn btn-sm btn-danger" onClick={() => void deleteAnnouncement(a.id)}>حذف</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'settings' && settings && (
        <div className="panel">
          <h3>إعدادات المتجر</h3>
          <div className="form-grid two">
            <div className="field"><label>سعر الصرف (جنيه للدولار)</label><input inputMode="decimal" onChange={(e) => setSettings({ ...settings, exchangeRate: e.target.value ? Number(e.target.value) : null })} type="number" value={settings.exchangeRate ?? ''} /></div>
            <div className="field"><label>رقم الواتساب (بالصيغة الدولية بدون +)</label><input dir="ltr" onChange={(e) => setSettings({ ...settings, whatsapp: e.target.value })} value={settings.whatsapp} /></div>
            <div className="field"><label>معرف ماسنجر (Page ID)</label><input dir="ltr" onChange={(e) => setSettings({ ...settings, messengerId: e.target.value })} value={settings.messengerId} /></div>
            <div className="field"><label>رابط صفحة فيسبوك</label><input dir="ltr" onChange={(e) => setSettings({ ...settings, facebookUrl: e.target.value })} value={settings.facebookUrl} /></div>
          </div>
          <button className="btn btn-primary" disabled={busy} onClick={() => void saveSettings()} style={{ marginTop: 12 }}>حفظ الإعدادات</button>
          <p className="muted" style={{ marginTop: 10 }}>سعر الصرف الحالي: {settings.exchangeRate?.toLocaleString('en-US') ?? 'غير مضبوط'} جنيه للدولار — يُستخدم في الحاسبة وأسعار المنتجات بالجنيه.</p>
        </div>
      )}

      {tab === 'log' && (
        <div className="panel">
          <h3>سجل النشاط</h3>
          {log.length === 0 ? <p className="muted">لا توجد إجراءات مسجلة بعد.</p> : null}
          {log.map((e) => (
            <div key={e.id} style={{ borderBottom: '1px solid #1e293b', padding: '8px 0', fontSize: 13 }}>
              <b>{e.action}</b> — {e.detail ?? ''}
              <div className="muted">{new Date(e.createdAt).toLocaleString('ar')}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'code' && (
        <div className="panel">
          <h3>تغيير رمز الأدمن</h3>
          <div className="form-grid two">
            <div className="field"><label>الرمز الحالي</label><input onChange={(e) => setCode(e.target.value)} type="password" value={code} /></div>
            <div className="field"><label>الرمز الجديد (4 أحرف على الأقل)</label><input onChange={(e) => setNewCode(e.target.value)} type="password" value={newCode} /></div>
          </div>
          <button className="btn btn-primary" disabled={busy || newCode.length < 4 || !code} onClick={() => void changeCode()} style={{ marginTop: 12 }}>تغيير الرمز</button>
        </div>
      )}
    </div>
  )
}
