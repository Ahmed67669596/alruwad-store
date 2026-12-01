-- تصحيح «function digest(text, unknown) does not exist» عند دخول الأدمن (2026-12-01 21:45 CAT).
-- السبب: pgcrypto مثبّت في مخطط extensions لا public، وكل الدوال SECURITY DEFINER
-- تستخدم set search_path = public فلا ترى crypt/digest/gen_salt.
-- الإصلاح: استدعاءات مؤهلة بالمخطط extensions.* — لا تعتمد على search_path.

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
  if v_hash not like '$2b$%' then
    update settings set value = extensions.crypt(p_code, extensions.gen_salt('bf', 10)) where key = 'admin_code_hash';
  end if;
  perform reset_admin_lock();

  insert into admin_sessions (expires_at) values (now() + interval '12 hours') returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token::text);
end;
$$;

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
  delete from admin_sessions;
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

  if v_hash like '$2b$%' then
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
  delete from admin_sessions;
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
    if v_m.code_hash like '$2b$%' and extensions.crypt(p_code, v_m.code_hash) = v_m.code_hash then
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
