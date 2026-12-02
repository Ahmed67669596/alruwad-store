-- ============================================================
-- الرواد ستور — مخطط قاعدة بيانات Supabase
-- شغّل هذا الملف في SQL Editor بمشروع Supabase الجديد، ثم شغّل seed.sql
-- (محدَّث 2026-12-01: bcrypt + قفل متصاعد + تجار + طلبات + فصل الأدمن)
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- الجداول ----------
create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  blurb text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ar text not null,
  name_en text,
  category text not null references categories(key),
  cat_label text,
  brand text,
  description text not null default '',
  price_kind text not null default 'exact' check (price_kind in ('exact', 'from', 'approx')),
  price_usd numeric,
  price_note text not null default '',
  price_tag text,
  image_url text,
  mark_class text not null default 'generic',
  mark_letter text,
  visible boolean not null default true,
  featured boolean not null default false,
  sort_order integer not null default 0,
  wa_message text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists settings (
  key text primary key,
  value text not null default ''
);

create table if not exists announcements (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists admin_sessions (
  token uuid primary key default gen_random_uuid(),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists admin_log (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);

create table if not exists merchants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  code_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists merchant_sessions (
  token uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references merchants(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  customer_phone text not null,
  items jsonb not null default '[]'::jsonb,
  total_usd numeric not null default 0,
  total_sdg numeric,
  status text not null default 'new'
    check (status in ('new', 'preparing', 'delivering', 'done', 'cancelled')),
  created_at timestamptz not null default now(),
  constraint orders_items_array check (jsonb_typeof(items) = 'array'),
  constraint orders_totals_nonneg check (total_usd >= 0 and (total_sdg is null or total_sdg >= 0))
);

-- مالك المنتج: NULL = منتجات المتجر نفسه (يُضاف بعد تعريف جدول التجار)
alter table products add column if not exists owner_id uuid references merchants(id) on delete set null;

-- ---------- المحفظة والمصادقة (2026-12-01) ----------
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

-- أكواد شحن رصيد المحفظة (2026-12-01)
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

-- ربط الطلبات بالمستخدم المسجّل + علامة الدفع من المحفظة
alter table orders add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table orders add column if not exists paid_via_wallet boolean not null default false;

-- ---------- منح الصلاحيات (RLS وحدها لا تكفي) ----------
grant select, insert, update, delete on public.categories to anon;
grant select on public.categories to authenticated;
grant select, insert, update, delete on public.products to anon;
grant select on public.products to authenticated;
grant select, insert, update, delete on public.settings to anon;
grant select on public.settings to authenticated;
grant select, insert, update, delete on public.announcements to anon;
grant select on public.announcements to authenticated;
grant select, insert on public.admin_log to anon;
grant select, insert, update, delete on public.merchants to anon;
grant select, insert, update, delete on public.orders to anon;
grant select, insert, update, delete on public.profiles to anon;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.wallets to anon;
grant select on public.wallets to authenticated;
grant select, insert, update, delete on public.wallet_topups to anon;
grant select, insert on public.wallet_topups to authenticated;
grant select, insert, update, delete on public.topup_codes to anon;
grant select on public.topup_codes to authenticated;
grant select, insert on public.orders to authenticated;
-- admin_sessions / merchant_sessions: بلا أي منح — تُداران عبر الدوال فقط.

-- ---------- دالة التحقق من جلسة الأدمن ----------
-- تقرأ رمز الجلسة من ترويسة x-admin-token التي يرسلها عميل الأدمن،
-- وتتحقق من وجوده في جدول الجلسات وأنه غير منتهٍ.
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admin_sessions
    where token::text = coalesce(
      nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-admin-token', ''
    )
    and expires_at > now()
  );
$$;

-- ---------- merchant_id: هوية التاجر من ترويسة x-merchant-token ----------
create or replace function merchant_id() returns uuid
language sql stable security definer set search_path = public as $$
  select m.id
  from merchants m
  join merchant_sessions s on s.merchant_id = m.id
  where s.token::text = coalesce(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-merchant-token', ''
  )
  and s.expires_at > now()
  and m.active = true;
$$;

-- ---------- التحقق من صلاحية الجلسات (بدل الثقة بـ localStorage) ----------
create or replace function admin_session_valid() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ok', is_admin());
$$;

create or replace function merchant_session_valid() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ok', merchant_id() is not null);
$$;

-- ---------- تسجيل الخروج (إبطال الجلسة خادمياً) ----------
create or replace function admin_logout(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  delete from admin_sessions where token::text = p_token;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function merchant_logout(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  delete from merchant_sessions where token::text = p_token;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- قائمة الرموز الضعيفة المرفوضة ----------
create or replace function is_weak_code(p_code text) returns boolean
language sql immutable security definer set search_path = public as $$
  select lower(p_code) = any (array[
    '12345678', '11111111', '87654321', '18112006', '20062006',
    '00000000', 'password', 'alruwad1', '123456789', 'qwertyui'
  ]);
$$;

-- ---------- عدّاد المحاولات الفاشلة للأدمن (قفل متصاعد) ----------
-- يرجع true إذا تم القفل الآن. القفل: الأول 15 دقيقة، الثاني ساعة، الثالث+ 24 ساعة.
create or replace function register_admin_failure() returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_attempts integer;
  v_lock_count integer;
  v_duration interval;
begin
  select coalesce(nullif(value, '')::integer, 0) into v_attempts
    from settings where key = 'admin_failed_attempts';
  v_attempts := coalesce(v_attempts, 0) + 1;
  insert into settings (key, value) values ('admin_failed_attempts', v_attempts::text)
    on conflict (key) do update set value = excluded.value;
  insert into admin_log (action, detail)
    values ('admin_login_failed', 'محاولة دخول فاشلة — ' || to_char(now(), 'YYYY-MM-DD HH24:MI') || ' UTC');
  if v_attempts >= 5 then
    select coalesce(nullif(value, '')::integer, 0) into v_lock_count
      from settings where key = 'admin_lock_count';
    v_lock_count := coalesce(v_lock_count, 0) + 1;
    v_duration := case
      when v_lock_count = 1 then interval '15 minutes'
      when v_lock_count = 2 then interval '1 hour'
      else interval '24 hours'
    end;
    insert into settings (key, value) values ('admin_lock_count', v_lock_count::text)
      on conflict (key) do update set value = excluded.value;
    insert into settings (key, value) values ('admin_locked_until', (now() + v_duration)::text)
      on conflict (key) do update set value = excluded.value;
    insert into settings (key, value) values ('admin_failed_attempts', '0')
      on conflict (key) do update set value = excluded.value;
    return true;
  end if;
  return false;
end;
$$;

create or replace function reset_admin_lock() returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into settings (key, value) values ('admin_failed_attempts', '0')
    on conflict (key) do update set value = excluded.value;
  delete from settings where key = 'admin_locked_until';
  insert into settings (key, value) values ('admin_lock_count', '0')
    on conflict (key) do update set value = excluded.value;
end;
$$;

-- ---------- التحقق من رمز الأدمن (bcrypt + ترحيل شفاف من SHA-256) ----------
create or replace function verify_admin_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_hash text;
  v_locked timestamptz;
  v_token uuid;
  v_ok boolean := false;
  v_just_locked boolean;
begin
  select value into v_hash from settings where key = 'admin_code_hash';
  if v_hash is null or v_hash = '' then
    return jsonb_build_object('ok', false, 'code_set', false, 'error', 'لم يتم تعيين رمز أدمن بعد');
  end if;

  select nullif(value, '')::timestamptz into v_locked from settings where key = 'admin_locked_until';
  if v_locked is not null and v_locked > now() then
    return jsonb_build_object('ok', false, 'error', 'اللوحة مقفلة مؤقتاً بعد محاولات خاطئة');
  end if;

  -- bcrypt (جديد) أو SHA-256 القديم (ترحيل شفاف عند أول دخول ناجح)
  if v_hash like '$2%' then
    v_ok := (extensions.crypt(p_code, v_hash) = v_hash);
  else
    v_ok := (encode(extensions.digest(p_code, 'sha256'), 'hex') = v_hash);
  end if;

  if not v_ok then
    v_just_locked := register_admin_failure();
    if v_just_locked then
      return jsonb_build_object('ok', false, 'error', 'محاولات خاطئة كثيرة — اللوحة مقفلة مؤقتاً');
    end if;
    return jsonb_build_object('ok', false, 'error', 'رمز غير صحيح');
  end if;

  -- نجاح: ترحيل الهاش القديم إلى bcrypt، وتصفير القفل
  if v_hash not like '$2%' then
    update settings set value = extensions.crypt(p_code, extensions.gen_salt('bf', 10)) where key = 'admin_code_hash';
  end if;
  perform reset_admin_lock();

  insert into admin_sessions (expires_at) values (now() + interval '12 hours') returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token::text);
end;
$$;

-- ---------- تعيين الرمز لأول مرة (قفل ذري ضد السباق) ----------
create or replace function set_admin_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_hash text;
  v_token uuid;
begin
  perform pg_advisory_xact_lock(727271);
  if length(p_code) < 8 then
    return jsonb_build_object('ok', false, 'error', 'الرمز قصير — 8 أحرف على الأقل');
  end if;
  if is_weak_code(p_code) then
    return jsonb_build_object('ok', false, 'error', 'الرمز ضعيف جداً — اختر رمزاً آخر');
  end if;
  select value into v_hash from settings where key = 'admin_code_hash';
  if v_hash is not null and v_hash <> '' then
    return jsonb_build_object('ok', false, 'error', 'رمز الأدمن معيّن مسبقاً');
  end if;
  insert into settings (key, value)
    values ('admin_code_hash', extensions.crypt(p_code, extensions.gen_salt('bf', 10)))
    on conflict (key) do update set value = excluded.value;
  delete from admin_sessions where true;
  insert into admin_sessions (expires_at) values (now() + interval '12 hours') returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token::text);
end;
$$;

-- ---------- تغيير الرمز (يتطلب جلسة أدمن + قفل المحاولات + إبطال الجلسات) ----------
create or replace function change_admin_code(p_current text, p_new text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_hash text;
  v_locked timestamptz;
  v_ok boolean := false;
  v_just_locked boolean;
begin
  if not is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح — سجّل الدخول أولاً');
  end if;

  select nullif(value, '')::timestamptz into v_locked from settings where key = 'admin_locked_until';
  if v_locked is not null and v_locked > now() then
    return jsonb_build_object('ok', false, 'error', 'اللوحة مقفلة مؤقتاً بعد محاولات خاطئة');
  end if;

  if length(p_new) < 8 then
    return jsonb_build_object('ok', false, 'error', 'الرمز الجديد قصير — 8 أحرف على الأقل');
  end if;
  if is_weak_code(p_new) then
    return jsonb_build_object('ok', false, 'error', 'الرمز الجديد ضعيف جداً — اختر رمزاً آخر');
  end if;

  select value into v_hash from settings where key = 'admin_code_hash';
  if v_hash is null or v_hash = '' then
    return jsonb_build_object('ok', false, 'error', 'لم يتم تعيين رمز أدمن بعد');
  end if;

  if v_hash like '$2%' then
    v_ok := (extensions.crypt(p_current, v_hash) = v_hash);
  else
    v_ok := (encode(extensions.digest(p_current, 'sha256'), 'hex') = v_hash);
  end if;

  if not v_ok then
    v_just_locked := register_admin_failure();
    if v_just_locked then
      return jsonb_build_object('ok', false, 'error', 'محاولات خاطئة كثيرة — اللوحة مقفلة مؤقتاً');
    end if;
    return jsonb_build_object('ok', false, 'error', 'الرمز الحالي غير صحيح');
  end if;

  update settings set value = extensions.crypt(p_new, extensions.gen_salt('bf', 10)) where key = 'admin_code_hash';
  perform reset_admin_lock();
  delete from admin_sessions where true;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- حالة اللوحة: بدون كشف locked_until للمجهول ----------
create or replace function admin_status()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_hash text;
  v_locked text;
begin
  select value into v_hash from settings where key = 'admin_code_hash';
  select value into v_locked from settings where key = 'admin_locked_until';
  return jsonb_build_object(
    'code_set', (v_hash is not null and v_hash <> ''),
    'locked', (nullif(v_locked, '')::timestamptz is not null and nullif(v_locked, '')::timestamptz > now())
  );
end;
$$;

-- ---------- عدّاد محاولات دخول التجار (قفل متصاعد، منفصل عن الأدمن) ----------
create or replace function register_merchant_failure() returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_attempts integer;
  v_lock_count integer;
  v_duration interval;
begin
  select coalesce(nullif(value, '')::integer, 0) into v_attempts
    from settings where key = 'merchant_failed_attempts';
  v_attempts := coalesce(v_attempts, 0) + 1;
  insert into settings (key, value) values ('merchant_failed_attempts', v_attempts::text)
    on conflict (key) do update set value = excluded.value;
  insert into admin_log (action, detail)
    values ('merchant_login_failed', 'محاولة دخول تاجر فاشلة — ' || to_char(now(), 'YYYY-MM-DD HH24:MI') || ' UTC');
  if v_attempts >= 5 then
    select coalesce(nullif(value, '')::integer, 0) into v_lock_count
      from settings where key = 'merchant_lock_count';
    v_lock_count := coalesce(v_lock_count, 0) + 1;
    v_duration := case
      when v_lock_count = 1 then interval '15 minutes'
      when v_lock_count = 2 then interval '1 hour'
      else interval '24 hours'
    end;
    insert into settings (key, value) values ('merchant_lock_count', v_lock_count::text)
      on conflict (key) do update set value = excluded.value;
    insert into settings (key, value) values ('merchant_locked_until', (now() + v_duration)::text)
      on conflict (key) do update set value = excluded.value;
    insert into settings (key, value) values ('merchant_failed_attempts', '0')
      on conflict (key) do update set value = excluded.value;
    return true;
  end if;
  return false;
end;
$$;

create or replace function reset_merchant_lock() returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into settings (key, value) values ('merchant_failed_attempts', '0')
    on conflict (key) do update set value = excluded.value;
  delete from settings where key = 'merchant_locked_until';
  insert into settings (key, value) values ('merchant_lock_count', '0')
    on conflict (key) do update set value = excluded.value;
end;
$$;

-- ---------- التحقق من رمز التاجر (bcrypt) ----------
create or replace function verify_merchant_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_m record;
  v_locked timestamptz;
  v_token uuid;
  v_just_locked boolean;
begin
  select nullif(value, '')::timestamptz into v_locked from settings where key = 'merchant_locked_until';
  if v_locked is not null and v_locked > now() then
    return jsonb_build_object('ok', false, 'error', 'دخول التجار مقفل مؤقتاً بعد محاولات خاطئة');
  end if;

  for v_m in select id, name, code_hash from merchants where active = true loop
    if v_m.code_hash like '$2%' and extensions.crypt(p_code, v_m.code_hash) = v_m.code_hash then
      perform reset_merchant_lock();
      insert into merchant_sessions (merchant_id, expires_at)
        values (v_m.id, now() + interval '12 hours') returning token into v_token;
      return jsonb_build_object('ok', true, 'token', v_token::text,
        'merchant_id', v_m.id::text, 'merchant_name', v_m.name);
    end if;
  end loop;

  v_just_locked := register_merchant_failure();
  if v_just_locked then
    return jsonb_build_object('ok', false, 'error', 'محاولات خاطئة كثيرة — دخول التجار مقفل مؤقتاً');
  end if;
  return jsonb_build_object('ok', false, 'error', 'رمز التاجر غير صحيح');
end;
$$;

-- ---------- إدارة التجار (المالك فقط) ----------
create or replace function create_merchant(p_name text, p_phone text, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then
    return jsonb_build_object('ok', false, 'error', 'اسم التاجر مطلوب');
  end if;
  if length(p_code) < 8 then
    return jsonb_build_object('ok', false, 'error', 'رمز التاجر قصير — 8 أحرف على الأقل');
  end if;
  if is_weak_code(p_code) then
    return jsonb_build_object('ok', false, 'error', 'الرمز ضعيف جداً — اختر رمزاً آخر');
  end if;
  insert into merchants (name, phone, code_hash)
    values (trim(p_name), nullif(trim(coalesce(p_phone, '')), ''), extensions.crypt(p_code, extensions.gen_salt('bf', 10)))
    returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id::text);
end;
$$;

create or replace function change_merchant_code(p_merchant uuid, p_new text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;
  if length(p_new) < 8 then
    return jsonb_build_object('ok', false, 'error', 'الرمز الجديد قصير — 8 أحرف على الأقل');
  end if;
  if is_weak_code(p_new) then
    return jsonb_build_object('ok', false, 'error', 'الرمز الجديد ضعيف جداً — اختر رمزاً آخر');
  end if;
  update merchants set code_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)) where id = p_merchant;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'التاجر غير موجود');
  end if;
  delete from merchant_sessions where merchant_id = p_merchant;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- طلبات التاجر (RPC فقط — بلا وصول مباشر لجدول الطلبات) ----------
create or replace function merchant_orders()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_mid uuid;
begin
  v_mid := merchant_id();
  if v_mid is null then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;
  return jsonb_build_object('ok', true, 'orders', (
    select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc), '[]'::jsonb)
    from orders o
    where exists (
      select 1 from jsonb_array_elements(o.items) it
      where (it ->> 'product_id') in (select id::text from products where owner_id = v_mid)
    )
  ));
end;
$$;

-- ---------- تحديث حالة الطلب (يغيّر عمود status فقط) ----------
create or replace function update_order_status(p_order uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_mid uuid;
  v_ok boolean;
begin
  if p_status not in ('new', 'preparing', 'delivering', 'done', 'cancelled') then
    return jsonb_build_object('ok', false, 'error', 'حالة غير صالحة');
  end if;

  if is_admin() then
    update orders set status = p_status where id = p_order;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'الطلب غير موجود');
    end if;
    return jsonb_build_object('ok', true);
  end if;

  v_mid := merchant_id();
  if v_mid is null then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;

  select exists (
    select 1 from orders o
    where o.id = p_order
      and exists (
        select 1 from jsonb_array_elements(o.items) it
        where (it ->> 'product_id') in (select id::text from products where owner_id = v_mid)
      )
  ) into v_ok;
  if not v_ok then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;

  update orders set status = p_status where id = p_order;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- إنشاء الملف والمحفظة تلقائياً عند تسجيل مستخدم جديد ----------
-- ملاحظة: إن فشل إنشاء الـ trigger في SQL Editor فالمحافظ والملفات
-- تُنشأ كسولاً: دالة approve_topup تعمل upsert للرصيد، وصفحة الحساب
-- تعمل upsert للملف عند أول حفظ.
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

-- ---------- RLS ----------
alter table categories enable row level security;
alter table products enable row level security;
alter table settings enable row level security;
alter table announcements enable row level security;
alter table admin_sessions enable row level security;
alter table admin_log enable row level security;
alter table merchants enable row level security;
alter table merchant_sessions enable row level security;
alter table orders enable row level security;
alter table profiles enable row level security;
alter table wallets enable row level security;
alter table wallet_topups enable row level security;
alter table topup_codes enable row level security;

-- قراءة عامة (المتجر): التصنيفات كلها، المنتجات الظاهرة فقط، الإعلانات النشطة فقط.
create policy "public read categories" on categories for select using (true);
create policy "public read visible products" on products for select using (visible = true);
create policy "public read active announcements" on announcements for select using (active = true);
create policy "public read safe settings" on settings for select
  using (key not in (
    'admin_code_hash', 'admin_failed_attempts', 'admin_locked_until', 'admin_lock_count',
    'merchant_failed_attempts', 'merchant_locked_until', 'merchant_lock_count'
  ));

-- الأدمن (برمز جلسة صالح): كل شيء.
create policy "admin all categories" on categories for all using (is_admin());
create policy "admin all products" on products for all using (is_admin());
create policy "admin all announcements" on announcements for all using (is_admin());
create policy "admin all settings" on settings for all using (is_admin());
create policy "admin read log" on admin_log for select using (is_admin());
create policy "admin insert log" on admin_log for insert with check (is_admin());
create policy "owner all merchants" on merchants for all using (is_admin());
create policy "owner all orders" on orders for all using (is_admin());
-- admin_sessions / merchant_sessions: لا وصول مباشر إطلاقاً (تُداران عبر الدوال فقط).

-- المحفظة: الملف للمستخدم نفسه فقط، والأدمن قراءة.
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

-- أكواد الشحن: الأدمن فقط — المستخدم لا يرى الأكواد؛ يرى نتيجة استبداله فقط عبر الدالة.
create policy "admin all topup_codes" on topup_codes for all using (is_admin());

-- التاجر: منتجاته هو فقط.
create policy "merchant read own products" on products for select using (owner_id = merchant_id());
create policy "merchant insert own products" on products for insert with check (owner_id = merchant_id());
create policy "merchant update own products" on products for update
  using (owner_id = merchant_id()) with check (owner_id = merchant_id());
create policy "merchant delete own products" on products for delete using (owner_id = merchant_id());

-- الطلبات: المجهول إدخال فقط (التاجر عبر RPC فقط).
create policy "public insert orders" on orders for insert with check (true);
create policy "own orders read" on orders for select using (user_id = auth.uid());

-- ---------- Storage: حاوية صور المنتجات ----------
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

create policy "public read product images" on storage.objects for select
  using (bucket_id = 'product-images');
create policy "admin upload product images" on storage.objects for insert
  with check (bucket_id = 'product-images' and is_admin());
create policy "admin update product images" on storage.objects for update
  using (bucket_id = 'product-images' and is_admin());
create policy "admin delete product images" on storage.objects for delete
  using (bucket_id = 'product-images' and is_admin());

-- التاجر: رفع/تعديل/حذف صور منتجاته (نفس تحفظ التحقق في Storage — انظر DEPLOY_NOTES.md)
create policy "merchant upload product images" on storage.objects for insert
  with check (bucket_id = 'product-images' and merchant_id() is not null);
create policy "merchant update product images" on storage.objects for update
  using (bucket_id = 'product-images' and merchant_id() is not null);
create policy "merchant delete product images" on storage.objects for delete
  using (bucket_id = 'product-images' and merchant_id() is not null);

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

-- ترحيل 2026-12-02: ميزات لوحة الأدمن — أكواد خصم، إدارة عملاء، سجل سعر الصرف.
-- يُطبَّق في SQL Editor ثم يُدفع مع الكود. ترتيب النشر: هذا الملف أولاً، ثم دفع الكود.
-- ملاحظات: لا تحديث تلقائي لسعر الصرف إطلاقاً — السجل يدوي عبر trigger فقط.
-- pgcrypto في سكيما extensions؛ لا يُستخدم هنا. لا DELETE بلا WHERE في هذا الملف.

-- ---------- 1) جدول أكواد الخصم ----------
create table if not exists discount_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  value numeric(10,2) not null check (value > 0),
  min_order_usd numeric(10,2),
  expires_at timestamptz,
  max_uses integer,
  uses_count integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint discount_codes_uses_nonneg check (uses_count >= 0)
);

alter table discount_codes enable row level security;
drop policy if exists "admin all discount_codes" on discount_codes;
create policy "admin all discount_codes" on discount_codes for all using (is_admin());

grant select, insert, update, delete on public.discount_codes to anon;

-- ---------- 2) سجل تغييرات سعر الصرف (يدوي فقط) ----------
create table if not exists exchange_rate_history (
  id uuid primary key default gen_random_uuid(),
  old_rate numeric(12,2),
  new_rate numeric(12,2),
  changed_by text not null default 'owner',
  created_at timestamptz not null default now()
);

alter table exchange_rate_history enable row level security;
drop policy if exists "admin read exchange_rate_history" on exchange_rate_history;
create policy "admin read exchange_rate_history" on exchange_rate_history for select using (is_admin());

grant select on public.exchange_rate_history to anon;

-- دالة trigger: تسجّل كل تغيير لسعر الصرف في جدول settings (UPDATE فقط؛ أول إدخال بلا سعر قديم لا يُسجَّل)
create or replace function log_exchange_rate_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old numeric(12,2);
  v_new numeric(12,2);
begin
  if old.key = 'exchange_rate' and old.value is distinct from new.value then
    v_old := case when old.value ~ '^[0-9]+(\.[0-9]+)?$' then old.value::numeric(12,2) else null end;
    v_new := case when new.value ~ '^[0-9]+(\.[0-9]+)?$' then new.value::numeric(12,2) else null end;
    insert into public.exchange_rate_history (old_rate, new_rate, changed_by)
    values (v_old, v_new, coalesce(nullif(current_setting('app.changed_by', true), ''), 'owner'));
  end if;
  return new;
end;
$$;

drop trigger if exists on_exchange_rate_change on settings;
create trigger on_exchange_rate_change after update of value on settings
for each row execute function public.log_exchange_rate_change();

-- ---------- 3) عمودا الخصم في جدول الطلبات ----------
alter table orders add column if not exists discount_code text;
alter table orders add column if not exists discount_usd numeric(10,2) not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'orders_discount_nonneg'
  ) then
    alter table orders add constraint orders_discount_nonneg check (discount_usd >= 0);
  end if;
end $$;

-- ---------- 4) التحقق من كود خصم (قراءة فقط — لا يزيد الاستخدام) ----------
create or replace function validate_discount_code(p_code text, p_total_usd numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_row discount_codes;
  v_total numeric(10,2) := greatest(coalesce(p_total_usd, 0), 0);
  v_discount numeric(10,2);
begin
  if v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'أدخل كود الخصم');
  end if;
  select * into v_row from discount_codes where code = v_code;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'كود الخصم غير صحيح');
  end if;
  if not v_row.active then
    return jsonb_build_object('ok', false, 'error', 'الكود ملغى');
  end if;
  if v_row.expires_at is not null and v_row.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'انتهت صلاحية الكود');
  end if;
  if v_row.max_uses is not null and v_row.uses_count >= v_row.max_uses then
    return jsonb_build_object('ok', false, 'error', 'وصل الكود إلى حد الاستخدام');
  end if;
  if v_row.min_order_usd is not null and v_total < v_row.min_order_usd then
    return jsonb_build_object(
      'ok', false,
      'error', 'الحد الأدنى للطلب لهذا الكود هو $' || v_row.min_order_usd::text
    );
  end if;
  if v_row.discount_type = 'percent' then
    v_discount := least(round(v_total * v_row.value / 100, 2), v_total);
  else
    v_discount := least(v_row.value, v_total);
  end if;
  return jsonb_build_object(
    'ok', true,
    'discount_usd', v_discount,
    'discount_type', v_row.discount_type,
    'message', 'تم تطبيق الخصم'
  );
end;
$$;

-- ---------- 5) تسجيل استخدام كود خصم (يُستدعى مرة واحدة بعد تأكيد الطلب) ----------
create or replace function use_discount_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_updated boolean := false;
begin
  if v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'لا يوجد كود');
  end if;
  update discount_codes
    set uses_count = uses_count + 1
    where code = v_code
      and active
      and (expires_at is null or expires_at > now())
      and (max_uses is null or uses_count < max_uses)
    returning true into v_updated;
  if v_updated then
    return jsonb_build_object('ok', true);
  end if;
  return jsonb_build_object('ok', false, 'error', 'الكود غير صالح للاستخدام');
end;
$$;

-- ---------- 6) قائمة العملاء للمالك (بريد auth.users مقروء داخل الدالة فقط) ----------
create or replace function admin_list_customers()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_customers jsonb;
begin
  if not is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;
  select coalesce(jsonb_agg(c order by c.created_at desc), '[]'::jsonb) into v_customers
  from (
    select
      p.id as id,
      p.name as name,
      p.phone as phone,
      u.email as email,
      p.created_at as created_at,
      coalesce(w.balance_usd, 0) as balance_usd,
      coalesce(count(o.id), 0) as orders_count,
      coalesce(sum(case when o.status <> 'cancelled' then o.total_usd else 0 end), 0) as total_spent_usd
    from profiles p
    left join auth.users u on u.id = p.id
    left join wallets w on w.user_id = p.id
    left join orders o on o.user_id = p.id
    group by p.id, p.name, p.phone, p.created_at, u.email, w.balance_usd
  ) c;
  return jsonb_build_object('ok', true, 'customers', v_customers);
end;
$$;

-- ---------- 7) التاجر يغيّر سعر الصرف (يدوي فقط؛ يُسجَّل باسمه في السجل) ----------
-- يتطلب جلسة تاجر صالحة (merchant_id() يتحقق من الجلسة وأن التاجر نشط).
-- القيم المقبولة: 100–100,000 جنيه/دولار فقط؛ غير ذلك يرفض برسالة عربية.
-- قبل التحديث يضبط set_config('app.changed_by', 'merchant:<الاسم>', true) فيسجّل
-- trigger log_exchange_rate_change التغيير باسم التاجر؛ مسار المالك لا يضبط
-- الإعداد فيبقى changed_by='owner' كما قبل. لا pgcrypto ولا DELETE هنا.
create or replace function merchant_set_exchange_rate(p_rate numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_mid uuid;
  v_name text;
  v_rate numeric(12,2);
begin
  v_mid := merchant_id();
  if v_mid is null then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;
  if p_rate is null or p_rate < 100 or p_rate > 100000 then
    return jsonb_build_object('ok', false, 'error', 'سعر الصرف يجب أن يكون بين 100 و 100,000 جنيه للدولار');
  end if;
  v_rate := round(p_rate, 2);
  select name into v_name from merchants where id = v_mid;
  perform set_config('app.changed_by', 'merchant:' || coalesce(v_name, ''), true);
  update settings set value = v_rate::text where key = 'exchange_rate';
  if not found then
    insert into settings (key, value) values ('exchange_rate', v_rate::text);
  end if;
  return jsonb_build_object('ok', true, 'new_rate', v_rate);
end;
$$;
-- ترحيل 2026-12-02: التقييمات + المفضلة + نقاط الولاء + سجل نشاط التجار.
-- يُطبَّق في SQL Editor ثم يُدفع مع الكود. ترتيب النشر: هذا الملف أولاً، ثم دفع الكود.
-- ملاحظات: لا أسعار مخترعة ولا خصومات مخترعة — العدّاد التنازلي يعيد استخدام
-- أكواد الخصم الموجودة فقط. لا pgcrypto هنا. لا DELETE بلا WHERE في هذا الملف.
-- الدوال SECURITY DEFINER مع set search_path = public. الجداول قبل الدوال،
-- وسياسات RLS بعدها (الدوال المستخدمة في السياسات — is_admin — معرّفة مسبقاً).

-- ---------- 1) تقييمات المنتجات ----------
create table if not exists product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  constraint product_reviews_one_per_user unique (product_id, user_id)
);

alter table product_reviews enable row level security;
drop policy if exists "public read approved reviews" on product_reviews;
create policy "public read approved reviews" on product_reviews for select using (status = 'approved');
drop policy if exists "own reviews read" on product_reviews;
create policy "own reviews read" on product_reviews for select using (user_id = auth.uid());
drop policy if exists "admin all product_reviews" on product_reviews;
create policy "admin all product_reviews" on product_reviews for all using (is_admin());

grant select, insert, update on public.product_reviews to anon;
grant select, insert, update on public.product_reviews to authenticated;

-- ---------- 2) المفضلة ----------
create table if not exists wishlist (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

alter table wishlist enable row level security;
drop policy if exists "own wishlist read" on wishlist;
create policy "own wishlist read" on wishlist for select using (user_id = auth.uid());
drop policy if exists "own wishlist insert" on wishlist;
create policy "own wishlist insert" on wishlist for insert with check (user_id = auth.uid());
drop policy if exists "own wishlist delete" on wishlist;
create policy "own wishlist delete" on wishlist for delete using (user_id = auth.uid());

grant select, insert, delete on public.wishlist to anon;
grant select, insert, delete on public.wishlist to authenticated;

-- ---------- 3) سجل نقاط الولاء ----------
create table if not exists loyalty_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  points integer not null,
  reason text not null default '',
  order_id uuid references orders(id) on delete set null,
  created_at timestamptz not null default now()
);

-- منح النقاط مرة واحدة لكل طلب: قيد فريد جزئي على صفوف الكسب فقط
create unique index if not exists loyalty_ledger_order_earn_once
  on loyalty_ledger (order_id) where order_id is not null and points > 0;

alter table loyalty_ledger enable row level security;
drop policy if exists "own ledger read" on loyalty_ledger;
create policy "own ledger read" on loyalty_ledger for select using (user_id = auth.uid());
drop policy if exists "admin all loyalty_ledger" on loyalty_ledger;
create policy "admin all loyalty_ledger" on loyalty_ledger for all using (is_admin());

grant select on public.loyalty_ledger to anon;
grant select on public.loyalty_ledger to authenticated;

-- ---------- 4) سجل نشاط التجار ----------
create table if not exists merchant_activity_log (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references merchants(id) on delete cascade,
  action text not null default '',
  details text not null default '',
  created_at timestamptz not null default now()
);

alter table merchant_activity_log enable row level security;
drop policy if exists "admin read merchant_activity_log" on merchant_activity_log;
create policy "admin read merchant_activity_log" on merchant_activity_log for select using (is_admin());
drop policy if exists "merchant insert own activity" on merchant_activity_log;
create policy "merchant insert own activity" on merchant_activity_log
  for insert with check (merchant_id = merchant_id());

grant select, insert on public.merchant_activity_log to anon;
grant select, insert on public.merchant_activity_log to authenticated;

-- ---------- 5) إعدادات الولاء الافتراضية (قابلة للتغيير من تبويب الإعدادات) ----------
-- اكسب 1 نقطة لكل 1 دولار؛ واستبدل 100 نقطة = 1 دولار رصيد محفظة.
insert into settings (key, value) values ('loyalty_earn_per_usd', '1') on conflict (key) do nothing;
insert into settings (key, value) values ('loyalty_redeem_rate', '100') on conflict (key) do nothing;

-- ---------- 6) إرسال/تعديل تقييم (الزبون المسجّل فقط؛ التعديل يعيده للمراجعة) ----------
create or replace function submit_review(p_product_id uuid, p_rating integer, p_comment text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid;
  v_comment text;
begin
  v_uid := auth.uid();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'يجب تسجيل الدخول أولاً');
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    return jsonb_build_object('ok', false, 'error', 'التقييم من 1 إلى 5 نجوم');
  end if;
  v_comment := left(trim(coalesce(p_comment, '')), 1000);
  if not exists (select 1 from products where id = p_product_id) then
    return jsonb_build_object('ok', false, 'error', 'المنتج غير موجود');
  end if;
  insert into product_reviews (product_id, user_id, rating, comment, status)
    values (p_product_id, v_uid, p_rating, v_comment, 'pending')
    on conflict (product_id, user_id)
    do update set rating = excluded.rating, comment = excluded.comment,
      status = 'pending', created_at = now();
  return jsonb_build_object('ok', true, 'status', 'pending');
end;
$$;

-- ---------- 7) أقرب عرض خصم له تاريخ انتهاء (للعّداد التنازلي في المتجر والسلة) ----------
create or replace function active_discount_offer()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row discount_codes;
begin
  select * into v_row from discount_codes
    where active
      and expires_at is not null
      and expires_at > now()
    order by expires_at asc
    limit 1;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object(
    'ok', true,
    'code', v_row.code,
    'discount_type', v_row.discount_type,
    'value', v_row.value,
    'expires_at', v_row.expires_at
  );
end;
$$;

-- ---------- 8) «زبائن اشتروا أيضاً» من طلبات حقيقية (غير ملغاة) ----------
create or replace function related_products(p_product_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_items jsonb;
begin
  select coalesce(jsonb_agg(x order by x.times desc), '[]'::jsonb) into v_items
  from (
    select (it2 ->> 'product_id') as product_id, count(*) as times
    from orders o,
      jsonb_array_elements(o.items) it1,
      jsonb_array_elements(o.items) it2
    where o.status <> 'cancelled'
      and (it1 ->> 'product_id') = p_product_id::text
      and (it2 ->> 'product_id') <> p_product_id::text
      and (it2 ->> 'product_id') ~ '^[0-9a-fA-F-]{36}$'
    group by (it2 ->> 'product_id')
    order by times desc
    limit 4
  ) x;
  return jsonb_build_object('ok', true, 'products', v_items);
end;
$$;

-- ---------- 9) رصيد نقاط الولاء للمستخدم الحالي ----------
create or replace function loyalty_balance()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid;
  v_points integer;
begin
  v_uid := auth.uid();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'يجب تسجيل الدخول أولاً');
  end if;
  select coalesce(sum(points), 0)::integer into v_points
    from loyalty_ledger where user_id = v_uid;
  return jsonb_build_object('ok', true, 'points', v_points);
end;
$$;

-- ---------- 10) منح نقاط الولاء لطلب مؤكد (مرة واحدة لكل طلب) ----------
create or replace function award_loyalty_points(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid;
  v_order orders;
  v_earn numeric(10,2);
  v_points integer;
  v_balance integer;
begin
  v_uid := auth.uid();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'يجب تسجيل الدخول أولاً');
  end if;
  select * into v_order from orders where id = p_order_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'الطلب غير موجود');
  end if;
  if v_order.user_id is distinct from v_uid then
    return jsonb_build_object('ok', false, 'error', 'هذا الطلب ليس لك');
  end if;
  if v_order.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'الطلب ملغي — لا نقاط له');
  end if;
  if v_order.total_usd is null or v_order.total_usd <= 0 then
    return jsonb_build_object('ok', false, 'error', 'لا توجد نقاط لهذا الطلب');
  end if;
  select case when value ~ '^[0-9]+(\.[0-9]+)?$' then value::numeric(10,2) else 1 end
    into v_earn from settings where key = 'loyalty_earn_per_usd';
  if v_earn is null or v_earn <= 0 then
    v_earn := 1;
  end if;
  v_points := floor(v_order.total_usd * v_earn)::integer;
  if v_points <= 0 then
    return jsonb_build_object('ok', false, 'error', 'لا توجد نقاط لهذا الطلب');
  end if;
  begin
    insert into loyalty_ledger (user_id, points, reason, order_id)
      values (v_uid, v_points, 'order', p_order_id);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'تم منح النقاط لهذا الطلب مسبقاً');
  end;
  select coalesce(sum(points), 0)::integer into v_balance
    from loyalty_ledger where user_id = v_uid;
  return jsonb_build_object('ok', true, 'points', v_points, 'balance', v_balance);
end;
$$;

-- ---------- 11) استبدال النقاط برصيد محفظة (ذرّي) ----------
create or replace function redeem_loyalty_points(p_points integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid;
  v_rate integer;
  v_usd numeric(10,2);
  v_balance integer;
  v_new_balance integer;
  v_wallet numeric(10,2);
begin
  v_uid := auth.uid();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'يجب تسجيل الدخول أولاً');
  end if;
  if p_points is null or p_points <= 0 then
    return jsonb_build_object('ok', false, 'error', 'أدخل عدد نقاط صحيحاً');
  end if;
  select case when value ~ '^[0-9]+$' then value::integer else 100 end
    into v_rate from settings where key = 'loyalty_redeem_rate';
  if v_rate is null or v_rate <= 0 then
    v_rate := 100;
  end if;
  if p_points < v_rate or p_points % v_rate <> 0 then
    return jsonb_build_object('ok', false, 'error', 'النقاط تُستبدل بمضاعفات ' || v_rate || ' نقطة');
  end if;
  v_usd := (p_points / v_rate)::numeric(10,2);
  -- خصم النقاط في جملة واحدة مشروطة بالرصيد الكافي (ذرّي — لا سباق)
  insert into loyalty_ledger (user_id, points, reason)
    select v_uid, -p_points, 'redeem'
    where (select coalesce(sum(points), 0) from loyalty_ledger where user_id = v_uid) >= p_points;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'رصيد النقاط لا يكفي');
  end if;
  insert into wallets (user_id, balance_usd)
    values (v_uid, v_usd)
    on conflict (user_id)
    do update set balance_usd = wallets.balance_usd + excluded.balance_usd, updated_at = now()
    returning balance_usd into v_wallet;
  select coalesce(sum(points), 0)::integer into v_new_balance
    from loyalty_ledger where user_id = v_uid;
  return jsonb_build_object('ok', true, 'usd', v_usd, 'points', p_points, 'balance', v_new_balance, 'wallet', v_wallet);
end;
$$;

-- ---------- 12) تسجيل نشاط التاجر (يتحقق من جلسة التاجر خادمياً) ----------
create or replace function log_merchant_activity(p_action text, p_details text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_mid uuid;
begin
  v_mid := merchant_id();
  if v_mid is null then
    return jsonb_build_object('ok', false, 'error', 'غير مصرّح');
  end if;
  insert into merchant_activity_log (merchant_id, action, details)
    values (v_mid, left(trim(coalesce(p_action, '')), 200), left(trim(coalesce(p_details, '')), 500));
  return jsonb_build_object('ok', true);
end;
$$;
