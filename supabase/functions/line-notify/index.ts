// ส่งข้อความ LINE เกี่ยวกับออเดอร์
//  {kind:'new', id, token}       ลูกค้าสั่งจากหน้าร้าน → แจ้งแม่ค้า (ครั้งเดียวต่อออเดอร์)
//  {kind:'bill', order_id}       แม่ค้าส่งบิลเข้าแชทลูกค้า (ต้องล็อกอิน)
//  {kind:'status', order_id}     แม่ค้าเปลี่ยนสถานะ → แจ้งลูกค้าในแชท (ต้องล็อกอิน)
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { adminClient, corsHeaders, json } from '../_shared/common.ts';
import { notifySeller, sendBill, sendStatus } from '../_shared/notify.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const kind = String(body.kind ?? '');
    const db = adminClient();
    if (kind === 'new') {
      const { data: o } = await db.from('orders').select('*').eq('id', String(body.id ?? '')).eq('token', String(body.token ?? '')).maybeSingle();
      if (!o || o.seller_notified_at) return json({ ok: true });
      await db.from('orders').update({ seller_notified_at: new Date().toISOString() }).eq('id', o.id);
      await notifySeller(db, o, 'new');
      return json({ ok: true });
    }
    const auth = req.headers.get('Authorization') ?? '';
    const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
    // RLS: the seller can only read orders of their own shop
    const { data: o } = await user.from('orders').select('*').eq('id', String(body.order_id ?? '')).maybeSingle();
    if (!o) return json({ error: 'ไม่พบออเดอร์' }, 404);
    const err = kind === 'bill' ? await sendBill(db, o) : kind === 'status' ? await sendStatus(db, o) : 'unknown';
    if (err) return json({ error: /quota|429/i.test(err) ? 'ข้อความ LINE ของ OA ร้านเต็มโควต้าเดือนนี้แล้ว' : err.startsWith('ร้าน') || err.startsWith('ออเดอร์') ? err : 'ส่งเข้า LINE ไม่สำเร็จ' }, 400);
    return json({ ok: true });
  } catch (_e) {
    return json({ error: 'ส่งเข้า LINE ไม่สำเร็จ' }, 500);
  }
});
