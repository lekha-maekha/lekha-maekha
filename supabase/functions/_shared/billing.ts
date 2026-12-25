// ค่าบริการเลขาแม่ค้า: settings, promos, price, Stripe REST helpers, webhook signature.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.46.1';

export type PlanKey = '1' | '6' | '12';
export const PLAN_MONTHS: PlanKey[] = ['1', '6', '12'];
export const PLAN_LABEL: Record<PlanKey, string> = { '1': 'รายเดือน', '6': '6 เดือน', '12': '1 ปี' };

/** A sign-up promo round, by the shop's creation date (Bangkok, inclusive).
 *  kind 'price': the monthly plan costs `price` for the first `months` paid months.
 *  kind 'free':  the shop may claim `days` free days once. */
export interface Promo { id: string; name: string; from: string; to: string; kind: 'price' | 'free'; price: number; months: number; days: number }
export interface ShopPromo extends Partial<Promo> { start?: string; until?: string }

export interface BillingCfg {
  enabled: boolean;
  plans: Record<PlanKey, number>;
  promos: Promo[];
  promptpay: string;
  promptpayName: string;
  bankName: string;
  bankAccount: string;
  bankAccountName: string;
  graceDays: number;
  remindDays: number;
  /** ค่าธรรมเนียม: เก็บเฉพาะแพ็กรายเดือน ทุกครั้งที่จ่าย (6 เดือน / 1 ปี ฟรีค่าธรรมเนียม) */
  fee: Fee;
}
export interface Fee { type: 'baht' | 'pct'; value: number }

export const DEFAULT_CFG: BillingCfg = {
  enabled: false, plans: { '1': 0, '6': 0, '12': 0 }, promos: [], promptpay: '', promptpayName: '',
  bankName: '', bankAccount: '', bankAccountName: '', graceDays: 1, remindDays: 3,
  fee: { type: 'baht', value: 0 },
};

const num = (v: unknown, min: number, max: number, def: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function cleanPromos(v: unknown): Promo[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 30).map((p, i) => {
    const o = (p ?? {}) as Partial<Promo>;
    const kind = o.kind === 'free' ? 'free' : 'price';
    return {
      id: /^[A-Za-z0-9_-]{1,40}$/.test(String(o.id ?? '')) ? String(o.id) : `p${Date.now().toString(36)}${i}`,
      name: String(o.name ?? '').trim().slice(0, 60) || 'โปรโมชันสมัครใหม่',
      from: DAY.test(String(o.from ?? '')) ? String(o.from) : '',
      to: DAY.test(String(o.to ?? '')) ? String(o.to) : '',
      kind,
      price: kind === 'price' ? round2(num(o.price, 0, 1e6, 0)) : 0,
      months: kind === 'price' ? Math.round(num(o.months, 0, 36, 0)) : 0,
      days: kind === 'free' ? Math.round(num(o.days, 0, 365, 0)) : 0,
    } as Promo;
  }).filter((p) => p.from && p.to && p.from <= p.to && (p.kind === 'free' ? p.days > 0 : p.price > 0 && p.months > 0));
}

export function cleanCfg(v: Partial<BillingCfg> | null | undefined, base: BillingCfg = DEFAULT_CFG): BillingCfg {
  const x = { ...base, ...(v ?? {}) };
  const plans = { ...base.plans, ...(x.plans ?? {}) } as Record<PlanKey, number>;
  const pp = String(x.promptpay ?? '').replace(/[^0-9]/g, '');
  const ba = String(x.bankAccount ?? '').replace(/[^0-9]/g, '');
  return {
    enabled: Boolean(x.enabled),
    plans: { '1': round2(num(plans['1'], 0, 1e6, 0)), '6': round2(num(plans['6'], 0, 1e6, 0)), '12': round2(num(plans['12'], 0, 1e6, 0)) },
    promos: cleanPromos(x.promos),
    promptpay: [10, 13].includes(pp.length) ? pp : '',
    promptpayName: String(x.promptpayName ?? '').trim().slice(0, 80),
    bankName: String(x.bankName ?? '').trim().slice(0, 60),
    bankAccount: ba.length >= 10 && ba.length <= 15 ? ba : '',
    bankAccountName: String(x.bankAccountName ?? '').trim().slice(0, 80),
    graceDays: Math.round(num(x.graceDays, 0, 30, 1)),
    remindDays: Math.round(num(x.remindDays, 0, 30, 3)),
    fee: cleanFee(x.fee),
  };
}

export function cleanFee(v: unknown): Fee {
  const o = (v ?? {}) as Partial<Fee>;
  const type = o.type === 'pct' ? 'pct' : 'baht';
  return { type, value: round2(num(o.value, 0, type === 'pct' ? 100 : 1e5, 0)) };
}

/** ค่าธรรมเนียมของยอดนี้: รายเดือนเท่านั้น (รวมราคาโปรรายเดือน) */
export const planFee = (cfg: BillingCfg, months: PlanKey, price: number) =>
  months !== '1' || !(cfg.fee.value > 0) || !(price > 0) ? 0
    : round2(cfg.fee.type === 'pct' ? price * cfg.fee.value / 100 : cfg.fee.value);

export function promoProblems(promos: Promo[]): string[] {
  const s = [...promos].sort((a, b) => a.from.localeCompare(b.from));
  const out: string[] = [];
  for (let i = 1; i < s.length; i++) if (s[i].from <= s[i - 1].to) out.push(`ช่วงวันของ "${s[i - 1].name}" กับ "${s[i].name}" ซ้อนกัน`);
  return out;
}

export const bkkDay = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);

export interface PromoState { promo: ShopPromo; started: boolean; active: boolean }
/** Promo for a shop. snap = shop.promo (set at its first promo payment). base = start of the next paid period. */
export function promoState(cfg: BillingCfg, createdAt: string, snap: ShopPromo | null | undefined, base: string): PromoState | null {
  if (snap?.until) {
    return { promo: snap, started: true, active: snap.kind !== 'free' && Date.parse(base) < Date.parse(snap.until) };
  }
  const d = bkkDay(createdAt);
  const p = cfg.promos.find((x) => x.from <= d && d <= x.to);
  return p ? { promo: p, started: false, active: true } : null;
}

export const planPrice = (cfg: BillingCfg, months: PlanKey, st: PromoState | null) =>
  months === '1' && st?.active && st.promo.kind === 'price' ? Number(st.promo.price) : round2(cfg.plans[months] ?? 0);

export async function loadCfg(db: SupabaseClient): Promise<BillingCfg> {
  const { data } = await db.from('platform_settings').select('value').eq('key', 'billing').maybeSingle();
  return cleanCfg(data?.value as Partial<BillingCfg> | null);
}

export async function getSecret(db: SupabaseClient, key: string): Promise<string> {
  const { data } = await db.from('platform_secrets').select('value').eq('key', key).maybeSingle();
  return (data?.value as string | undefined) ?? '';
}
export async function setSecret(db: SupabaseClient, key: string, value: string | null) {
  if (!value) { await db.from('platform_secrets').delete().eq('key', key); return; }
  const { error } = await db.from('platform_secrets').upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------- Stripe
type Form = Record<string, unknown>;
export function formEncode(obj: Form, prefix = '', out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => {
      if (item !== null && typeof item === 'object') formEncode(item as Form, `${key}[${i}]`, out);
      else out.append(`${key}[${i}]`, String(item));
    });
    else if (typeof v === 'object') formEncode(v as Form, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export async function stripe<T = Record<string, unknown>>(key: string, method: 'GET' | 'POST' | 'DELETE', path: string, params?: Form): Promise<T> {
  const body = params && method !== 'GET' ? formEncode(params) : undefined;
  const qs = params && method === 'GET' ? `?${formEncode(params)}` : '';
  const res = await fetch(`https://api.stripe.com/v1${path}${qs}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Stripe: ${(json as { error?: { message?: string } }).error?.message ?? res.status}`);
  return json as T;
}

export async function verifyStripeSignature(payload: string, header: string | null, secret: string, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = header.split(',').map((p) => p.split('=') as [string, string]);
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !sigs.length || Math.abs(nowSec - t) > toleranceSec) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  return sigs.some((s) => {
    if (s.length !== hex.length) return false;
    let diff = 0;
    for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ s.charCodeAt(i);
    return diff === 0;
  });
}

/** Auto-renew with a promo price: once the promo months are used, switch the subscription to the normal monthly price. */
export async function syncSubPrice(db: SupabaseClient, key: string, shopId: string, subId: string) {
  try {
    const { data: s } = await db.from('shops').select('promo, paid_until, created_at').eq('id', shopId).maybeSingle();
    if (!s?.paid_until) return;
    const cfg = await loadCfg(db);
    const st = promoState(cfg, s.created_at, s.promo as ShopPromo | null, String(s.paid_until));
    const base = planPrice(cfg, '1', st);
    const want = Math.round((base + planFee(cfg, '1', base)) * 100);
    if (want < 2000) return;
    const sub = await stripe<{ items: { data: { id: string; price: { unit_amount: number; product: string; recurring?: { interval: string; interval_count: number } } }[] } }>(
      key, 'GET', `/subscriptions/${subId}`);
    const it = sub.items?.data?.[0];
    if (!it || it.price.recurring?.interval !== 'month' || it.price.recurring.interval_count !== 1 || it.price.unit_amount === want) return;
    await stripe(key, 'POST', `/subscriptions/${subId}`, {
      items: [{ id: it.id, price_data: { currency: 'thb', product: it.price.product, unit_amount: want, recurring: { interval: 'month', interval_count: 1 } } }],
      proration_behavior: 'none',
    });
  } catch (e) { console.error('syncSubPrice', e); }
}
