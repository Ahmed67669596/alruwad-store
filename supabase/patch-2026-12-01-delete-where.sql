-- تصحيح «DELETE requires a WHERE clause» عند تعيين رمز الأدمن لأول مرة (2026-12-01 21:52 CAT).
-- السبب: set_admin_code و change_admin_code كانتا تنفذان `delete from admin_sessions;`
-- بلا WHERE، وبيئة Supabase ترفض الحذف بلا شرط عند التنفيذ.
-- الإصلاح: `delete from admin_sessions where true;` في الدالتين.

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
  delete from admin_sessions where true;
  return jsonb_build_object('ok', true);
end;
$$;
