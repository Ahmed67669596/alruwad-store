-- ============================================================
-- الرواد شوب — ترحيل المحفظة والمصادقة (2026-12-01)
-- ملفات تعريف المستخدمين + محافظ + طلبات شحن + الدفع من المحفظة
-- شغّل هذا الملف في SQL Editor بعد ترحيلات 2026-12-01 السابقة.
--
-- ملاحظة: إن فشل إنشاء الـ trigger في SQL Editor (لأن إنشاء
-- trigger على auth.users قد يتطلب صلاحيات إضافية)، فالمحافظ
-- والملفات تُنشأ كسولاً: دالة approve_topup تعمل upsert للرصيد،
-- وصفحة الحساب تعمل upsert للملف عند أول حفظ.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- الجداول ----------
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance_usd numeric(10,2) not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists wallet_topups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_usd numeric(10,2) not null check (amount_usd > 0),
  method text not null default 'bankak',
  reference text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

-- ربط الطلبات بالمستخدم المسجّل + علامة الدفع من المحفظة
alter table orders add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table orders add column if not exists paid_via_wallet boolean not null default false;

-- ---------- منح الصلاحيات (RLS وحدها لا تكفي) ----------
grant select, insert, update, delete on public.profiles to anon;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.wallets to anon;
grant select on public.wallets to authenticated;
grant select, insert, update, delete on public.wallet_topups to anon;
grant select, insert on public.wallet_topups to authenticated;

-- ---------- إنشاء الملف والمحفظة تلقائياً عند تسجيل مستخدم جديد ----------
create or replace function handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, phone)
    values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''), coalesce(new.raw_user_meta_data ->> 'phone', ''))
    on conflict (id) do nothing;
  insert into public.wallets (user_id)
    values (new.id)
    on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- طلب شحن محفظة (المستخدم المسجّل فقط) ----------
create or replace function request_topup(p_amount numeric, p_method text, p_reference text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid;
  v_id uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'يجب تسجيل الدخول');
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    return jsonb_build_object('ok', false, 'error', 'المبلغ غير صالح — يجب أن يكون أكبر من صفر وأقل من أو يساوي 100000 دولار');
  end if;
  -- تأكد من وجود ملف المستخدم (قد يكون الـ trigger لم يُنشأ)
  insert into profiles (id) values (v_uid) on conflict (id) do nothing;
  insert into wallet_topups (user_id, amount_usd, method, reference, status)
    values (v_uid, p_amount, coalesce(nullif(trim(coalesce(p_method, '')), ''), 'bankak'), coalesce(p_reference, ''), 'pending')
    returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id::text);
end;
$$;

-- ---------- قبول طلب شحن (المالك فقط) — يضيف المبلغ إلى الرصيد ----------
create or replace function approve_topup(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row wallet_topups;
begin
  if not is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;
  select * into v_row from wallet_topups where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'الطلب غير موجود');
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'error', 'الطلب ليس قيد المراجعة');
  end if;
  -- تأكد من وجود ملف المستخدم قبل إضافة الرصيد
  insert into profiles (id) values (v_row.user_id) on conflict (id) do nothing;
  insert into wallets (user_id, balance_usd)
    values (v_row.user_id, v_row.amount_usd)
    on conflict (user_id) do update
      set balance_usd = wallets.balance_usd + excluded.balance_usd, updated_at = now();
  update wallet_topups set status = 'approved', reviewed_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- رفض طلب شحن (المالك فقط) ----------
create or replace function reject_topup(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row wallet_topups;
begin
  if not is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;
  select * into v_row from wallet_topups where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'الطلب غير موجود');
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'error', 'الطلب ليس قيد المراجعة');
  end if;
  update wallet_topups set status = 'rejected', reviewed_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- الدفع من المحفظة (صاحب الطلب فقط) ----------
create or replace function pay_with_wallet(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid;
  v_order orders;
  v_balance numeric(10,2);
  v_new numeric(10,2);
begin
  v_uid := auth.uid();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'يجب تسجيل الدخول');
  end if;
  select * into v_order from orders
    where id = p_order_id and user_id = v_uid and paid_via_wallet = false
    for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'الطلب غير موجود أو مدفوع مسبقاً');
  end if;
  if v_order.total_usd is null or v_order.total_usd <= 0 then
    return jsonb_build_object('ok', false, 'error', 'لا يمكن الدفع من المحفظة لهذا الطلب');
  end if;
  -- اقفل صف المحفظة؛ إن لم يوجد صف فالرصيد 0
  select balance_usd into v_balance from wallets where user_id = v_uid for update;
  if not found then
    v_balance := 0;
  end if;
  if v_balance < v_order.total_usd then
    return jsonb_build_object('ok', false, 'error', 'رصيد المحفظة لا يكفي');
  end if;
  v_new := v_balance - v_order.total_usd;
  update wallets set balance_usd = v_new, updated_at = now() where user_id = v_uid;
  update orders set paid_via_wallet = true where id = p_order_id;
  return jsonb_build_object('ok', true, 'balance', v_new);
end;
$$;

-- ---------- RLS ----------
alter table profiles enable row level security;
alter table wallets enable row level security;
alter table wallet_topups enable row level security;

-- الملف: المستخدم نفسه فقط (قراءة/إدخال/تحديث)، والأدمن قراءة.
create policy "own profile read" on profiles for select using (id = auth.uid());
create policy "own profile insert" on profiles for insert with check (id = auth.uid());
create policy "own profile update" on profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy "admin read profiles" on profiles for select using (is_admin());

-- المحفظة: قراءة المستخدم نفسه فقط؛ الأدمن كل شيء للقراءة.
-- لا سياسات إدخال/تحديث للمجهول — الرصيد يُعدَّل عبر الدوال فقط.
create policy "own wallet read" on wallets for select using (user_id = auth.uid());
create policy "admin all wallets" on wallets for all using (is_admin());

-- طلبات الشحن: قراءة/إدخال المستخدم عن نفسه؛ الأدمن كل شيء.
create policy "own topups read" on wallet_topups for select using (user_id = auth.uid());
create policy "own topups insert" on wallet_topups for insert with check (user_id = auth.uid());
create policy "admin all topups" on wallet_topups for all using (is_admin());

-- الطلبات: صاحب الطلب يقرأ طلباته (مع بقاء السياسات الحالية).
create policy "own orders read" on orders for select using (user_id = auth.uid());

-- ---------- أكواد شحن رصيد المحفظة (2026-12-01) ----------
create table if not exists topup_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  amount_usd numeric(10,2) not null check (amount_usd > 0),
  status text not null default 'unused' check (status in ('unused', 'used', 'revoked')),
  created_by uuid,
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.topup_codes to anon;
grant select on public.topup_codes to authenticated;
grant select, insert on public.orders to authenticated;

alter table topup_codes enable row level security;

-- الأدمن فقط — المستخدم لا يرى الأكواد؛ يرى نتيجة استبداله فقط عبر الدالة.
create policy "admin all topup_codes" on topup_codes for all using (is_admin());

-- ---------- استبدال كود شحن (المستخدم المسجّل فقط) ----------
create or replace function redeem_topup_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid;
  v_code text;
  v_row topup_codes;
  v_balance numeric(10,2);
begin
  v_uid := auth.uid();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'يجب تسجيل الدخول');
  end if;
  v_code := upper(trim(p_code));
  -- اقفل صف الكود؛ القفل يمنع الاستبدال المزدوج لنفس الكود
  select * into v_row from topup_codes where code = v_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'الكود غير صحيح');
  end if;
  if v_row.status = 'used' then
    return jsonb_build_object('ok', false, 'error', 'الكود مستعمل من قبل');
  end if;
  if v_row.status = 'revoked' then
    return jsonb_build_object('ok', false, 'error', 'الكود ملغي');
  end if;
  -- تأكد من وجود ملف المستخدم قبل إضافة الرصيد
  insert into profiles (id) values (v_uid) on conflict (id) do nothing;
  insert into wallets (user_id, balance_usd)
    values (v_uid, v_row.amount_usd)
    on conflict (user_id) do update
      set balance_usd = wallets.balance_usd + excluded.balance_usd, updated_at = now()
    returning balance_usd into v_balance;
  update topup_codes set status = 'used', used_by = v_uid, used_at = now() where id = v_row.id;
  return jsonb_build_object('ok', true, 'amount_usd', v_row.amount_usd, 'balance', v_balance);
end;
$$;

-- ---------- توليد أكواد شحن (المالك فقط) ----------
create or replace function generate_topup_codes(p_amount numeric, p_count integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_codes text[] := '{}';
  v_count integer := 0;
  v_code text;
  v_hex text;
begin
  if not is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;
  if p_amount is null or p_amount <= 0 or p_count is null or p_count < 1 or p_count > 100 then
    return jsonb_build_object('ok', false, 'error', 'بيانات غير صالحة');
  end if;
  -- ولّد حتى يكتمل العدد؛ عند تعارض unique أعد التوليد لذلك الكود
  while v_count < p_count loop
    v_hex := upper(encode(extensions.gen_random_bytes(4), 'hex'));
    v_code := 'ALRWAD-' || substr(v_hex, 1, 4) || '-' || substr(v_hex, 5, 4);
    insert into topup_codes (code, amount_usd, status, created_by)
      values (v_code, p_amount, 'unused', null)
      on conflict (code) do nothing;
    if found then
      v_codes := v_codes || v_code;
      v_count := v_count + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes));
end;
$$;

-- تتبع الطلب برقم الطلب + رقم الواتساب (بدون تسجيل دخول).
-- الشرطان معاً إلزاميان: لا يكشف أي طلب برقم الطلب وحده (خصوصية الزبائن).
-- لا يوجد «كود مخصص» للطلبات في هذا الإصدار (أُلغيت أكواد المنتجات) — الدفع الوحيد الإضافي هو paid_via_wallet.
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
      'created_at', v_row.created_at
    )
  );
end;
$$;
