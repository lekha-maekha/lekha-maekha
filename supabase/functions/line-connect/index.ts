// แม่ค้าเชื่อม LINE OA ของร้าน (วาง Token ครั้งเดียว ระบบตั้ง Webhook ให้เอง) และจัดการคนรับแจ้งเตือน
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { adminClient, corsHeaders, json } from '../_shared/common.ts';
import { lineApi, push, text } from '../_shared/line.ts';

const code6 = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
    const { data: shop } = await user.from('shops').select('id, name').maybeSingle();
    if (!shop) return json({ error: 'กรุณาเข้าสู่ระบบก่อน' }, 401);
    const db = adminClient();
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? 'status');
    const hookUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/line-webhook?s=${shop.id}`;
    const { data: cur } = await db.from('shop_line').select('*').eq('shop_id', shop.id).maybeSingle();

    if (action === 'connect') {
      const token = String(body.token ?? '').trim().replace(/^Bearer\s+/i, '');
      if (token.length < 40) return json({ error: 'Token สั้นเกินไป — คัดลอกมาให้ครบทั้งหมด' }, 400);
      const info = await lineApi(token, '/v2/bot/info');
      if (info.status === 401) return json({ error: 'Token ไม่ถูกต้อง หรือหมดอายุ — ลองกด Issue ใหม่แล้วคัดลอกอีกครั้ง' }, 400);
      if (!info.ok) return json({ error: 'เชื่อมต่อ LINE ไม่สำเร็จ ลองใหม่อีกครั้ง' }, 400);
      const bot = await info.json() as { userId: string; basicId?: string; displayName?: string; pictureUrl?: string };
      const sameBot = cur?.bot_user_id === bot.userId;
      const row = {
        shop_id: shop.id, token, bot_user_id: bot.userId, basic_id: bot.basicId ?? null, bot_name: bot.displayName ?? null,
        picture_url: bot.pictureUrl ?? null, notify_users: sameBot ? cur.notify_users : [], connected_at: new Date().toISOString(),
        reg_code: code6(), reg_code_at: new Date().toISOString(),
      };
      const { error } = await db.from('shop_line').upsert(row);
      if (error) return json({ error: 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง' }, 500);
      const set = await lineApi(token, '/v2/bot/channel/webhook/endpoint', 'PUT', { endpoint: hookUrl });
      if (!set.ok) return json({ error: 'ตั้งค่า Webhook ไม่สำเร็จ — ตรวจว่าเปิดใช้ Messaging API แล้ว' }, 400);
    } else if (!cur) {
      if (action === 'status') return json({ connected: false });
      return json({ error: 'ยังไม่ได้เชื่อม LINE OA' }, 400);
    } else if (action === 'code') {
      await db.from('shop_line').update({ reg_code: code6(), reg_code_at: new Date().toISOString() }).eq('shop_id', shop.id);
    } else if (action === 'remove_user') {
      const users = (cur.notify_users as { id: string }[]).filter((u) => u.id !== String(body.id ?? ''));
      await db.from('shop_line').update({ notify_users: users }).eq('shop_id', shop.id);
    } else if (action === 'push_customer') {
      await db.from('shop_line').update({ push_customer: Boolean(body.on) }).eq('shop_id', shop.id);
    } else if (action === 'test') {
      const users = cur.notify_users as { id: string }[];
      if (!users.length) return json({ error: 'ยังไม่มีคนรับแจ้งเตือน' }, 400);
      let fail = '';
      for (const u of users) fail = (await push(cur.token, u.id, [text(`✅ ทดสอบแจ้งเตือนจากเลขาแม่ค้า\nร้าน ${shop.name} จะได้รับแจ้งเตือนออเดอร์ใหม่และสลิปใหม่ที่แชทนี้`)])) || fail;
      if (fail) return json({ error: /quota|429/i.test(fail) ? 'ข้อความ LINE ของ OA ร้านเต็มโควต้าเดือนนี้แล้ว' : 'ส่งไม่สำเร็จ ลองใหม่อีกครั้ง' }, 400);
    } else if (action === 'disconnect') {
      await db.from('shop_line').delete().eq('shop_id', shop.id);
      return json({ connected: false });
    }

    // current status
    const { data: l } = await db.from('shop_line').select('*').eq('shop_id', shop.id).maybeSingle();
    if (!l) return json({ connected: false });
    let hook = { ours: false, active: false };
    const h = await lineApi(l.token, '/v2/bot/channel/webhook/endpoint');
    if (h.ok) { const j = await h.json(); hook = { ours: j.endpoint === hookUrl, active: Boolean(j.active) }; }
    const fresh = l.reg_code_at && Date.now() - new Date(l.reg_code_at).getTime() < 15 * 60_000;
    return json({
      connected: true, bot_name: l.bot_name, basic_id: l.basic_id, picture_url: l.picture_url, push_customer: l.push_customer,
      notify_users: (l.notify_users as { id: string; name: string }[]).map((u) => ({ id: u.id, name: u.name })),
      reg_code: fresh ? l.reg_code : null, hook,
    });
  } catch (_e) {
    return json({ error: 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง' }, 500);
  }
});
