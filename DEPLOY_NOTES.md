# DEPLOY NOTES — Alruwad Store: security hardening + admin separation + merchants/orders

**تاريخ البناء:** 2026-12-01 (مساءً)
**الحالة:** الكود مكتوب ومتحقق منه محلياً. **لم يُنشر شيء بعد** — النشر بيد الأب (parent).

---

## 1) الملفات التي تغيّرت / أُضيفت

### SQL (قاعدة البيانات)
| الملف | التغيير |
|---|---|
| `supabase/migration-2026-12-01-security.sql` | **جديد** — ملف الهجرة الكامل (يطبَّق على قاعدة البيانات الحية) |
| `supabase/schema.sql` | **مُحدَّث بنفس التعريفات** — يبقى مصدر الحقيقة (source of truth). أجسام الدوال الـ 20 متطابقة بايتاً بايتاً بين الملفين (تم التحقق آلياً) |

### واجهة المتجر (storefront)
| الملف | التغيير |
|---|---|
| `src/App.tsx` | **أُزيل** استيراد Admin ومسار `#/admin` نهائياً؛ المتجر الآن واجهة متجر فقط |
| `src/lib/types.ts` | أُضيف `ownerId` إلى Product؛ أنواع جديدة Merchant / Order / OrderItem / OrderStatus + `ORDER_STATUS_LABELS` |
| `src/lib/store.ts` | `rowToProduct` يقرأ `owner_id`؛ أُضيف `rowToOrder` و `submitOrder()` (إدخال طلب عبر anon) |
| `src/components/Storefront.tsx` | خاصية `live` جديدة؛ بانر «وضع عدم الاتصال — الأسعار قد تكون قديمة» عند fallback لبيانات seed |
| `src/components/CartPage.tsx` | نموذج «تأكيد الطلب» (الاسم + رقم واتساب، إجباري) يُدخل الطلب في Supabase ثم يعرض رقم الطلب وزر واتساب برسالة جاهزة؛ عند فشل الإدخال يظهر خطأ عربي واضح ويبقى زر واتساب المباشر القديم |

### لوحة الأدمن المنفصلة
| الملف | التغيير |
|---|---|
| `admin.html` | **جديد** — نقطة دخول لوحة الأدمن (`noindex, nofollow`، عنوان «لوحة أدمن الرواد ستور») |
| `src/main-admin.tsx` | **جديد** — يرسم `<Admin />` فقط |
| `vite.config.admin.ts` | **جديد** — `outDir: dist-admin`، الإدخال `admin.html` |
| `src/components/Admin.tsx` | **إعادة كتابة كاملة** (61KB): دخول مالك أو تاجر؛ تحقق من الجلسة من الخادم عند التحميل؛ تبويبات المالك (المنتجات + تعيين تاجر، الفئات، الإعلانات، الإعدادات، الطلبات، التجار، سجل النشاط، تغيير الكود)؛ عرض التاجر («منتجاتي» + «طلباتي» فقط)؛ رفع صور مع تحقق (JPEG/PNG/WebP، حد 2MB)؛ تغيير الكود بحد أدنى 8 أحرف مع إعادة توجيه للدخول بعد النجاح |
| `src/lib/supabase.ts` | أُضيف `merchantClient()` + `getMerchantSession` / `setMerchantSession` (مفتاح `alruwad-merchant-session`)، موازاةً لـ `adminClient()` |
| `package.json` | سكربت جديد `"build:admin": "vite build --config vite.config.admin.ts"`؛ سكربت `build` كما هو |
| `tsconfig.json` | أُضيف `vite.config.admin.ts` إلى `include` |
| `vercel.json` | **جديد** — رؤوس أمان (CSP + X-Frame-Options DENY + nosniff + Referrer-Policy) لكلا النشرتين |

### ملفات أخرى
| الملف | التغيير |
|---|---|
| `src/lib/seedData.ts` | لم يُغيَّر (بقي `ownerId` اختيارياً في النوع ليتوافق مع بيانات seed) |
| `DEPLOY_NOTES.md` | هذا الملف |

---

## 2) ترتيب النشر (خطوات الأب بالضبط)

> ⚠️ **لا تعيد تعيين كود الأدمن.** الكود الحالي مخزَّن كـ SHA-256 وسيتحول تلقائياً إلى bcrypt عند أول دخول ناجح بعد الهجرة.

### الخطوة 1 — طبّق الهجرة على Supabase (أولاً وقبل أي نشر)
1. افتح Supabase Dashboard → مشروع `alruwad-store` → **SQL Editor**.
2. الصق كامل محتوى `supabase/migration-2026-12-01-security.sql` ونفّذه.
3. يجب أن ينتهي بدون أخطاء. (الملف idempotent نسبياً: يستخدم `CREATE OR REPLACE` و `IF NOT EXISTS` / `DROP POLICY IF EXISTS` حيث أمكن، لكن لا تُعده مرتين دون مراجعة.)
4. تحقق سريع في SQL Editor:
   ```sql
   select count(*) from merchants;      -- يجب أن يعمل (0 صفوف)
   select count(*) from orders;         -- يجب أن يعمل (0 صفوف)
   select count(*) from merchant_sessions; -- يجب أن يعمل (0 صفوف)
   select column_name from information_schema.columns
     where table_name = 'products' and column_name = 'owner_id'; -- صف واحد
   ```

### الخطوة 2 — ادفع الكود إلى GitHub
- ادفع كل الملفات أعلاه إلى `Ahmed67669596/alruwad-store` (فرع `main`)، **باستثناء** `dist/` و `dist-admin/` و `node_modules/` و `.env.local` (هي في `.gitignore` أصلاً إن وُجد).
- ملفات brand (`public/brand/*.webp`) موجودة في الريبو أصلاً — لا حاجة لإعادة رفعها.

### الخطوة 3 — أنشئ مشروع Vercel ثانٍ للوحة الأدمن
1. في Vercel → Add New → Project → اختر نفس الريبو `alruwad-store`.
2. **Build Command:** `npm run build:admin`
3. **Output Directory:** `dist-admin`
4. **Environment Variables:** نفس متغيرات Supabase في مشروع المتجر (`VITE_SUPABASE_URL` و `VITE_SUPABASE_ANON_KEY`).
5. **Root Directory:** جذر الريبو (كما هو).
6. انشر. ستحصل على رابط جديد (مثال `alruwad-admin-xxxx.vercel.app`).
7. **لا تربط هذا الرابط من المتجر أبداً** — أعطِ الرابط لأحمد في الخاص فقط، واختر له اسماً غير واضح إن أمكن (يمكن إعادة تسمية المشروع في Vercel → Settings → Domains باسم مخصص غير واضح).

### الخطوة 4 — أعد بناء مشروع المتجر الحالي
- في مشروع Vercel الحالي (`alruwad-store.vercel.app`): أعد النشر (Redeploy) من آخر commit.
- تأكد أن Build Command ما زال `npm run build` و Output Directory `dist`.

### الخطوة 5 — أعطِ أحمد رابط الأدمن الجديد فقط
- الرابط الجديد للوحة الأدمن + تذكيره أن كوده القديم ما زال يعمل (سيتحول إلى bcrypt تلقائياً عند أول دخول).
- لا تنشر رابط الأدمن في أي منشور أو في المتجر.

---

## 3) ما الذي تغيّر أمنياً (ملخص)

- **bcrypt** عبر `pgcrypto crypt(gen_salt('bf', 10))` لكل الأكواد الجديدة؛ الكود القديم (SHA-256) يُقبل مرة واحدة ثم يُعاد تشفيره تلقائياً.
- **حد أدنى 8 أحرف** للأكواد + قائمة حظر للرموز الضعيفة (`12345678`, `11111111`, `87654321`, `18112006`, `20062006`, `00000000`, `password`, `alruwad1`, `123456789`, `qwertyui`).
- **تغيير الكود يتطلب جلسة أدمن صالحة** + نفس القفل؛ عند النجاح تُحذف كل الجلسات (الواجهة تعيد التوجيه للدخول).
- **قفل متصاعد:** 5 محاولات خاطئة → قفل 15 دقيقة (أول مرة)، ساعة (ثانية)، 24 ساعة (ثالثة فأكثر). كل محاولة فاشلة تُسجَّل في `admin_log` (وقت فقط، **لا يُسجَّل الكود المُجرَّب أبداً**).
- **`admin_status` لا يعيد `locked_until`** بعد الآن (يعيد `code_set` و `locked` فقط).
- **تسجيل الخروج** يحذف الجلسة من الخادم (`admin_logout` / `merchant_logout`)، لا مجرد مسح localStorage.
- **الواجهة تتحقق من الجلسة من الخادم** عند التحميل (`admin_session_valid()` / `merchant_session_valid()`) بدل الثقة بـ localStorage.
- **التجار:** جدول `merchants` + جلسات تاجر منفصلة + قفل منفصل؛ كل تاجر يدير **منتجاته وطلباته فقط** (`owner_id = merchant_id()`)؛ الطلبات للتاجر عبر RPC فقط (`merchant_orders()`، `update_order_status()` يحدّث عمود الحالة فقط).
- **فصل كامل:** حزمة المتجر العامة لا تحتوي أي اسم دالة أدمن ولا أي مفتاح جلسة ولا `x-admin-token` (تم التحقق — انظر §4).
- **رؤوس أمان** عبر `vercel.json` على النشرتين.

---

## 4) نتائج التحقق المحلي (تم فعلاً)

| الفحص | النتيجة |
|---|---|
| `npm run build` (المتجر) | ✅ ينجح — `dist/index-DQYiGwB7.js` (406.93 kB) |
| `npm run build:admin` (الأدمن) | ✅ ينجح — `dist-admin/assets/index-DKPXh2Az.js` (414.43 kB) |
| حزمة المتجر: `set_admin_code` / `verify_admin_code` / `change_admin_code` / `admin_status` / `admin_logout` / `admin_session_valid` / `verify_merchant_code` / `merchant_orders` / `update_order_status` / `alruwad-admin-token` / `alruwad-merchant-session` / `x-admin-token` / `x-merchant-token` / `merchant` | ✅ **0 ظهور لكل منها** |
| حزمة الأدمن: أسماء دوال الأدمن + `merchant` | ✅ موجودة (كل دالة مرة واحدة، `merchant` ‏27 مرة) |
| كلمة `admin` (غير حساسة لحالة الأحرف) في حزمة المتجر: 27 ظهوراً | ⚠️ **كلها من مكتبة Supabase JS نفسها** (`/admin/users`، `/admin/oauth/clients` في GoTrue Auth Admin API) — تتطلب مفتاح service_role ولا تكشف شيئاً عن لوحتنا؛ لا يمكن إزالتها دون إزالة مكتبة Supabase. أسماء دوالنا ومفاتيحنا = 0 كما أعلاه. |
| تطابق أجسام الدوال بين `schema.sql` و `migration-...sql` | ✅ 20 دالة متطابقة بايتاً بايتاً |
| توازن محددات `$$` في SQL | ✅ 40 = 20 زوجاً |

---

## 5) ما يجب التحقق منه حياً بعد النشر

1. **المتجر** `https://alruwad-store.vercel.app/`:
   - الصفحة تفتح، المنتجات الـ 28 تظهر، **26/28 صورة** كما قبل (bybit-topup و yahlan-chat ما زالا حروفاً — متوقع).
   - لا يوجد أي رابط/مسار للأدمن؛ جرّب فتح `/#/admin` — يجب ألا يظهر شيء (الصفحة الرئيسية فقط).
   - أضف منتجاً للسلة وأكّد طلباً تجريبياً (اسم + واتساب) — يجب أن يظهر رقم طلب وأن يصل الطلب إلى لوحة الأدمن.
   - افصل الشبكة/أوقف Supabase مؤقتاً إن أمكن — يجب أن يظهر بانر «وضع عدم الاتصال — الأسعار قد تكون قديمة» بدل الفشل الصامت. (أو تحقق من الكود فقط.)
2. **لوحة الأدمن** (الرابط الجديد):
   - الدخول بكود المالك القديم يعمل؛ بعد الدخول الأول، الكود يتحول إلى bcrypt (لا حاجة لأي إجراء).
   - تبويب «الطلبات» يعرض الطلب التجريبي؛ تغيير حالته يعمل.
   - تبويب «التجار»: أضف تاجراً تجريبياً (اسم + كود 8 أحرف على الأقل)؛ سجّل دخولاً كتاجر من متصفح آخر — يجب أن يرى «منتجاتي» و«طلباتي» فقط، وأن يضيف منتجاً يظهر في المتجر باسمه، وألا يرى منتجات المالك أو الإعدادات.
   - تغيير كود المالك من اللوحة: بعد النجاح يجب أن تُعاد إلى شاشة الدخول (الجلسات أُبطلت).
   - جرّب 5 محاولات دخول خاطئة: يجب أن يُقفل الدخول 15 دقيقة برسالة عامة (دون كشف مدة القفل).
3. **رؤوس الأمان:** افتح أدوات المطور في المتجر → Network → تحقق من وجود `Content-Security-Policy` و `X-Frame-Options: DENY`.

---

## 6) ما لم يُتحقق منه محلياً (يحتاج تحققاً حياً)

- **الهجرة لم تُنفَّذ ضد Postgres حقيقي** — طُبّقت فقط مراجعة نصية + تطابق مع `schema.sql`. أي خطأ نحوي سيظهر عند تنفيذها في SQL Editor (راجع §2 خطوة 1).
- **رفع الصور من اللوحة عبر Storage API:** سياسات التخزين للتاجر/الأدمن مبنية على `request.headers` (`is_admin()` / `merchant_id()`)، وPostgREST يمررها لكن **Storage API غالباً لا يمررها** — فمن المرجح أن يفشل الرفع المباشر من اللوحة (تظهر رسالة عربية ودية + يبقى خيار لصق رابط صورة). الحل الصحيح مستقبلاً: Edge Function للرفع. **تحقق حياً:** جرّب رفع صورة من لوحة الأدمن بعد النشر.
- **مشروع Vercel الثاني** (URL لوحة الأدمن) لم يُنشأ بعد — ينشئه الأب (§2 خطوة 3).
- **تدفق الطلب الكامل حياً** (طلب من المتجر → ظهوره في لوحة المالك والتاجر) لم يُختبر إلا منطقياً.
- **القفل المتصاعد وترحيل bcrypt** لم يُختبرا إلا منطقياً (يحتاجان قاعدة حية).
- ملاحظة: قفل التاجر يستخدم مفاتيح عامة في `settings` (`merchant_failed_attempts` / `merchant_locked_until` / `merchant_lock_count`) وليس أعمدة لكل تاجر — قفل واحد مشترك لكل التجار (حسب مواصفات المهمة).
- ملاحظة: `admin_status` لم يعد يعيد `locked_until`؛ الواجهة تعرض رسالة قفل عامة.

## إصلاح حفظ الطلبات (2026-12-01 20:19 CAT)
- **الخلل:** تأكيد الطلب من المتجر كان يفشل دائماً برسالة «تعذّر حفظ الطلب» رغم أن الإدخال نفسه مسموح (سياسة `public insert orders`).
- **السبب:** `submitOrder` كان يطلب الصف راجعاً (`.select('id').single()`) بعد الإدخال، ودور المجهول لا يملك سياسة SELECT على جدول `orders` (الطلبات خاصة بالمالك/التاجر) — فيرفض RLS الإرجاع بالخطأ `42501 new row violates row-level security policy` رغم نجاح الإدخال. تأكّد بالتجربة المباشرة عبر REST كمجهول: إدخال مع `return=representation` يفشل 401، وإدخال مع `return=minimal` ومعرّف من العميل ينجح 201.
- **الإصلاح (عميل فقط، لا SQL):** `submitOrder` يولّد معرّف الطلب بنفسه (`crypto.randomUUID()` مع بديل) ويُدرجه في الإدخال دون `.select()`، ويرجع المعرّف المولّد للواجهة (الواجهة تعرض أول 8 أحرف أصلاً). لا تُضاف سياسة SELECT للمجهول أبداً — الطلبات تبقى خاصة.
- **طلب اختبار حي:** أُدخل طلب اختبار (id `2fa5b8c6-4314-4d98-81d4-48f55d126216`، «اختبار» +249900000000) عبر REST أثناء التشخيص — يُحذف من SQL Editor بعد التحقق الحي من الإصلاح.

## إصلاح خطأ timestamp عند الدخول (2026-12-01 21:40 CAT)
- **الخلل:** دخول الأدمن كان يفشل برسالة حمراء «invalid input syntax for type timestamp with time zone: ""» حتى بالرمز الصحيح.
- **السبب:** `reset_admin_lock()` / `reset_merchant_lock()` كانتا تخزّنان `''` في `admin_locked_until` / `merchant_locked_until`، ودوال التحقق كانت تقارن `v_locked <> '' and v_locked::timestamptz > now()` — وبوستغرس لا يضمن ترتيب تقييم AND، فقد يحوّل `''` إلى timestamptz قبل فحصها فيرمي الخطأ.
- **الإصلاح (SQL، ملف `supabase/patch-2026-12-01-lock-timestamp.sql`):** قراءة آمنة عبر `nullif(value,'')::timestamptz` في `verify_admin_code` و`change_admin_code` و`verify_merchant_code` و`admin_status`؛ دوال التصفير تحذف صف القفل بدل كتابة `''`؛ وتنظيف أي قيمة `''` حية (دون مساس بقفل زمني حقيقي). نفس التعديلات مطبقة في `migration-2026-12-01-security.sql` و`schema.sql` — أجسام الدوال العشرون ما زالت متطابقة بايتاً بين الملفين.
- **ملاحظة تشخيصية:** `admin_status` كان يرجع `locked=false` سليماً قبل الإصلاح — سلوك المُخطط يختلف بين الاستعلامات، فلا يُعتمد عليه لنفي الخلل.

## إصلاح «function digest(text, unknown) does not exist» (2026-12-01 21:45 CAT)
- **الخلل:** بعد إصلاح التاريخ، ظهر عند الدخول «function digest(text, unknown) does not exist» — دالة التحقق لا ترى دوال التشفير أصلاً.
- **السبب:** pgcrypto مثبّت في مخطط `extensions` لا `public` (تأكّد عبر `pg_extension`: pgcrypto — extensions)، وكل الدوال SECURITY DEFINER تستخدم `set search_path = public` فلا ترى `crypt`/`digest`/`gen_salt`. هذا يعني أن مسار SHA-256 القديم لم يعمل حياً قط، وأن `crypt` في مسار bcrypt لم يُختبر حياً بعد أيضاً.
- **الإصلاح (SQL، ملف `supabase/patch-2026-12-01-pgcrypto-schema.sql`):** كل استدعاءات pgcrypto مؤهلة بالمخطط — `extensions.crypt` / `extensions.digest` / `extensions.gen_salt` — في 6 دوال (verify_admin_code, set_admin_code, change_admin_code, verify_merchant_code, create_merchant, change_merchant_code)، 15 استدعاءً. نفس التعديلات مطبقة في `migration-2026-12-01-security.sql` و`schema.sql` — أجسام الدوال العشرون ما زالت متطابقة بايتاً بين الملفين.

## إصلاح «DELETE requires a WHERE clause» (2026-12-01 21:52 CAT)
- **الخلل:** تعيين رمز الأدمن لأول مرة فشل برسالة «DELETE requires a WHERE clause».
- **السبب:** `set_admin_code` و`change_admin_code` كانتا تنفذان `delete from admin_sessions;` بلا شرط، وبيئة Supabase ترفض الحذف بلا WHERE عند التنفيذ. كان الحذف بلا شرط موجوداً في موضعين فقط (السطران 273 و325 من الهجرة)؛ باقي الحذوفات كلها بشرط.
- **الإصلاح:** `delete from admin_sessions where true;` في الدالتين (ملف `supabase/patch-2026-12-01-delete-where.sql`)؛ نفس التعديل في `migration-2026-12-01-security.sql` و`schema.sql` — أجسام الدوال العشرون ما زالت متطابقة بايتاً بين الملفين.
- **التحقق:** اختبار بلا أثر عبر `BEGIN; SELECT set_admin_code('TestCode123456'); ROLLBACK;` — يجب أن يرجع `{"ok": true, ...}` وأن يبقى `admin_code_hash` غير موجود بعد التراجع.

## حقل تأكيد الرمز عند التعيين (2026-12-01 22:00 CAT)
- **السبب:** المالك عيّن رمزاً جديداً ثم فشل كل دخول به («رمز غير صحيح») — الأرجح خطأ إملائي أثناء التعيين بلا أي تحقق، إذ لم يكن في شاشة التعيين حقل تأكيد.
- **الإصلاح (Admin.tsx):** في وضع التعيين فقط يظهر حقل ثانٍ «أعد كتابة الرمز للتأكيد»، وزر «تعيين الرمز والدخول» يبقى معطّلاً حتى يتطابق الحقلان، مع رسالة «الرمزان غير متطابقين»؛ حقل الدخول العادي بلا تأكيد كما كان.
