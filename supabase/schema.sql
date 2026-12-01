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

-- ---------- منح الصلاحيات (RLS وحدها لا تكفي) ----------
grant select, insert, update, delete on public.categories to anon;
grant select, insert, update, delete on public.products to anon;
grant select, insert, update, delete on public.settings to anon;
grant select, insert, update, delete on public.announcements to anon;
grant select, insert on public.admin_log to anon;
grant select, insert, update, delete on public.merchants to anon;
grant select, insert, update, delete on public.orders to anon;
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

-- التاجر: منتجاته هو فقط.
create policy "merchant read own products" on products for select using (owner_id = merchant_id());
create policy "merchant insert own products" on products for insert with check (owner_id = merchant_id());
create policy "merchant update own products" on products for update
  using (owner_id = merchant_id()) with check (owner_id = merchant_id());
create policy "merchant delete own products" on products for delete using (owner_id = merchant_id());

-- الطلبات: المجهول إدخال فقط (التاجر عبر RPC فقط).
create policy "public insert orders" on orders for insert with check (true);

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
