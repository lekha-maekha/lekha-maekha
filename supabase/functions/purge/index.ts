// งานกลางคืน (pg_cron): ลบไฟล์สลิปของออเดอร์ที่ลบข้อมูลลูกค้าแล้ว (ครบ 90 วัน หรือร้านกดลบ)
import { adminClient, json } from '../_shared/common.ts';

Deno.serve(async (req) => {
  const db = adminClient();
  const { data: ok } = await db.rpc('check_cron_key', { p_key: req.headers.get('x-cron-key') ?? '' });
  if (!ok) return json({ error: 'forbidden' }, 403);
  let removed = 0;
  for (let round = 0; round < 20; round++) {
    const { data: rows, error } = await db.from('orders').select('id, slip_path').not('purged_at', 'is', null).not('slip_path', 'is', null).limit(100);
    if (error) return json({ error: error.message, removed }, 500);
    if (!rows?.length) break;
    const del = await db.storage.from('slips').remove(rows.map((r) => r.slip_path));
    if (del.error) return json({ error: del.error.message, removed }, 500);
    const up = await db.from('orders').update({ slip_path: null }).in('id', rows.map((r) => r.id));
    if (up.error) return json({ error: up.error.message, removed }, 500);
    removed += rows.length;
  }
  return json({ ok: true, removed });
});
