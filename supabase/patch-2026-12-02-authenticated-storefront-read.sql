-- تصحيح 2026-12-02: صلاحية القراءة للمستخدمين المسجّلين على جداول واجهة المتجر.
-- السبب: supabase-js يرسل رمز جلسة المستخدم المسجّل دخوله في ترويسة Authorization،
-- فتعمل كل قراءات واجهة المتجر بدور authenticated لا بدور anon.
-- وكانت جداول products/categories/announcements/settings ممنوحة لـ anon فقط،
-- فيفشل تحميل البيانات الحية بخطأ 42501 عند أي مستخدم مسجّل دخوله (بينما يعمل للزوار)،
-- ويظهر شريط «وضع عدم الاتصال» رغم سلامة الشبكة وقاعدة البيانات.
-- سياسات RLS «public read ...» بلا قيد TO فتشمل كل الأدوار — النقص كان في GRANT فقط.
grant select on public.products to authenticated;
grant select on public.categories to authenticated;
grant select on public.announcements to authenticated;
grant select on public.settings to authenticated;
