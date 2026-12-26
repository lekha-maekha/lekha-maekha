// Webhook ของ LINE OA ร้าน (หนึ่งร้านหนึ่ง URL: ?s=<shop id>)
// - ลูกค้ากด "ส่งออเดอร์เข้าแชท" → ผูกออเดอร์กับลูกค้า แล้วตอบบิล + ปุ่มจ่ายเงิน
// - ลูกค้าส่งรูปในแชท ขณะมีออเดอร์รอโอน → เก็บเป็นสลิป แจ้งร้าน
// - แม่ค้าพิมพ์ "รับแจ้งเตือน <รหัส>" → รับแจ้งเตือนออเดอร์ในแชทนี้
// ข้อความอื่น ๆ ไม่ตอบ (ร้านคุยกับลูกค้าตามปกติ)
import { adminClient, json } from '../_shared/common.ts';
import { billFlex, lineApi, reply, sellerJoinFlex, sellerMenuFlex, shopFlex, text } from '../_shared/line.ts';
import { notifySeller } from '../_shared/notify.ts';

/** ข้อความที่มีเบอร์โทร/รหัสไปรษณีย์ ไม่เก็บลงฐานข้อมูล (อ่านได้ในแชท LINE) */
const safePreview = (t: string) => (/[0-9๐-๙](?:[\s.-]?[0-9๐-๙]){4}/.test(t) || /(ตำบล|แขวง|อำเภอ|เขต|จังหวัด|ถนน|หมู่|ซอย|ต\.|อ\.|จ\.|ถ\.|ม\.|ซ\.)\s*[ก-๙0-9]/.test(t) ? '[มีเบอร์หรือที่อยู่ ดูในแชท LINE]' : t.slice(0, 120));

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  try {
    const shopId = new URL(req.url).searchParams.get('s') ?? '';
    if (!/^[0-9a-f-]{36}$/.test(shopId)) return json({ ok: true });
    const body = await req.json().catch(() => ({}));
    const db = adminClient();
    const { data: l } = await db.from('shop_line').select('*, shops(name, slug, open)').eq('shop_id', shopId).maybeSingle();
    // only events sent to this shop's bot are handled (others are ignored)
    if (!l || body.destination !== l.bot_user_id) return json({ ok: true });
    const shopRow = (Array.isArray(l.shops) ? l.shops[0] : l.shops) ?? {};
    const shopName = shopRow.name ?? '';

    for (const ev of (body.events ?? []) as Record<string, any>[]) { // deno-lint-ignore no-explicit-any
      const uid: string = ev.source?.type === 'user' ? ev.source.userId : '';
      if (!uid) continue;
      // remember the customer (for "open a bill" in the seller app)
      const { data: known } = await db.from('line_users').select('display_name').eq('shop_id', shopId).eq('user_id', uid).maybeSingle();
      let name = known?.display_name ?? '';
      let pic: string | null = null;
      if (!known) {
        const p = await lineApi(l.token, `/v2/bot/profile/${uid}`);
        if (p.ok) { const j = await p.json(); name = j.displayName ?? ''; pic = j.pictureUrl ?? null; }
      }
      const msgText = ev.type === 'message' && ev.message?.type === 'text' ? String(ev.message.text ?? '') : '';
      await db.from('line_users').upsert({
        shop_id: shopId, user_id: uid, display_name: name || null, ...(pic ? { picture_url: pic } : {}),
        last_text: msgText ? safePreview(msgText) : ev.message?.type === 'image' ? '[รูปภาพ]' : null, last_seen_at: new Date().toISOString(),
      });
      if (ev.type === 'follow' && shopRow.slug) { await reply(l.token, ev.replyToken, [shopFlex(shopName, shopRow.slug)]); continue; }
      if (ev.type !== 'message') continue;

      if (msgText) {
        const reg = msgText.match(/รับแจ้งเตือน\s*([A-Z0-9]{6})/i);
        if (reg) {
          const ok = l.reg_code && reg[1].toUpperCase() === l.reg_code && Date.now() - new Date(l.reg_code_at).getTime() < 15 * 60_000;
          if (!ok) { await reply(l.token, ev.replyToken, [text('รหัสไม่ถูกต้องหรือหมดอายุ ขอรหัสใหม่ในหน้า “ร้านค้า” ของเลขาแม่ค้าได้เลยค่ะ')]); continue; }
          const users = ((l.notify_users ?? []) as { id: string; name: string }[]).filter((u) => u.id !== uid);
          if (users.length >= 5) { await reply(l.token, ev.replyToken, [text('รับแจ้งเตือนได้สูงสุด 5 คน ลบคนเดิมออกก่อนในหน้า “ร้านค้า”')]); continue; }
          users.push({ id: uid, name: name || 'ไม่ทราบชื่อ' });
          await db.from('shop_line').update({ notify_users: users, reg_code: null }).eq('shop_id', shopId);
          l.notify_users = users;
          await reply(l.token, ev.replyToken, [text(`✅ ${name || 'คุณ'} จะได้รับแจ้งเตือนออเดอร์ใหม่และสลิปใหม่ของร้าน ${shopName} ที่แชทนี้\n\n💡 อยากเข้าหลังร้าน พิมพ์ “หลังร้าน” ในแชทนี้ได้ทุกเมื่อ\n(ยกเลิกแจ้งเตือนได้โดยพิมพ์ “ยกเลิกรับแจ้งเตือน”)`)]);
          continue;
        }
        if (/^\s*(หลังร้าน|จัดการร้าน|ร้านของฉัน|เข้าระบบร้าน)\s*$/.test(msgText)) {
          const isSeller = ((l.notify_users ?? []) as { id: string }[]).some((u) => u.id === uid);
          if (!isSeller) { await reply(l.token, ev.replyToken, [sellerJoinFlex(shopName)]); continue; }
          const { count } = await db.from('orders').select('id', { count: 'exact', head: true }).eq('shop_id', shopId).in('status', ['slip', 'paid']);
          await reply(l.token, ev.replyToken, [sellerMenuFlex(shopName, count ?? 0)]);
          continue;
        }
        if (/^\s*รับแจ้งเตือน\s*$/.test(msgText)) { await reply(l.token, ev.replyToken, [text('ต้องมีรหัสด้วยค่ะ เปิดเลขาแม่ค้า → เมนู “ร้านค้า” → กด “เพิ่ม” ตรงคนรับแจ้งเตือน แล้วกดปุ่มเขียว ระบบจะพิมพ์รหัสให้เอง')]); continue; }
        if (/^ยกเลิกรับแจ้งเตือน/.test(msgText.trim())) {
          const users = ((l.notify_users ?? []) as { id: string }[]).filter((u) => u.id !== uid);
          await db.from('shop_line').update({ notify_users: users }).eq('shop_id', shopId);
          await reply(l.token, ev.replyToken, [text('ยกเลิกรับแจ้งเตือนแล้วค่ะ')]);
          continue;
        }
        const m = msgText.match(/ออเดอร์\s*#?\s*(\d+)[\s\S]*?รหัส\s*([A-Z0-9]{4})/i);
        if (m) {
          const { data: o } = await db.from('orders').select('*').eq('shop_id', shopId).eq('no', Number(m[1])).eq('confirm_code', m[2].toUpperCase()).maybeSingle();
          if (!o) { await reply(l.token, ev.replyToken, [text('ไม่พบออเดอร์นี้ ลองกดปุ่มจากหน้าออเดอร์อีกครั้งค่ะ')]); continue; }
          if (o.status === 'cancelled') { await reply(l.token, ev.replyToken, [text(`ออเดอร์ #${o.no} ถูกยกเลิกแล้วค่ะ`)]); continue; }
          if (!o.line_user_id) await db.from('orders').update({ line_user_id: uid }).eq('id', o.id);
          if (o.status === 'pending' || o.status === 'slip') await reply(l.token, ev.replyToken, [billFlex(o, shopName)]);
          else await reply(l.token, ev.replyToken, [text(`ออเดอร์ #${o.no} ร้านได้รับเงินแล้วค่ะ จะแจ้งในแชทนี้เมื่อส่งของ`)]);
          continue;
        }
        // customer wants to see the products (rich-menu text or typed) → reply the shop card (reply = free)
        if (shopRow.slug && /^\s*(เลือกสินค้า|ดูสินค้า|สินค้า|สั่งซื้อ|สั่งของ|สั่งสินค้า|ซื้อ|ร้านค้า|หน้าร้าน|เมนู|shop|menu|order)\s*[!?.]*\s*$/i.test(msgText)) {
          await reply(l.token, ev.replyToken, [shopRow.open === false ? text(`ร้าน ${shopName} ปิดรับออเดอร์ชั่วคราว พิมพ์สอบถามในแชทนี้ได้เลยค่ะ`) : shopFlex(shopName, shopRow.slug)]);
          continue;
        }
        continue;
      }

      if (ev.message?.type === 'image') {
        const since = new Date(Date.now() - 7 * 86400_000).toISOString();
        const { data: o } = await db.from('orders').select('*').eq('shop_id', shopId).eq('line_user_id', uid)
          .in('status', ['pending', 'slip']).gte('created_at', since).order('created_at', { ascending: false }).limit(1).maybeSingle();
        if (!o) continue; // a normal photo in the chat
        const c = await lineApi(l.token, `/v2/bot/message/${ev.message.id}/content`);
        if (!c.ok) continue;
        const bytes = new Uint8Array(await c.arrayBuffer());
        if (bytes.length > 6_000_000) continue;
        const path = `${shopId}/${o.id}-${Date.now()}.jpg`;
        const up = await db.storage.from('slips').upload(path, bytes, { contentType: c.headers.get('content-type') ?? 'image/jpeg' });
        if (up.error) continue;
        await db.from('orders').update({ slip_path: path, slip_at: new Date().toISOString(), status: 'slip' }).eq('id', o.id);
        if (o.slip_path) await db.storage.from('slips').remove([o.slip_path]);
        await reply(l.token, ev.replyToken, [text(`✅ ได้รับสลิปออเดอร์ #${o.no} แล้วค่ะ ร้านจะตรวจและแจ้งกลับในแชทนี้`)]);
        await notifySeller(db, o, 'slip');
      }
    }
    return json({ ok: true });
  } catch (_e) {
    return json({ ok: true });
  }
});
