// يولّد ملفي البذرة من تصدير المتجر الحقيقي:
// - src/lib/seedData.ts  (بيانات احتياطية للمعاينة عندما لا تكون Supabase مضبوطة)
// - supabase/seed.sql    (استيراد البيانات إلى Supabase)
// الاستخدام: node scripts/generate-seed.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const data = JSON.parse(
  readFileSync(join(root, '..', 'alruwad-store-migration', 'data', 'storefront.json'), 'utf-8'),
)

const esc = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`)
const escNum = (v) => (v === null || v === undefined ? 'NULL' : String(v))
const escBool = (v) => (v ? 'true' : 'false')

// ---------- seedData.ts ----------
const seedTs = `// بيانات حقيقية مصدّرة من المتجر الحالي (lrwd-stwr-2) بتاريخ ${data.exported_at}.
// تُستخدم كبيانات احتياطية للمعاينة فقط عندما لا تكون متغيرات Supabase مضبوطة.
// لا تعدّل الأسعار هنا — المصدر الوحيد للبيانات بعد النشر هو Supabase.
import type { Announcement, Category, Product, Settings } from './types'

export const seedProducts: Product[] = ${JSON.stringify(
  data.products.map((p) => ({ ...p, id: String(p.id), featured: false })),
  null,
  2,
)}

export const seedCategories: Category[] = ${JSON.stringify(
  data.categories.map((c, i) => ({ ...c, sortOrder: i * 10 })),
  null,
  2,
)}

export const seedAnnouncements: Announcement[] = ${JSON.stringify(data.announcements.map((a) => ({ ...a, id: String(a.id) })), null, 2)}

export const seedSettings: Settings = ${JSON.stringify(data.settings, null, 2)}
`
writeFileSync(join(root, 'src', 'lib', 'seedData.ts'), seedTs)

// ---------- seed.sql ----------
const lines = []
lines.push('-- بيانات المتجر الحقيقية — مصدّرة من lrwd-stwr-2 بتاريخ ' + data.exported_at)
lines.push('-- شغّل supabase/schema.sql أولاً، ثم هذا الملف.')
lines.push('-- لا تعدّل الأسعار هنا يدوياً — عدّلها من لوحة الأدمن بعد النشر.')
lines.push('')
lines.push('BEGIN;')
lines.push('')
for (const [i, c] of data.categories.entries()) {
  lines.push(
    `INSERT INTO categories (key, name, blurb, sort_order) VALUES (${esc(c.key)}, ${esc(c.name)}, ${esc(c.blurb)}, ${i * 10}) ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, blurb = EXCLUDED.blurb, sort_order = EXCLUDED.sort_order;`,
  )
}
lines.push('')
for (const p of data.products) {
  lines.push(
    `INSERT INTO products (slug, name_ar, name_en, category, cat_label, description, price_kind, price_usd, price_note, price_tag, image_url, mark_class, mark_letter, visible, featured, sort_order, wa_message) VALUES (${esc(p.slug)}, ${esc(p.nameAr)}, ${esc(p.nameEn)}, ${esc(p.category)}, ${esc(p.catLabel)}, ${esc(p.description)}, ${esc(p.priceKind)}, ${escNum(p.priceUsd)}, ${esc(p.priceNote)}, ${esc(p.priceTag)}, ${esc(p.imageUrl)}, ${esc(p.markClass)}, ${esc(p.markLetter)}, ${escBool(p.visible)}, false, ${p.sortOrder}, ${esc(p.waMessage)}) ON CONFLICT (slug) DO UPDATE SET name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en, category = EXCLUDED.category, cat_label = EXCLUDED.cat_label, description = EXCLUDED.description, price_kind = EXCLUDED.price_kind, price_usd = EXCLUDED.price_usd, price_note = EXCLUDED.price_note, price_tag = EXCLUDED.price_tag, image_url = EXCLUDED.image_url, mark_class = EXCLUDED.mark_class, mark_letter = EXCLUDED.mark_letter, visible = EXCLUDED.visible, sort_order = EXCLUDED.sort_order, wa_message = EXCLUDED.wa_message;`,
  )
}
lines.push('')
for (const a of data.announcements) {
  lines.push(
    `INSERT INTO announcements (text, active, sort_order) VALUES (${esc(a.text)}, ${escBool(a.active)}, ${a.sortOrder}) ON CONFLICT DO NOTHING;`,
  )
}
lines.push('')
const s = data.settings
lines.push(`INSERT INTO settings (key, value) VALUES ('exchange_rate', ${esc(String(s.exchangeRate))}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`)
lines.push(`INSERT INTO settings (key, value) VALUES ('whatsapp', ${esc(s.whatsapp)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`)
lines.push(`INSERT INTO settings (key, value) VALUES ('messenger_id', ${esc(s.messengerId)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`)
lines.push(`INSERT INTO settings (key, value) VALUES ('facebook_url', ${esc(s.facebookUrl)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`)
lines.push('')
lines.push('COMMIT;')
writeFileSync(join(root, 'supabase', 'seed.sql'), lines.join('\n') + '\n')

console.log(`seedData.ts + seed.sql generated: ${data.products.length} products, ${data.categories.length} categories, ${data.announcements.length} announcements`)
