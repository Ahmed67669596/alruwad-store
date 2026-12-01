-- ============================================================
-- الرواد ستور — مخطط قاعدة بيانات Supabase
-- شغّل هذا الملف في SQL Editor بمشروع Supabase الجديد، ثم شغّل seed.sql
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

-- ---------- دالة التحقق من رمز الأدمن ----------
-- تقرأ رمز الجلسة من ترويسة x-admin-token التي يرسلها عميل الأدمن،
-- وتتحقق من وجوده في جدول الجلسات وأنه غير منتهٍ.
create or replace function is_admin() returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from admin_sessions
    where token::text = coalesce(
      nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-admin-token', ''
    )
    and expires_at > now()
  );
$$;

-- ---------- دوال رمز الأدمن (SECURITY DEFINER) ----------
-- التحقق من الرمز: 5 محاولات خاطئة تقفل اللوحة 15 دقيقة.
create or replace function verify_admin_code(p_code text)
returns jsonb language plpgsql security definer as $$
declare
  v_hash text;
  v_attempts integer;
  v_locked timestamptz;
  v_token uuid;
begin
  select value into v_hash from settings where key = 'admin_code_hash';
  if v_hash is null or v_hash = '' then
    return jsonb_build_object('ok', false, 'code_set', false, 'error', 'لم يتم تعيين رمز أدمن بعد');
  end if;

  select value into v_locked from settings where key = 'admin_locked_until';
  if v_locked is not null and v_locked <> '' and v_locked::timestamptz > now() then
    return jsonb_build_object('ok', false, 'error', 'اللوحة مقفلة مؤقتاً بعد محاولات خاطئة', 'locked_until', v_locked);
  end if;

  if encode(digest(p_code, 'sha256'), 'hex') <> v_hash then
    select coalesce(nullif(value, '')::integer, 0) into v_attempts from settings where key = 'admin_failed_attempts';
    v_attempts := coalesce(v_attempts, 0) + 1;
    insert into settings (key, value) values ('admin_failed_attempts', v_attempts::text)
      on conflict (key) do update set value = excluded.value;
    if v_attempts >= 5 then
      insert into settings (key, value) values ('admin_locked_until', (now() + interval '15 minutes')::text)
        on conflict (key) do update set value = excluded.value;
      insert into settings (key, value) values ('admin_failed_attempts', '0')
        on conflict (key) do update set value = excluded.value;
      return jsonb_build_object('ok', false, 'error', 'محاولات خاطئة كثيرة — اللوحة مقفلة 15 دقيقة', 'locked_until', (now() + interval '15 minutes')::text);
    end if;
    return jsonb_build_object('ok', false, 'error', 'رمز غير صحيح');
  end if;

  insert into settings (key, value) values ('admin_failed_attempts', '0')
    on conflict (key) do update set value = excluded.value;
  insert into settings (key, value) values ('admin_locked_until', '')
    on conflict (key) do update set value = excluded.value;

  insert into admin_sessions (expires_at) values (now() + interval '12 hours') returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token::text);
end;
$$;

-- تعيين الرمز لأول مرة (يعمل فقط عندما لا يوجد رمز بعد).
create or replace function set_admin_code(p_code text)
returns jsonb language plpgsql security definer as $$
declare
  v_hash text;
  v_token uuid;
begin
  if length(p_code) < 4 then
    return jsonb_build_object('ok', false, 'error', 'الرمز قصير — 4 أحرف على الأقل');
  end if;
  select value into v_hash from settings where key = 'admin_code_hash';
  if v_hash is not null and v_hash <> '' then
    return jsonb_build_object('ok', false, 'error', 'رمز الأدمن معيّن مسبقاً');
  end if;
  insert into settings (key, value)
    values ('admin_code_hash', encode(digest(p_code, 'sha256'), 'hex'))
    on conflict (key) do update set value = excluded.value;
  insert into admin_sessions (expires_at) values (now() + interval '12 hours') returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token::text);
end;
$$;

-- تغيير الرمز بعد التحقق من الحالي.
create or replace function change_admin_code(p_current text, p_new text)
returns jsonb language plpgsql security definer as $$
declare
  v_hash text;
begin
  if length(p_new) < 4 then
    return jsonb_build_object('ok', false, 'error', 'الرمز الجديد قصير — 4 أحرف على الأقل');
  end if;
  select value into v_hash from settings where key = 'admin_code_hash';
  if v_hash is null or encode(digest(p_current, 'sha256'), 'hex') <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'الرمز الحالي غير صحيح');
  end if;
  update settings set value = encode(digest(p_new, 'sha256'), 'hex') where key = 'admin_code_hash';
  return jsonb_build_object('ok', true);
end;
$$;

-- حالة اللوحة: هل الرمز معيّن؟ وهل هي مقفلة؟
create or replace function admin_status()
returns jsonb language plpgsql security definer as $$
declare
  v_hash text;
  v_locked text;
begin
  select value into v_hash from settings where key = 'admin_code_hash';
  select value into v_locked from settings where key = 'admin_locked_until';
  return jsonb_build_object(
    'code_set', (v_hash is not null and v_hash <> ''),
    'locked', (v_locked is not null and v_locked <> '' and v_locked::timestamptz > now()),
    'locked_until', case when v_locked is not null and v_locked <> '' then v_locked else null end
  );
end;
$$;

-- ---------- RLS ----------
alter table categories enable row level security;
alter table products enable row level security;
alter table settings enable row level security;
alter table announcements enable row level security;
alter table admin_sessions enable row level security;
alter table admin_log enable row level security;

-- قراءة عامة (المتجر): التصنيفات كلها، المنتجات الظاهرة فقط، الإعلانات النشطة فقط.
create policy "public read categories" on categories for select using (true);
create policy "public read visible products" on products for select using (visible = true);
create policy "public read active announcements" on announcements for select using (active = true);
create policy "public read safe settings" on settings for select
  using (key not in ('admin_code_hash', 'admin_failed_attempts', 'admin_locked_until'));

-- الأدمن (برمز جلسة صالح): كل شيء.
create policy "admin all categories" on categories for all using (is_admin());
create policy "admin all products" on products for all using (is_admin());
create policy "admin all announcements" on announcements for all using (is_admin());
create policy "admin all settings" on settings for all using (is_admin());
create policy "admin read log" on admin_log for select using (is_admin());
create policy "admin insert log" on admin_log for insert with check (is_admin());
-- admin_sessions: لا وصول مباشر إطلاقاً (تُدار عبر الدوال فقط).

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
