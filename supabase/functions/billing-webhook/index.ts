// Stripe → เลขาแม่ค้า ค่าบริการ. The endpoint is created by `billing` (admin_stripe_key); events are checked with its signing secret.
import { adminClient, json } from '../_shared/common.ts';
import { getSecret, stripe, syncSubPrice, verifyStripeSignature } from '../_shared/billing.ts';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });
  const raw = await req.text();
  const db = adminClient();
  const secret = await getSecret(db, 'stripe_whsec');
  if (!(await verifyStripeSignature(raw, req.headers.get('Stripe-Signature'), secret))) return json({ error: 'bad signature' }, 400);
  try {
    const ev = JSON.parse(raw) as { type: string; data: { object: Obj } };
    const o = ev.data.object;

    if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
      const pid = o.metadata?.payment_id as string | undefined;
      if (pid && (o.payment_status === 'paid' || o.payment_status === 'no_payment_required')) {
        await db.rpc('billing_apply', { p_payment: pid, p_ref: o.id });
        if (o.mode === 'subscription' && o.subscription && o.metadata?.shop_id) {
          await db.from('payments').update({ stripe_sub: o.subscription }).eq('id', pid);
          await db.from('shops').update({ stripe_sub: o.subscription, stripe_sub_status: 'active' }).eq('id', o.metadata.shop_id);
          const key = await getSecret(db, 'stripe_key');
          if (key) await syncSubPrice(db, key, o.metadata.shop_id, o.subscription);
        }
      }
    }

    if (ev.type === 'invoice.paid' && o.billing_reason === 'subscription_cycle') {
      const subId = (o.subscription ?? o.parent?.subscription_details?.subscription) as string | undefined;
      let meta = (o.subscription_details?.metadata ?? o.parent?.subscription_details?.metadata) as Record<string, string> | undefined;
      if (!meta?.shop_id && subId) {
        const key = await getSecret(db, 'stripe_key');
        if (key) meta = (await stripe<{ metadata: Record<string, string> }>(key, 'GET', `/subscriptions/${subId}`)).metadata;
      }
      const { data: shop } = meta?.shop_id ? await db.from('shops').select('id, owner_id').eq('id', meta.shop_id).maybeSingle() : { data: null };
      if (shop) {
        const amount = Number(o.amount_paid ?? 0) / 100;
        const { data: existing } = await db.from('payments').select('id').eq('stripe_ref', o.id).maybeSingle();
        let pid = existing?.id as string | undefined;
        if (!pid) {
          const { data: ins, error } = await db.from('payments').insert({
            shop_id: shop.id, owner_id: shop.owner_id, method: 'auto', months: 1, price: amount, amount, stripe_ref: o.id, stripe_sub: subId ?? null,
          }).select('id').single();
          if (error) throw new Error(error.message);
          pid = ins.id;
        }
        await db.rpc('billing_apply', { p_payment: pid, p_ref: o.id });
        if (subId) {
          await db.from('shops').update({ stripe_sub: subId, stripe_sub_status: 'active' }).eq('id', shop.id);
          const key = await getSecret(db, 'stripe_key');
          if (key) await syncSubPrice(db, key, shop.id, subId);
        }
      }
    }

    if (ev.type === 'invoice.payment_failed') {
      const subId = (o.subscription ?? o.parent?.subscription_details?.subscription) as string | undefined;
      if (subId) await db.from('shops').update({ stripe_sub_status: 'past_due' }).eq('stripe_sub', subId);
    }

    if (ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
      const gone = ev.type === 'customer.subscription.deleted' || o.status === 'canceled';
      const status = gone ? 'canceled' : (o.cancel_at_period_end ? 'canceling' : String(o.status));
      await db.from('shops').update(gone ? { stripe_sub: null, stripe_sub_status: 'canceled' } : { stripe_sub_status: status }).eq('stripe_sub', o.id);
    }

    return json({ received: true });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
