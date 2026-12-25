import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.46.1';
import { billFlex, push, sellerFlex, statusFlex } from './line.ts';

export interface ShopLine { shop_id: string; token: string; bot_user_id: string; basic_id: string | null; bot_name: string | null; notify_users: { id: string; name: string }[]; push_customer: boolean }

export async function loadLine(db: SupabaseClient, shopId: string): Promise<(ShopLine & { shop_name: string }) | null> {
  const { data } = await db.from('shop_line').select('*, shops(name)').eq('shop_id', shopId).maybeSingle();
  if (!data) return null;
  const shops = (data as { shops?: { name: string } | { name: string }[] }).shops;
  const name = Array.isArray(shops) ? shops[0]?.name : shops?.name;
  return { ...(data as ShopLine), shop_name: name ?? '' };
}

/** Push an alert to every seller account registered for this shop. Returns how many got it. */
export async function notifySeller(db: SupabaseClient, order: Record<string, unknown>, kind: 'new' | 'slip') {
  const l = await loadLine(db, String(order.shop_id));
  if (!l || !l.notify_users?.length) return 0;
  let n = 0;
  for (const u of l.notify_users.slice(0, 5)) {
    // deno-lint-ignore no-explicit-any
    if (!(await push(l.token, u.id, [sellerFlex(order as any, kind, l.shop_name)]))) n++;
  }
  return n;
}

export async function sendBill(db: SupabaseClient, order: Record<string, unknown>) {
  const l = await loadLine(db, String(order.shop_id));
  if (!l) return 'ร้านยังไม่ได้เชื่อม LINE OA';
  if (!order.line_user_id) return 'ออเดอร์นี้ไม่ได้ผูกกับลูกค้าใน LINE';
  // deno-lint-ignore no-explicit-any
  return push(l.token, String(order.line_user_id), [billFlex(order as any, l.shop_name)]);
}

export async function sendStatus(db: SupabaseClient, order: Record<string, unknown>) {
  const l = await loadLine(db, String(order.shop_id));
  if (!l || !l.push_customer || !order.line_user_id) return '';
  // deno-lint-ignore no-explicit-any
  const m = statusFlex(order as any, l.shop_name);
  return m ? push(l.token, String(order.line_user_id), [m]) : '';
}
