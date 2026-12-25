import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(SUPABASE_URL, KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'lekha-auth' },
});

/** Turn any Supabase / network error into a short Thai message. */
export function errText(e: unknown): string {
  const m = typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? '');
  if (/Invalid login credentials/i.test(m)) return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง';
  if (/[\u0E00-\u0E7F]/.test(m)) return m.replace(/^.*?ERROR:\s*/, '');
  return 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง';
}

/** Call an Edge Function and return its JSON (errors become Thai messages). */
export async function callFn<T = unknown>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  }).catch(() => { throw new Error('เชื่อมต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง'); });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.error) throw new Error(out.error || 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง');
  return out as T;
}

/** Call an Edge Function as the signed-in seller. */
export async function callAuthFn<T = unknown>(name: string, body: unknown): Promise<T> {
  const token = (await supabase.auth.getSession()).data.session?.access_token ?? KEY;
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }).catch(() => { throw new Error('เชื่อมต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง'); });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.error) throw new Error(out.error || 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง');
  return out as T;
}

/** Open the shop's LINE OA chat with a message typed in (the customer only taps Send). */
export function oaMessageUrl(basicId: string, message: string) {
  return `https://line.me/R/oaMessage/${encodeURIComponent(basicId)}/?${encodeURIComponent(message)}`;
}
