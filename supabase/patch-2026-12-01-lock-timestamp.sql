-- تصحيح خطأ «invalid input syntax for type timestamp with time zone: ""»
-- عند دخول الأدمن/التاجر (2026-12-01 21:40 CAT).
--
-- السبب: reset_admin_lock() / reset_merchant_lock() كانتا تخزّنان '' (سلسلة
-- فارغة) في admin_locked_until / merchant_locked_until، ودوال التحقق كانت
-- تقرأ القيمة ثم تقارن `v_locked <> '' and v_locked::timestamptz > now()`.
-- بوستغرس لا يضمن ترتيب تقييم شروط AND، فقد يقيّم التحويل ::timestamptz
-- قبل فحص ''، فيرمي الخطأ أعلاه ويفشل الدخول كله — حتى بالرمز الصحيح.
--
-- الإصلاح: (1) القراءة الآمنة عبر nullif(value,'')::timestamptz — فالقيمة
-- الفارغة تصبح NULL ولا يحدث تحويل أبداً؛ (2) دوال التصفير تحذف الصف بدل
-- كتابة ''؛ (3) تنظيف أي قيمة '' موجودة حياً (دون مساس بأي قفل زمني حقيقي).

-- ---------- تنظيف القيم الفارغة الحية (لا يمس قفلاً زمنياً حقيقياً) ----------
delete from settings
where key in ('admin_locked_until', 'merchant_locked_until')
  and (value is null or value = '');

-- ---------- تصفير قفل الأدمن: حذف الصف بدل كتابة '' ----------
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
  if v_hash like '$2b$%' then
    v_ok := (crypt(p_code, v_hash) = v_hash);
  else
    v_ok := (encode(digest(p_code, 'sha256'), 'hex') = v_hash);
  end if;

  if not v_ok then
    v_just_locked := register_admin_failure();
    if v_just_locked then
      return jsonb_build_object('ok', false, 'error', 'محاولات خاطئة كثيرة — اللوحة مقفلة مؤقتاً');
    end if;
    return jsonb_build_object('ok', false, 'error', 'رمز غير صحيح');
  end if;

  -- نجاح: ترحيل الهاش القديم إلى bcrypt، وتصفير القفل
  if v_hash not like '$2b$%' then
    update settings set value = crypt(p_code, gen_salt('bf', 10)) where key = 'admin_code_hash';
  end if;
  perform reset_admin_lock();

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

  if v_hash like '$2b$%' then
    v_ok := (crypt(p_current, v_hash) = v_hash);
  else
    v_ok := (encode(digest(p_current, 'sha256'), 'hex') = v_hash);
  end if;

  if not v_ok then
    v_just_locked := register_admin_failure();
    if v_just_locked then
      return jsonb_build_object('ok', false, 'error', 'محاولات خاطئة كثيرة — اللوحة مقفلة مؤقتاً');
    end if;
    return jsonb_build_object('ok', false, 'error', 'الرمز الحالي غير صحيح');
  end if;

  update settings set value = crypt(p_new, gen_salt('bf', 10)) where key = 'admin_code_hash';
  perform reset_admin_lock();
  delete from admin_sessions;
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

-- ---------- تصفير قفل التجار: حذف الصف بدل كتابة '' ----------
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
-- يبحث بين التجار النشطين بمقارنة bcrypt (لا يمكن البحث بالهاش مباشرة).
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
    if v_m.code_hash like '$2b$%' and crypt(p_code, v_m.code_hash) = v_m.code_hash then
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
