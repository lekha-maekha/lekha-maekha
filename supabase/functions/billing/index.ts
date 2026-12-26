// ค่าบริการเลขาแม่ค้า (เจ้าของร้านที่ล็อกอิน + ผู้ดูแลระบบ).
// Seller: info · free (รับสิทธิ์ใช้ฟรี) · checkout (บัตร ครั้งเดียว / ตัดอัตโนมัติรายเดือน) · confirm · slip (พร้อมเพย์) · cancel_auto
// Admin:  admin_get · admin_save · admin_stripe_key · admin_set_until · admin_reject · admin_ok · admin_slip
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { decodeBase64 } from 'jsr:@std/encoding@1/base64';
import { adminClient, corsHeaders, json } from '../_shared/common.ts';
import {
  type BillingCfg, cleanCfg, getSecret, loadCfg, PLAN_LABEL, PLAN_MONTHS, type PlanKey, planFee, planPrice, round2, promoProblems, promoState,
  setSecret, type ShopPromo, stripe, syncSubPrice,
} from '../_shared/billing.ts';

const APP = Deno.env.get('PUBLIC_APP_URL') || 'https://lekha-maekha.github.io/lekha-maekha/';
const appBase = () => (APP.endsWith('/') ? APP : `${APP}/`);
const WEBHOOK_EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'invoice.paid',
  'invoice.payment_failed', 'customer.subscription.updated', 'customer.subscription.deleted'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'กรุณาเข้าสู่ระบบ' }, 401);
  try {
    const uc = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } }, auth: { persistSession: false },
    });
    const { data: { user } } = await uc.auth.getUser();
    if (!user) return json({ error: 'กรุณาเข้าสู่ระบบใหม่' }, 401);
    const db = adminClient();
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? 'info');
    const cfg = await loadCfg(db);
    const stripeKey = () => getSecret(db, 'stripe_key');

    const { data: shop } = await db.from('shops').select('*').eq('owner_id', user.id).maybeSingle();
    const graceOk = () => shop?.paid_until && Date.parse(shop.paid_until) + cfg.graceDays * 86400_000 >= Date.now();
    const promoNow = () => {
      if (!shop) return null;
      const now = new Date().toISOString();
      return promoState(cfg, shop.created_at, shop.promo as ShopPromo | null, graceOk() ? shop.paid_until : now);
    };
    const planOf = (v: unknown): PlanKey => {
      const k = String(v) as PlanKey;
      if (!PLAN_MONTHS.includes(k) || !(cfg.plans[k] > 0)) throw new Error('แพ็กเกจนี้ยังไม่เปิดให้ชำระ');
      return k;
    };
    const myBilling = async () => (await uc.rpc('my_billing')).data;
    const needShop = () => { if (!shop) throw new Error('ตั้งค่าร้านก่อนนะคะ'); return shop; };

    // ------------------------------------------------------------ seller
    if (action === 'info') {
      const st = promoNow();
      const { data: pays } = shop ? await db.from('payments')
        .select('id, method, months, days, amount, status, period_from, period_to, created_at, paid_at, note')
        .eq('shop_id', shop.id).order('created_at', { ascending: false }).limit(30) : { data: [] };
      const plans = { ...cfg.plans, '1': cfg.plans['1'] > 0 || (st?.active && st.promo.kind === 'price') ? planPrice(cfg, '1', st) : 0 };
      const fees = { '1': planFee(cfg, '1', plans['1']), '6': 0, '12': 0 };
      const { data: gate } = await uc.rpc('admin_gate');
      return json({
        cfg: { enabled: cfg.enabled, plans, normalPlans: cfg.plans, promptpay: cfg.promptpay, promptpayName: cfg.promptpayName,
               bankName: cfg.bankName, bankAccount: cfg.bankAccount, bankAccountName: cfg.bankAccountName, graceDays: cfg.graceDays,
               fees, fee: cfg.fee, normalFee: planFee(cfg, '1', cfg.plans['1']) },
        card: Boolean(await stripeKey()),
        promo: st ? { name: st.promo.name, kind: st.promo.kind, price: st.promo.price, months: st.promo.months, days: st.promo.days,
                      started: st.started, active: st.active, until: st.promo.until ?? null, normal: cfg.plans['1'] } : null,
        me: await myBilling(), payments: pays ?? [], admin: Boolean(gate?.admin),
      });
    }

    if (action === 'free') {
      const s = needShop();
      if (!cfg.enabled) return json({ error: 'ยังไม่เปิดระบบค่าบริการ' }, 400);
      const st = promoNow();
      if (!st || st.started || st.promo.kind !== 'free') return json({ error: 'ร้านนี้ไม่มีสิทธิ์ใช้ฟรีแล้ว' }, 400);
      const { data: pay, error } = await db.from('payments').insert({
        shop_id: s.id, owner_id: user.id, method: 'free', days: Number(st.promo.days), amount: 0, price: 0, promo: st.promo,
        note: st.promo.name,
      }).select('id').single();
      if (error) throw new Error(error.message);
      const { data: r } = await db.rpc('billing_apply', { p_payment: pay.id, p_ref: null });
      return json({ ok: true, until: (r as { until?: string } | null)?.until, me: await myBilling() });
    }

    if (action === 'checkout') {
      const s = needShop();
      if (!cfg.enabled) return json({ error: 'ยังไม่เปิดระบบค่าบริการ' }, 400);
      const key = await stripeKey();
      if (!key) return json({ error: 'ยังไม่เปิดจ่ายด้วยบัตร — ใช้โอนพร้อมเพย์แทนนะคะ' }, 400);
      const months = planOf(body.months);
      const auto = Boolean(body.auto) && months === '1';
      const st = promoNow();
      const price = planPrice(cfg, months, st);
      const amount = round2(price + planFee(cfg, months, price));
      if (amount < 20) return json({ error: 'ยอดจ่ายด้วยบัตรต้องไม่ต่ำกว่า 20 บาท — ใช้โอนพร้อมเพย์แทนนะคะ' }, 400);
      if (auto && s.stripe_sub && ['active', 'trialing', 'past_due'].includes(s.stripe_sub_status ?? '')) {
        return json({ error: 'ร้านนี้ตั้งตัดบัตรอัตโนมัติอยู่แล้ว' }, 400);
      }
      let customer = s.stripe_customer as string | null;
      if (!customer) {
        const c = await stripe<{ id: string }>(key, 'POST', '/customers', { email: user.email, name: s.name, metadata: { shop_id: s.id } });
        customer = c.id;
        await db.from('shops').update({ stripe_customer: customer }).eq('id', s.id);
      }
      const usePromo = months === '1' && st?.active && !st.started && st.promo.kind === 'price';
      const { data: pay, error } = await db.from('payments').insert({
        shop_id: s.id, owner_id: user.id, method: auto ? 'auto' : 'card', months: Number(months), price, amount,
        promo: usePromo ? st!.promo : null,
      }).select('id').single();
      if (error) throw new Error(error.message);
      const meta = { payment_id: pay.id, shop_id: s.id, months };
      const name = `เลขาแม่ค้า ค่าบริการ${PLAN_LABEL[months]} · ${s.name}${auto ? ' (ตัดบัตรอัตโนมัติ)' : ''}`;
      const session = await stripe<{ id: string; url: string }>(key, 'POST', '/checkout/sessions', {
        mode: auto ? 'subscription' : 'payment', customer, locale: 'th', client_reference_id: s.id,
        line_items: [{ quantity: 1, price_data: { currency: 'thb', unit_amount: Math.round(amount * 100), product_data: { name: name.slice(0, 250) },
          ...(auto ? { recurring: { interval: 'month', interval_count: 1 } } : {}) } }],
        metadata: meta,
        ...(auto ? { subscription_data: { metadata: meta } } : { payment_intent_data: { metadata: meta } }),
        success_url: `${appBase()}?cs={CHECKOUT_SESSION_ID}#/billing`,
        cancel_url: `${appBase()}#/billing`,
      });
      await db.from('payments').update({ stripe_ref: session.id }).eq('id', pay.id);
      return json({ url: session.url });
    }

    if (action === 'confirm') {
      const key = await stripeKey();
      const sid = String(body.session ?? '');
      if (!key || !shop || !/^cs_[A-Za-z0-9_]+$/.test(sid)) return json({ me: await myBilling() });
      const s = await stripe<{ id: string; payment_status: string; mode: string; subscription?: string; metadata?: Record<string, string> }>(
        key, 'GET', `/checkout/sessions/${sid}`);
      if (s.metadata?.shop_id !== shop.id) return json({ error: 'ไม่พบรายการชำระเงินนี้' }, 404);
      if (s.payment_status === 'paid' || s.payment_status === 'no_payment_required') {
        await db.rpc('billing_apply', { p_payment: s.metadata!.payment_id, p_ref: s.id });
        if (s.mode === 'subscription' && s.subscription) {
          await db.from('payments').update({ stripe_sub: s.subscription }).eq('id', s.metadata!.payment_id);
          await db.from('shops').update({ stripe_sub: s.subscription, stripe_sub_status: 'active' }).eq('id', shop.id);
          await syncSubPrice(db, key, shop.id, s.subscription);
        }
        return json({ ok: true, me: await myBilling() });
      }
      return json({ ok: false, status: s.payment_status, me: await myBilling() });
    }

    if (action === 'slip') {
      const s = needShop();
      if (!cfg.enabled) return json({ error: 'ยังไม่เปิดระบบค่าบริการ' }, 400);
      if (!cfg.promptpay && !cfg.bankAccount) return json({ error: 'ยังไม่ได้ตั้งบัญชีรับโอน — ติดต่อทีมงาน' }, 400);
      const months = planOf(body.months);
      const img = String(body.image ?? '');
      if (!img || img.length > 7_000_000) return json({ error: 'แนบรูปสลิป (ไม่เกิน 5 MB)' }, 400);
      const since = new Date(Date.now() - 3600_000).toISOString();
      const { count } = await db.from('payments').select('id', { count: 'exact', head: true }).eq('shop_id', s.id).eq('method', 'qr').gte('created_at', since);
      if ((count ?? 0) >= 5) return json({ error: 'แนบสลิปบ่อยเกินไป — ลองใหม่ภายหลัง' }, 429);
      const st = promoNow();
      const price = planPrice(cfg, months, st);
      const amount = round2(price + planFee(cfg, months, price));
      const usePromo = months === '1' && st?.active && !st.started && st.promo.kind === 'price';
      const path = `${s.id}/${Date.now()}.jpg`;
      const up = await db.storage.from('billing-slips').upload(path, decodeBase64(img), { contentType: 'image/jpeg' });
      if (up.error) throw new Error(up.error.message);
      const { data: pay, error } = await db.from('payments').insert({
        shop_id: s.id, owner_id: user.id, method: 'qr', months: Number(months), price, amount, slip_path: path,
        promo: usePromo ? st!.promo : null,
      }).select('id').single();
      if (error) throw new Error(error.message);
      const { data: r } = await db.rpc('billing_apply', { p_payment: pay.id, p_ref: null });
      return json({ ok: true, until: (r as { until?: string } | null)?.until, me: await myBilling() });
    }

    if (action === 'cancel_auto') {
      const s = needShop();
      const key = await stripeKey();
      if (!key || !s.stripe_sub) return json({ error: 'ร้านนี้ไม่ได้ตั้งตัดบัตรอัตโนมัติไว้' }, 400);
      await stripe(key, 'POST', `/subscriptions/${s.stripe_sub}`, { cancel_at_period_end: true });
      await db.from('shops').update({ stripe_sub_status: 'canceling' }).eq('id', s.id);
      return json({ ok: true, me: await myBilling() });
    }

    // ------------------------------------------------------------ admin
    const { data: isAdmin } = await uc.rpc('is_platform_admin');
    if (!isAdmin) return json({ error: 'เฉพาะผู้ดูแลระบบที่ยืนยันรหัส 6 หลักแล้ว' }, 403);

    if (action === 'admin_get') {
      const [{ data: shops, error: se }, { data: pays }, { data: info }] = await Promise.all([
        uc.rpc('admin_shops'),
        db.from('payments').select('*, shops(name)').order('created_at', { ascending: false }).limit(300),
        db.from('platform_settings').select('value').eq('key', 'billing_stripe').maybeSingle(),
      ]);
      if (se) throw new Error(se.message);
      return json({ cfg, stripe: { connected: Boolean(await stripeKey()), ...(info?.value ?? {}) }, shops: shops ?? [], payments: pays ?? [] });
    }

    if (action === 'admin_save') {
      const next: BillingCfg = cleanCfg(body.cfg, cfg);
      if (next.enabled && !PLAN_MONTHS.some((k) => next.plans[k] > 0)) return json({ error: 'ใส่ราคาอย่างน้อย 1 แพ็กเกจก่อนเปิดเก็บเงิน' }, 400);
      if (next.enabled && !next.promptpay && !next.bankAccount && !(await stripeKey())) return json({ error: 'ใส่พร้อมเพย์ / เลขบัญชี หรือเชื่อม Stripe ก่อนเปิดเก็บเงิน' }, 400);
      const bad = promoProblems(next.promos);
      if (bad.length) return json({ error: bad[0] }, 400);
      if (next.promos.some((p) => p.kind === 'price') && !(next.plans['1'] > 0)) return json({ error: 'โปรลดราคาใช้กับแพ็กรายเดือน — ใส่ราคารายเดือนก่อน' }, 400);
      const { error } = await db.from('platform_settings').upsert({ key: 'billing', value: next, updated_at: new Date().toISOString(), updated_by: user.id });
      if (error) throw new Error(error.message);
      return json({ ok: true, cfg: next });
    }

    if (action === 'admin_stripe_key') {
      const key = String(body.key ?? '').trim();
      const oldKey = await stripeKey();
      const oldWh = await getSecret(db, 'stripe_wh_id');
      if (!key) {
        if (oldKey && oldWh) await stripe(oldKey, 'DELETE', `/webhook_endpoints/${oldWh}`).catch(() => undefined);
        await setSecret(db, 'stripe_key', null); await setSecret(db, 'stripe_whsec', null); await setSecret(db, 'stripe_wh_id', null);
        await db.from('platform_settings').delete().eq('key', 'billing_stripe');
        return json({ ok: true, stripe: { connected: false } });
      }
      if (!/^(sk|rk)_(live|test)_[A-Za-z0-9]+$/.test(key)) return json({ error: 'ต้องเป็น Secret key ที่ขึ้นต้นด้วย sk_live_ หรือ sk_test_' }, 400);
      const acct = await stripe<{ id: string; email?: string; settings?: { dashboard?: { display_name?: string } }; business_profile?: { name?: string } }>(key, 'GET', '/account')
        .catch(() => { throw new Error('Secret key ใช้ไม่ได้ — คัดลอกจาก Stripe → Developers → API keys อีกครั้ง'); });
      if (oldKey && oldWh) await stripe(oldKey, 'DELETE', `/webhook_endpoints/${oldWh}`).catch(() => undefined);
      const wh = await stripe<{ id: string; secret: string }>(key, 'POST', '/webhook_endpoints', {
        url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/billing-webhook`, enabled_events: WEBHOOK_EVENTS, description: 'เลขาแม่ค้า ค่าบริการ',
      }).catch((e) => { throw new Error(`เชื่อม Stripe ไม่สำเร็จ: ${(e as Error).message}`); });
      await setSecret(db, 'stripe_key', key); await setSecret(db, 'stripe_whsec', wh.secret); await setSecret(db, 'stripe_wh_id', wh.id);
      const info = { account: acct.settings?.dashboard?.display_name || acct.business_profile?.name || acct.id, email: acct.email ?? '',
                     live: key.includes('_live_'), at: new Date().toISOString() };
      await db.from('platform_settings').upsert({ key: 'billing_stripe', value: info, updated_at: new Date().toISOString(), updated_by: user.id });
      return json({ ok: true, stripe: { connected: true, ...info } });
    }

    if (action === 'admin_set_until') {
      const sid = String(body.shop_id ?? '');
      const until = Date.parse(String(body.until ?? ''));
      if (!/^[0-9a-f-]{36}$/i.test(sid) || !Number.isFinite(until)) return json({ error: 'ข้อมูลไม่ครบ' }, 400);
      const { data: s } = await db.from('shops').select('id, owner_id').eq('id', sid).maybeSingle();
      if (!s) return json({ error: 'ไม่พบร้าน' }, 404);
      const iso = new Date(until).toISOString();
      await db.from('payments').insert({ shop_id: sid, owner_id: s.owner_id, method: 'admin', status: 'paid', period_to: iso,
        paid_at: new Date().toISOString(), reviewed_at: new Date().toISOString(), note: String(body.note ?? '').slice(0, 300) || 'ผู้ดูแลกำหนดวันใช้งานเอง' });
      await db.from('shops').update({ paid_until: iso }).eq('id', sid);
      return json({ ok: true });
    }

    if (action === 'admin_reject') {
      const { data, error } = await db.rpc('billing_reject', { p_payment: String(body.id ?? ''), p_note: String(body.note ?? '') });
      if (error) throw new Error(error.message);
      return json(data);
    }

    if (action === 'admin_ok') {
      await db.from('payments').update({ reviewed_at: new Date().toISOString() }).eq('id', String(body.id ?? '')).eq('status', 'paid');
      return json({ ok: true });
    }

    if (action === 'admin_slip') {
      const { data: p } = await db.from('payments').select('slip_path').eq('id', String(body.id ?? '')).maybeSingle();
      if (!p?.slip_path) return json({ error: 'ไม่มีรูปสลิป' }, 404);
      const { data, error } = await db.storage.from('billing-slips').createSignedUrl(p.slip_path, 600);
      if (error) throw new Error(error.message);
      return json({ url: data.signedUrl });
    }

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
