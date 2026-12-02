-- ترحيل 2026-12-02: قسم تيليجرام + منتجاه، وإنشاء الأقسام من التاجر.
-- يُطبَّق حياً أولاً في SQL Editor، ثم يُدفع الكود الذي يعتمد عليه.
-- ملاحظات:
--   * منتجا تيليجرام بلا سعر (price_usd = NULL) فيُظهران «السعر يتأكد في الخاص»
--     مثل باقي المنتجات بلا سعر؛ لم يُخترع أي سعر، والأسعار يضبطها المالك لاحقاً.
--   * سياسة «merchant insert categories» هي الحد الأدنى اللازم: التاجر يدخل عبر
--     عميل anon + ترويسة x-merchant-token، وmerchant_id() تتحقق من الجلسة خادمياً
--     (النمط نفسه المستخدم في سياسة «merchant insert own products»).
--     تسمح بالإدخال فقط — التعديل والحذف يبقيان للمالك عبر سياسة الأدمن.
--     المفتاح يولَّد من الواجهة بالنمط نفسه المستخدم في إنشاء المالك (cat-<زمن>)،
--     والترتيب بعد آخر قسم موجود.
--   * الفئة التي ينشئها التاجر تظهر فوراً في المتجر (قراءة عامة للفئات)
--     وفي تبويب أقسام الأدمن (يقرأ الفئات نفسها).
--   * لا DELETE ولا تعديل لأي جدول آخر في هذا الملف.

-- ---------- 1) فئة تيليجرام ----------
insert into public.categories (key, name, blurb, sort_order)
values ('telegram', 'تليجرام', 'تفعيل تيليجرام بريميوم وشحن النجوم', 60)
on conflict (key) do nothing;

-- ---------- 2) منتجا تيليجرام (بلا سعر) ----------
insert into public.products
  (slug, name_ar, name_en, category, cat_label, brand, description,
   price_kind, price_usd, price_note, price_tag, image_url,
   mark_class, mark_letter, visible, featured, sort_order, wa_message)
values
  ('telegram-premium', 'تفعيل تيليجرام بريميوم', 'Telegram Premium', 'telegram', 'تليجرام', 'تيليجرام',
   'تفعيل اشتراك تيليجرام بريميوم: مزايا إضافية وحدود موسّعة وملصقات ومزايا حصرية.',
   'exact', null, '', 'السعر حسب الخدمة',
   'https://api.giftipay.com/storage/gift-cards/categories/rz0zdiTtMeGc4hINSatwZR1hqe7GAKh3iFKTElCs.webp',
   'generic', null, true, true, 440,
   'مرحباً الرواد شوب، أريد تفعيل تيليجرام بريميوم. ما هو السعر بالجنيه؟'),
  ('telegram-stars', 'شحن نجوم تيليجرام', 'Telegram Stars', 'telegram', 'تليجرام', 'تيليجرام',
   'شحن نجوم تيليجرام لشراء الهدايا والمحتوى والخدمات داخل تيليجرام.',
   'exact', null, '', 'السعر حسب الخدمة',
   'https://store.bigbears.top/assets/cache/general/image/202605111655214319722.png',
   'generic', null, true, true, 450,
   'مرحباً الرواد شوب، أريد شحن نجوم تيليجرام. التفاصيل: ')
on conflict (slug) do nothing;

-- ---------- 3) التاجر ينشئ أقساماً (إدخال فقط) ----------
drop policy if exists "merchant insert categories" on public.categories;
create policy "merchant insert categories" on public.categories
  for insert
  with check (merchant_id() is not null);
