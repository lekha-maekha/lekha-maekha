// สมัครบัญชีแม่ค้า: อีเมล + รหัสผ่าน ใช้ได้ทันที (ไม่ต้องกดยืนยันอีเมล)
import { adminClient, corsHeaders, json } from '../_shared/common.ts';

import { pwProblem } from '../../../src/lib/password.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const hits = new Map<string, number[]>();

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'x';
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000);
    if (recent.length >= 10) return json({ error: 'สมัครถี่เกินไป กรุณาลองใหม่ภายหลัง' }, 429);
    hits.set(ip, [...recent, now]);

    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    if (!EMAIL_RE.test(email) || email.length > 120) return json({ error: 'อีเมลไม่ถูกต้อง' }, 400);
    const weak = pwProblem(password, email);
    if (weak) return json({ error: weak }, 400);

    const { error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) {
        return json({ error: 'อีเมลนี้สมัครไว้แล้ว — กด “เข้าสู่ระบบ” แทน' }, 409);
      }
      return json({ error: 'สมัครไม่สำเร็จ ลองใหม่อีกครั้ง' }, 400);
    }
    return json({ ok: true });
  } catch (_e) {
    return json({ error: 'สมัครไม่สำเร็จ ลองใหม่อีกครั้ง' }, 500);
  }
});
