-- ترحيل 2026-12-02: طرق دفع + إشعار تحويل كصورة.
-- يُطبَّق حياً أولاً في SQL Editor، ثم يُدفع الكود الذي يعتمد عليه.
-- ملاحظات:
--   * جدول payment_methods بلا أي صفوف seed — لا أرقام حسابات مخترعة؛
--     الطرق تُضاف من لوحة الأدمن (طرق المتجر، owner_id = NULL) أو لوحة
--     التاجر (طرقه فقط، owner_id = معرّفه).
--   * إشعار التحويل صورة في bucket عام 'order-receipts' بأسماء ملفات
--     UUID عشوائية؛ سياسة الرفع تفرض نمط الاسم حتى للضيوف (تتبع الطلب
--     يعمل بلا تسجيل دخول)، وربط الصورة بأي طلب يتطلب رقم الطلب + هاتف
--     الواتساب عبر دالة attach_order_receipt (لا UPDATE مباشر للزبائن).
--   * لا DELETE بلا WHERE في هذا الملف؛ لا تعديل لأي جدول آخر.

-- ---------- 1) جدول طرق الدفع ----------
create table if not exists payment_methods (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references merchants(id) on delete cascade,
  name text not null,
  account_number text not null,
  account_name text not null default '',
  instructions text not null default '',
  visible boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table payment_methods enable row level security;
drop policy if exists "public read visible payment methods" on payment_methods;
create policy "public read visible payment methods" on payment_methods
  for select using (visible = true);
drop policy if exists "admin all payment_methods" on payment_methods;
create policy "admin all payment_methods" on payment_methods
  for all using (is_admin());
drop policy if exists "merchant read own payment methods" on payment_methods;
create policy "merchant read own payment methods" on payment_methods
  for select using (owner_id = merchant_id());
drop policy if exists "merchant insert own payment methods" on payment_methods;
create policy "merchant insert own payment methods" on payment_methods
  for insert with check (owner_id = merchant_id());
drop policy if exists "merchant update own payment methods" on payment_methods;
create policy "merchant update own payment methods" on payment_methods
  for update using (owner_id = merchant_id())
  with check (owner_id = merchant_id());
drop policy if exists "merchant delete own payment methods" on payment_methods;
create policy "merchant delete own payment methods" on payment_methods
  for delete using (owner_id = merchant_id());

grant select, insert, update, delete on public.payment_methods to anon;

-- ---------- 2) أعمدة الدفع والإشعار في الطلبات ----------
alter table orders add column if not exists payment_method_id uuid references payment_methods(id) on delete set null;
alter table orders add column if not exists receipt_url text;

-- ---------- 3) bucket صور إشعارات التحويل ----------
insert into storage.buckets (id, name, public)
values ('order-receipts', 'order-receipts', true)
on conflict (id) do nothing;

drop policy if exists "public read order receipts" on storage.objects;
create policy "public read order receipts" on storage.objects
  for select using (bucket_id = 'order-receipts');
drop policy if exists "upload order receipts" on storage.objects;
create policy "upload order receipts" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'order-receipts'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
  );
drop policy if exists "admin delete order receipts" on storage.objects;
create policy "admin delete order receipts" on storage.objects
  for delete using (bucket_id = 'order-receipts' and is_admin());

-- ---------- 4) track_order يرجع طريقة الدفع والإشعار ----------
create or replace function track_order(p_number text, p_phone text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_num text := upper(trim(replace(coalesce(p_number, ''), '#', '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_row orders%rowtype;
begin
  if v_num = '' or v_phone = '' then
    return jsonb_build_object('ok', false, 'error', 'رقم الطلب أو رقم الواتساب غير صحيح');
  end if;
  select * into v_row from orders
  where upper(left(id::text, 8)) = v_num
    and regexp_replace(customer_phone, '[^0-9]', '', 'g') = v_phone
  limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'رقم الطلب أو رقم الواتساب غير صحيح');
  end if;
  return jsonb_build_object(
    'ok', true,
    'order', jsonb_build_object(
      'id', v_row.id,
      'number', upper(left(v_row.id::text, 8)),
      'customer_name', v_row.customer_name,
      'items', v_row.items,
      'total_usd', v_row.total_usd,
      'total_sdg', v_row.total_sdg,
      'status', v_row.status,
      'paid_via_wallet', v_row.paid_via_wallet,
      'payment_method_id', v_row.payment_method_id,
      'receipt_url', v_row.receipt_url,
      'created_at', v_row.created_at
    )
  );
end;
$$;

-- ---------- 5) إرفاق إشعار لطلب موجود (من تتبع الطلب) ----------
-- يتحقق من رقم الطلب + هاتف الواتساب خادمياً، ويرفض أي رابط ليس
-- صورة من bucket إشعارات المتجر — فلا يستطيع أحد ربط صورة عشوائية
-- أو إشعاراً بطلب غير طلبه.
create or replace function attach_order_receipt(p_number text, p_phone text, p_receipt_url text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_num text := upper(trim(replace(coalesce(p_number, ''), '#', '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_url text := trim(coalesce(p_receipt_url, ''));
  v_id uuid;
begin
  if v_num = '' or v_phone = '' then
    return jsonb_build_object('ok', false, 'error', 'رقم الطلب أو رقم الواتساب غير صحيح');
  end if;
  if v_url = '' or v_url not like '%/storage/v1/object/public/order-receipts/%' then
    return jsonb_build_object('ok', false, 'error', 'رابط الإشعار غير صالح');
  end if;
  select id into v_id from orders
  where upper(left(id::text, 8)) = v_num
    and regexp_replace(customer_phone, '[^0-9]', '', 'g') = v_phone
  limit 1;
  if v_id is null then
    return jsonb_build_object('ok', false, 'error', 'رقم الطلب أو رقم الواتساب غير صحيح');
  end if;
  update orders set receipt_url = v_url where id = v_id;
  return jsonb_build_object('ok', true, 'receipt_url', v_url);
end;
$$;
