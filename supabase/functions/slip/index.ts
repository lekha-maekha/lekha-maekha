// ลูกค้าแนบสลิปโอนเงิน (ใช้รหัสลับของออเดอร์ ไม่ต้องล็อกอิน)
import { decodeBase64 } from 'jsr:@std/encoding@1/base64';
import { adminClient, corsHeaders, json } from '../_shared/common.ts';
import { notifySeller } from '../_shared/notify.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const id = String(body.id ?? '');
    const token = String(body.token ?? '');
    const data = String(body.data ?? '');
    if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{24}$/.test(token)) return json({ error: 'ลิงก์ออเดอร์ไม่ถูกต้อง' }, 400);
    if (!data || data.length > 7_000_000) return json({ error: 'รูปใหญ่เกินไป' }, 400);

    const db = adminClient();
    const { data: o } = await db.from('orders').select('*').eq('id', id).eq('token', token).maybeSingle();
    if (!o) return json({ error: 'ไม่พบออเดอร์นี้' }, 404);
    if (o.status === 'cancelled') return json({ error: 'ออเดอร์นี้ถูกยกเลิกแล้ว' }, 400);
    if (o.status === 'paid' || o.status === 'shipped') return json({ error: 'ร้านยืนยันการโอนแล้ว ไม่ต้องแนบสลิปอีก' }, 400);

    const bytes = decodeBase64(data);
    const path = `${o.shop_id}/${o.id}-${Date.now()}.jpg`;
    const up = await db.storage.from('slips').upload(path, bytes, { contentType: 'image/jpeg' });
    if (up.error) return json({ error: 'อัปโหลดสลิปไม่สำเร็จ ลองใหม่อีกครั้ง' }, 500);
    const { error } = await db.from('orders').update({ slip_path: path, slip_at: new Date().toISOString(), status: 'slip' }).eq('id', o.id);
    if (error) return json({ error: 'บันทึกสลิปไม่สำเร็จ' }, 500);
    if (o.slip_path) await db.storage.from('slips').remove([o.slip_path]);
    await notifySeller(db, o, 'slip').catch(() => 0);
    return json({ ok: true });
  } catch (_e) {
    return json({ error: 'แนบสลิปไม่สำเร็จ ลองใหม่อีกครั้ง' }, 500);
  }
});
