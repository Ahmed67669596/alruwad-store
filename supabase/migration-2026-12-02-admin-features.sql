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
