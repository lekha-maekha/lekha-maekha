// LINE Messaging API helpers + the Flex cards that เลขาแม่ค้า sends from the shop's own OA.
export type Msg = Record<string, unknown>;
export const APP_URL = Deno.env.get('PUBLIC_APP_URL') ?? 'https://lekha-maekha.github.io/lekha-maekha/';
export const orderLink = (id: string, token: string) => `${APP_URL}#/o/${id}/${token}`;

export async function lineApi(token: string, path: string, method = 'GET', body?: unknown) {
  const host = path.startsWith('/v2/bot/message/') && path.endsWith('/content') ? 'https://api-data.line.me' : 'https://api.line.me';
  const res = await fetch(host + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res;
}
export async function reply(token: string, replyToken: string, messages: Msg[]) {
  if (!replyToken) return false;
  const r = await lineApi(token, '/v2/bot/message/reply', 'POST', { replyToken, messages: messages.slice(0, 5) });
  return r.ok;
}
export async function push(token: string, to: string, messages: Msg[]) {
  const r = await lineApi(token, '/v2/bot/message/push', 'POST', { to, messages: messages.slice(0, 5) });
  return r.ok ? '' : `${r.status} ${(await r.text()).slice(0, 160)}`;
}
export const text = (t: string): Msg => ({ type: 'text', text: t.slice(0, 4900) });

const nf = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });
export const baht = (n: number | string) => `฿${nf.format(Number(n))}`;
// สีเดียวกับหน้าเว็บ: Aqua Splash (#87CCD0) ตัวหนังสือฟ้าเขียวเข้ม, ชมพูสำหรับเรื่องที่ต้องทำ
const BLUE = '#1a7f88', INK = '#0b4f55', MUTED = '#4e6e72', GREEN = 'aqua', ORANGE = 'pink';
const HEAD: Record<string, { g: [string, string, string]; title: string; sub: string }> = {
  aqua: { g: ['#f0fbfb', '#c2e7ea', '#87ccd0'], title: '#0b4f55', sub: '#1a7f88' },
  pink: { g: ['#fff5f8', '#ffd3e0', '#ff9bb8'], title: '#7a0d38', sub: '#b0124f' },
};
const ACCENT: Record<string, string> = { aqua: '#1a7f88', pink: '#d6336c' };

interface OrderLike {
  id: string; token: string; no: number; items: { name: string; qty: number; amount: number }[];
  subtotal: number; ship_fee: number; total: number; delivery: string; customer_name: string;
  has_phone?: boolean; has_address?: boolean; tracking?: string | null; status?: string; note?: string | null;
}
const row = (l: string, r: string, opt: { bold?: boolean; color?: string } = {}): Msg => ({
  type: 'box', layout: 'horizontal', contents: [
    { type: 'text', text: l, size: 'sm', color: opt.color ?? INK, flex: 5, wrap: true, weight: opt.bold ? 'bold' : 'regular' },
    { type: 'text', text: r, size: 'sm', color: opt.color ?? INK, flex: 3, align: 'end', weight: opt.bold ? 'bold' : 'regular' },
  ],
});
const head = (title: string, sub: string, tone = 'aqua'): Msg => {
  const h = HEAD[tone] ?? HEAD.aqua;
  return {
    type: 'box', layout: 'vertical', paddingAll: '16px',
    background: { type: 'linearGradient', angle: '135deg', startColor: h.g[0], centerColor: h.g[1], endColor: h.g[2] },
    contents: [
      { type: 'text', text: title, color: h.title, weight: 'bold', size: 'lg', wrap: true },
      { type: 'text', text: sub, color: h.sub, size: 'xs', margin: 'xs', wrap: true },
    ],
  };
};
const btn = (label: string, uri: string, primary = true): Msg => ({
  type: 'button', style: primary ? 'primary' : 'secondary', color: primary ? BLUE : '#d9f0f1', height: 'sm',
  action: { type: 'uri', label: label.slice(0, 40), uri },
});
function itemsBox(o: OrderLike): Msg[] {
  const rows: Msg[] = o.items.slice(0, 12).map((i) => row(`${i.name} ×${i.qty}`, baht(i.amount)));
  if (o.items.length > 12) rows.push({ type: 'text', text: `และอีก ${o.items.length - 12} รายการ`, size: 'xs', color: MUTED });
  if (Number(o.ship_fee) > 0) rows.push(row('ค่าส่ง', baht(o.ship_fee), { color: MUTED }));
  rows.push({ type: 'separator', margin: 'md' });
  rows.push({ ...row('ยอดที่ต้องชำระ', baht(o.total), { bold: true }), margin: 'md' } as Msg);
  return rows;
}

/** Bill sent to the customer in the shop's chat: items, total, pay button, "send the slip here". */
export function billFlex(o: OrderLike, shopName: string): Msg {
  const url = orderLink(o.id, o.token);
  const needInfo = !o.has_phone || (o.delivery === 'ship' && !o.has_address);
  return {
    type: 'flex', altText: `บิลออเดอร์ #${o.no} จาก ${shopName} ยอด ${baht(o.total)}`,
    contents: {
      type: 'bubble', size: 'kilo',
      header: head(`🧾 บิลออเดอร์ #${o.no}`, shopName),
      body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        ...itemsBox(o),
        { type: 'box', layout: 'vertical', margin: 'lg', backgroundColor: '#e8f6f7', cornerRadius: '8px', paddingAll: '10px', contents: [
          { type: 'text', text: needInfo ? '1) กดปุ่มด้านล่าง กรอกชื่อ เบอร์ ที่อยู่\n2) สแกน QR จ่ายเงิน\n3) ส่งรูปสลิปในแชทนี้ได้เลย' : '1) กดปุ่มด้านล่างเพื่อสแกน QR จ่ายเงิน\n2) ส่งรูปสลิปในแชทนี้ได้เลย', size: 'xs', color: BLUE, wrap: true },
        ] },
      ] },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [btn(needInfo ? 'กรอกที่อยู่ & จ่ายเงิน' : 'สแกน QR จ่ายเงิน', url)] },
    },
  };
}

/** Status update to the customer (paid / shipped / cancelled). */
export function statusFlex(o: OrderLike, shopName: string): Msg | null {
  const url = orderLink(o.id, o.token);
  if (o.status === 'paid') return {
    type: 'flex', altText: `✅ ${shopName} ได้รับเงินออเดอร์ #${o.no} แล้ว`,
    contents: { type: 'bubble', size: 'kilo', header: head('✅ ได้รับเงินแล้ว', `ออเดอร์ #${o.no} · ${shopName}`, GREEN),
      body: { type: 'box', layout: 'vertical', contents: [{ type: 'text', text: `ยอด ${baht(o.total)} · ร้านกำลังเตรียม${o.delivery === 'ship' ? 'ส่งของ' : 'ของให้มารับ'}`, size: 'sm', wrap: true }] },
      footer: { type: 'box', layout: 'vertical', contents: [btn('ดูออเดอร์', url, false)] } },
  };
  if (o.status === 'shipped') return {
    type: 'flex', altText: `🚚 ${shopName} ส่งของออเดอร์ #${o.no} แล้ว${o.tracking ? ` เลขพัสดุ ${o.tracking}` : ''}`,
    contents: { type: 'bubble', size: 'kilo', header: head(o.delivery === 'ship' ? '🚚 ส่งของแล้ว' : '🎉 รับของเรียบร้อย', `ออเดอร์ #${o.no} · ${shopName}`, GREEN),
      body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        ...(o.tracking ? [{ type: 'text', text: 'เลขพัสดุ', size: 'xs', color: MUTED }, { type: 'text', text: o.tracking, size: 'xl', weight: 'bold', wrap: true }] : [{ type: 'text', text: 'ขอบคุณที่อุดหนุนนะคะ 🙏', size: 'sm' }]),
      ] },
      footer: { type: 'box', layout: 'vertical', contents: [btn('ดูออเดอร์', url, false)] } },
  };
  if (o.status === 'cancelled') return text(`ออเดอร์ #${o.no} ของร้าน ${shopName} ถูกยกเลิกแล้ว ถ้าสงสัยพิมพ์สอบถามในแชทนี้ได้เลยค่ะ`);
  return null;
}

/** Alert to the seller's own LINE (new order / new slip). */
export function sellerFlex(o: OrderLike, kind: 'new' | 'slip', shopName: string): Msg {
  const url = `${APP_URL}#/orders`;
  const title = kind === 'slip' ? `🧾 สลิปใหม่ · ออเดอร์ #${o.no}` : `🛒 ออเดอร์ใหม่ #${o.no}`;
  return {
    type: 'flex', altText: `${title} ${o.customer_name} ${baht(o.total)}`,
    contents: { type: 'bubble', size: 'kilo', header: head(title, shopName, kind === 'slip' ? ORANGE : 'aqua'),
      body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        { type: 'text', text: o.customer_name, weight: 'bold', size: 'md', wrap: true },
        ...itemsBox(o),
        { type: 'text', text: kind === 'slip' ? 'ตรวจสลิป แล้วกดยืนยันรับเงินในระบบ' : 'รอลูกค้าโอนเงิน', size: 'xs', color: MUTED, margin: 'md', wrap: true },
      ] },
      footer: { type: 'box', layout: 'vertical', contents: [btn(kind === 'slip' ? 'ตรวจสลิป' : 'ดูออเดอร์', url)] } },
  };
}

/** Reply when a customer asks to see the products (e.g. the rich-menu "เลือกสินค้า" text). */
export function shopFlex(shopName: string, slug: string, logo?: string | null): Msg {
  const url = `${APP_URL}#/s/${slug}`;
  return {
    type: 'flex', altText: `🛍️ เลือกสินค้าร้าน ${shopName}`,
    contents: {
      type: 'bubble', size: 'kilo',
      header: head(`🛍️ ${shopName}`, 'กดปุ่มด้านล่างเพื่อเลือกสินค้าและสั่งซื้อ'),
      body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        { type: 'text', text: '1) เลือกสินค้าใส่ตะกร้า\n2) กรอกที่อยู่ แล้วยืนยันสั่งซื้อ\n3) กด “ส่งออเดอร์เข้าแชท” รับบิลในแชทนี้\n4) โอนเงิน แล้วส่งรูปสลิปในแชทนี้ได้เลย', size: 'sm', color: MUTED, wrap: true },
      ] },
      footer: { type: 'box', layout: 'vertical', contents: [btn('เลือกสินค้า / สั่งซื้อ', url)] },
    },
  };
}

/** Seller's shortcut in their own OA chat ("หลังร้าน"): open the seller app. */
export function sellerMenuFlex(shopName: string, waiting: number): Msg {
  return {
    type: 'flex', altText: `หลังร้าน ${shopName}`,
    contents: {
      type: 'bubble', size: 'kilo',
      header: head('🏪 หลังร้าน', shopName),
      body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        { type: 'text', text: waiting > 0 ? `มีออเดอร์ที่ต้องทำ ${waiting} รายการ` : 'ไม่มีออเดอร์ค้าง', weight: 'bold', size: 'md', color: waiting > 0 ? ACCENT.pink : ACCENT.aqua },
        { type: 'text', text: 'เปิดครั้งแรกต้องเข้าสู่ระบบ ครั้งต่อไปเข้าได้เลย', size: 'xs', color: MUTED, wrap: true },
      ] },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        btn('ดูออเดอร์ / ตรวจสลิป', `${APP_URL}#/orders`),
        btn('ยอดขายวันนี้', `${APP_URL}#/`, false),
      ] },
    },
  };
}

/** Someone not registered typed "หลังร้าน": show how to become an alert recipient, with a button. */
export function sellerJoinFlex(shopName: string): Msg {
  return {
    type: 'flex', altText: 'ลงทะเบียนรับแจ้งเตือนก่อนเข้าหลังร้าน',
    contents: {
      type: 'bubble', size: 'kilo',
      header: head('🔒 สำหรับเจ้าของร้าน', shopName, ORANGE),
      body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        { type: 'text', text: 'ลงทะเบียนรับแจ้งเตือนก่อน (ทำครั้งเดียว)', weight: 'bold', size: 'sm', wrap: true },
        { type: 'text', text: '1) กดปุ่มด้านล่าง แล้วเข้าสู่ระบบ\n2) กด “เพิ่ม” ตรงคนรับแจ้งเตือน\n3) พิมพ์ “รับแจ้งเตือน” ตามด้วยรหัสที่เห็น ส่งในแชทนี้\n4) พิมพ์ “หลังร้าน” อีกครั้ง', size: 'sm', color: MUTED, wrap: true },
      ] },
      footer: { type: 'box', layout: 'vertical', contents: [btn('เปิดหน้าตั้งค่าแจ้งเตือน', `${APP_URL}#/shop`)] },
    },
  };
}
