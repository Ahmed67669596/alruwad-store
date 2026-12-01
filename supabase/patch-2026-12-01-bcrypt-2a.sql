-- تصحيح قبول bcrypt بصيغة $2a$ عند التحقق من الرموز (2026-12-01 22:01 CAT).
-- السبب الجذري: pgcrypto في Supabase يولّد أملاح bcrypt بصيغة $2a$ (gen_salt('bf'))،
-- بينما دوال التحقق كانت تقبل $2b$ فقط وتسقط أي هاش $2a$ في فرع مقارنة SHA-256
-- الذي لا يمكن أن يتطابق أبداً — فكان الدخول يفشل حتى بالرمز الصحيح تماماً.
-- الإصلاح: قبول أي متغير bcrypt ($2a$/$2b$/$2y$) عبر like '$2$%' في الدوال الثلاث.
-- يشمل أيضاً تصفير عدّاد المحاولات الفاشلة للأدمن والتجار لإعطاء المالك هامشاً كاملاً.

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
  if v_hash like '$2$%' then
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
  if v_hash not like '$2$%' then
    update settings set value = extensions.crypt(p_code, extensions.gen_salt('bf', 10)) where key = 'admin_code_hash';
  end if;
  perform reset_admin_lock();

  insert into admin_sessions (expires_at) values (now() + interval '12 hours') returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token::text);
end;
$$;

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

  if v_hash like '$2$%' then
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
    if v_m.code_hash like '$2$%' and extensions.crypt(p_code, v_m.code_hash) = v_m.code_hash then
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
