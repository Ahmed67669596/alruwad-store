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
