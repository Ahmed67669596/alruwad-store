import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** true عندما تكون متغيرات Supabase مضبوطة، وإلا يعمل المتجر ببيانات محلية للمعاينة فقط */
export const supabaseConfigured = Boolean(url && anonKey)

export const supabase: SupabaseClient | null =
  supabaseConfigured && url && anonKey ? createClient(url, anonKey) : null

const ADMIN_TOKEN_KEY = 'alruwad-admin-token'

export function getAdminToken(): string | null {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY)
  } catch {
    return null
  }
}

export function setAdminToken(token: string | null) {
  try {
    if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token)
    else localStorage.removeItem(ADMIN_TOKEN_KEY)
  } catch {
    /* ignore */
  }
}

/**
 * عميل Supabase بصلاحيات الأدمن: يرسل رمز الجلسة في ترويسة x-admin-token،
 * وسياسات RLS في قاعدة البيانات تتحقق منه. لا يُستخدم إلا من لوحة الأدمن.
 */
export function adminClient(): SupabaseClient | null {
  const token = getAdminToken()
  if (!supabaseConfigured || !url || !anonKey || !token) return null
  return createClient(url, anonKey, {
    global: { headers: { 'x-admin-token': token } },
  })
}
