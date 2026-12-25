import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { callAuthFn, errText } from '../lib/supabase';
import { baht, thDate } from '../lib/format';
import { promptPayPayload } from '../lib/promptpay';
import { blobToBase64, shrinkImage } from '../lib/image';
import type { MyBilling } from '../lib/types';
import { Icon, QrImg, Spinner, ask, copyText, toast, withBusy } from '../components/ui';

type PlanKey = '1' | '6' | '12';
const PLAN: Record<PlanKey, string> = { '1': 'รายเดือน', '6': '6 เดือน', '12': '1 ปี' };
const METHOD: Record<string, string> = { qr: 'โอนพร้อมเพย์', card: 'บัตรเครดิต', auto: 'บัตร (ตัดอัตโนมัติ)', admin: 'ทีมงานกำหนดให้', free: 'สิทธิ์ใช้ฟรี' };

export interface BillInfo {
  cfg: { enabled: boolean; plans: Record<PlanKey, number>; normalPlans: Record<PlanKey, number>; promptpay: string; promptpayName: string;
         bankName: string; bankAccount: string; bankAccountName: string; graceDays: number;
         fees?: Record<PlanKey, number>; normalFee?: number };
  card: boolean;
  promo: { name: string; kind: 'price' | 'free'; price: number; months: number; days: number; started: boolean; active: boolean; until: string | null; normal: number } | null;
  me: MyBilling | null;
  payments: { id: string; method: string; months: number; days: number; amount: number; status: string; period_to: string | null; created_at: string; note: string | null }[];
  admin: boolean;
}

export function stateText(me: MyBilling | null): { tone: 'ok' | 'warn' | 'bad' | 'info'; title: string; sub: string } {
  if (!me || me.state === 'off') return { tone: 'info', title: 'ยังไม่เริ่มเก็บค่าบริการ', sub: 'ใช้งานได้ตามปกติ' };
  if (me.state === 'unpaid') return { tone: 'warn', title: 'ร้านยังไม่เปิดรับออเดอร์', sub: 'ชำระค่าบริการ แล้วลูกค้าจะสั่งซื้อได้ทันที' };
  if (me.state === 'blocked') return { tone: 'bad', title: 'หมดอายุแล้ว — ปิดรับออเดอร์', sub: `หมดเมื่อ ${thDate(me.until!)} ต่ออายุแล้วเปิดรับออเดอร์ได้ทันที ข้อมูลร้านยังอยู่ครบ` };
  if (me.state === 'grace') return { tone: 'bad', title: 'หมดอายุแล้ว — ต่ออายุด่วน', sub: `ร้านจะปิดรับออเดอร์ ${thDate(me.grace_until!, true)} น.` };
  if (me.state === 'soon') return { tone: 'warn', title: `ใกล้หมดอายุ (${thDate(me.until!)})`, sub: me.auto ? 'ระบบจะตัดบัตรให้อัตโนมัติ' : 'ต่ออายุล่วงหน้าได้ วันจะต่อจากวันหมดอายุเดิม' };
  return { tone: 'ok', title: `ใช้งานได้ถึง ${thDate(me.until!)}`, sub: me.auto ? 'ตั้งตัดบัตรอัตโนมัติทุกเดือนแล้ว' : 'ต่ออายุล่วงหน้าได้ วันจะต่อจากวันหมดอายุเดิม' };
}

export default function Billing() {
  const [d, setD] = useState<BillInfo | null>(null);
  const [plan, setPlan] = useState<PlanKey | null>(null);
  const [way, setWay] = useState<'qr' | 'card'>('qr');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try { setD(await callAuthFn<BillInfo>('billing', { action: 'info' })); } catch (e) { toast(errText(e), true); }
  }, []);

  useEffect(() => {
    // back from Stripe: ?cs=<session>
    const cs = new URLSearchParams(location.search).get('cs');
    if (cs) {
      history.replaceState(null, '', location.pathname + location.hash);
      withBusy('กำลังตรวจการชำระเงิน…', () => callAuthFn<{ ok?: boolean }>('billing', { action: 'confirm', session: cs }))
        .then((r) => toast(r.ok ? '✓ ชำระเงินเรียบร้อย ร้านเปิดรับออเดอร์ได้แล้ว' : 'ยังไม่ได้รับเงิน ถ้าตัดเงินแล้ว รอสักครู่แล้วเปิดหน้านี้ใหม่', !r.ok))
        .catch((e) => toast(errText(e), true)).finally(load);
    } else load();
  }, [load]);

  useEffect(() => {
    if (!d || plan) return;
    const first = (['1', '6', '12'] as PlanKey[]).find((k) => d.cfg.plans[k] > 0);
    if (first) setPlan(first);
    if (!d.cfg.promptpay && !d.cfg.bankAccount && d.card) setWay('card');
  }, [d, plan]);

  if (!d) return <Spinner text="กำลังโหลดค่าบริการ…" />;
  const st = stateText(d.me);
  const plans = (['1', '6', '12'] as PlanKey[]).filter((k) => d.cfg.plans[k] > 0);
  const feeOf = (k: PlanKey) => d.cfg.fees?.[k] ?? 0;
  const anyFee = feeOf('1') > 0;
  const fee = plan ? feeOf(plan) : 0;
  const price = plan ? Math.round((d.cfg.plans[plan] + fee) * 100) / 100 : 0;
  const hasQr = Boolean(d.cfg.promptpay || d.cfg.bankAccount);
  const freePromo = d.promo && !d.promo.started && d.promo.kind === 'free' ? d.promo : null;
  const pricePromo = d.promo && d.promo.active && d.promo.kind === 'price' ? d.promo : null;

  async function claimFree() {
    if (!(await ask({ title: `รับสิทธิ์ใช้ฟรี ${freePromo!.days} วัน?`, text: 'รับได้ครั้งเดียว ร้านจะเปิดรับออเดอร์ได้ทันที', ok: 'รับสิทธิ์' }))) return;
    try {
      await withBusy('กำลังเปิดใช้งาน…', () => callAuthFn('billing', { action: 'free' }));
      toast('✓ เปิดใช้งานฟรีแล้ว ร้านรับออเดอร์ได้เลย');
      load();
    } catch (e) { toast(errText(e), true); }
  }

  async function payCard(auto: boolean) {
    try {
      const r = await withBusy('กำลังเปิดหน้าชำระด้วยบัตร…', () => callAuthFn<{ url: string }>('billing', { action: 'checkout', months: plan, auto }));
      location.href = r.url;
    } catch (e) { toast(errText(e), true); }
  }

  async function sendSlip(file?: File) {
    if (!file || !plan) return;
    try {
      await withBusy('กำลังส่งสลิป…', async () => {
        const b = await shrinkImage(file, 1600, 0.85);
        await callAuthFn('billing', { action: 'slip', months: plan, image: await blobToBase64(b) });
      });
      toast('✓ ได้รับสลิปแล้ว ร้านเปิดรับออเดอร์ได้ทันที');
      load();
    } catch (e) { toast(errText(e), true); }
  }

  async function cancelAuto() {
    if (!(await ask({ title: 'ยกเลิกตัดบัตรอัตโนมัติ?', text: 'ใช้งานได้ถึงวันหมดอายุเดิม หลังจากนั้นต้องต่ออายุเอง', ok: 'ยกเลิกตัดบัตร', cancel: 'ไม่ยกเลิก', tone: 'danger' }))) return;
    try { await withBusy('กำลังยกเลิก…', () => callAuthFn('billing', { action: 'cancel_auto' })); toast('ยกเลิกตัดบัตรอัตโนมัติแล้ว'); load(); }
    catch (e) { toast(errText(e), true); }
  }

  const qrText = d.cfg.promptpay && price > 0 ? promptPayPayload(d.cfg.promptpay, price) : '';

  return (
    <div className="stack">
      <div className="row"><Link to="/shop" className="btn btn-ghost btn-sm" aria-label="กลับ">‹ ร้านค้า</Link></div>
      <h1>ค่าบริการเลขาแม่ค้า</h1>

      <div className={`alert ${st.tone}`} role="status">
        <span>{st.tone === 'ok' ? '✓' : st.tone === 'info' ? 'ℹ️' : '⚠️'}</span>
        <span><b>{st.title}</b><br /><span className="small">{st.sub}</span></span>
      </div>

      {d.cfg.enabled && freePromo && (
        <div className="card stack-sm" style={{ borderColor: 'var(--secondary)', background: 'var(--secondary-soft)' }}>
          <b>🎁 {freePromo.name}</b>
          <p className="small">ร้านของคุณได้สิทธิ์ใช้ฟรี <b>{freePromo.days} วัน</b> ไม่ต้องจ่ายเงิน</p>
          <button className="btn btn-secondary btn-block btn-lg" onClick={claimFree}>รับสิทธิ์ใช้ฟรี {freePromo.days} วัน</button>
        </div>
      )}

      {d.cfg.enabled && plans.length > 0 && (
        <div className="card stack">
          <h3>{d.me?.state === 'unpaid' ? '1. เลือกแพ็กเกจ' : '1. เลือกแพ็กเกจต่ออายุ'}</h3>
          {pricePromo && (
            <div className="alert promo"><span>🎉</span><span><b>{pricePromo.name}</b><br /><span className="small">รายเดือนเหลือ {baht(pricePromo.price)}{anyFee && ' + ค่าธรรมเนียม'} {pricePromo.started ? `ถึง ${thDate(pricePromo.until!)}` : `${pricePromo.months} เดือนแรก`} (ปกติ {baht(pricePromo.normal)})</span></span></div>
          )}
          <div className="stack-sm" role="radiogroup" aria-label="แพ็กเกจ">
            {plans.map((k) => (
              <label key={k} className={`check ${plan === k ? 'on' : ''}`}>
                <input type="radio" name="plan" checked={plan === k} onChange={() => setPlan(k)} />
                <span className="grow"><b>{PLAN[k]}</b>{k !== '1' && d.cfg.plans['1'] > 0 && <span className="small muted"> · เฉลี่ย {baht(d.cfg.plans[k] / Number(k))}/เดือน</span>}
                  {k === '1' && feeOf('1') > 0 && <span className="small muted"><br />+ ค่าธรรมเนียม {baht(feeOf('1'))} ทุกครั้งที่จ่าย</span>}
                  {k !== '1' && anyFee && <><br /><span className="fee-free">✓ ฟรีค่าธรรมเนียม</span></>}</span>
                <span style={{ textAlign: 'right' }}><b>{baht(d.cfg.plans[k] + feeOf(k))}</b>{feeOf(k) > 0 && <span className="small muted" style={{ display: 'block' }}>รวมค่าธรรมเนียม</span>}</span>
              </label>
            ))}
          </div>

          <h3>2. เลือกวิธีจ่าย</h3>
          {hasQr && d.card && (
            <div className="chips" role="tablist">
              <button className={`chip ${way === 'qr' ? 'on' : ''}`} onClick={() => setWay('qr')}>โอนพร้อมเพย์</button>
              <button className={`chip ${way === 'card' ? 'on' : ''}`} onClick={() => setWay('card')}>บัตรเครดิต / เดบิต</button>
            </div>
          )}

          {way === 'qr' && hasQr && plan && (
            <div className="stack center">
              <div className="price" style={{ fontSize: 32, lineHeight: '44px', color: 'var(--primary-text)' }}>{baht(price)}</div>
              {fee > 0 && <p className="small muted" style={{ marginTop: -8 }}>ค่าบริการ {baht(d.cfg.plans[plan])} + ค่าธรรมเนียม {baht(fee)}</p>}
              {qrText && <><QrImg text={qrText} alt={`QR พร้อมเพย์ ${baht(price)}`} /><p className="small muted">สแกนด้วยแอปธนาคาร ยอดขึ้นให้อัตโนมัติ{d.cfg.promptpayName && ` · ชื่อบัญชี ${d.cfg.promptpayName}`}</p></>}
              {d.cfg.bankAccount && (
                <div className="card flat stack-sm" style={{ textAlign: 'left', background: 'var(--surface-sunken)', borderColor: 'transparent', width: '100%' }}>
                  <span className="small muted">{qrText ? 'หรือโอนเข้าบัญชี' : 'โอนเข้าบัญชี'}</span>
                  <span><b>{d.cfg.bankName}</b> {d.cfg.bankAccount} {d.cfg.bankAccountName && <span className="muted">· {d.cfg.bankAccountName}</span>}</span>
                  <button className="btn btn-outline btn-sm" onClick={() => copyText(d.cfg.bankAccount, 'คัดลอกเลขบัญชีแล้ว')}><Icon name="copy" size={18} />คัดลอกเลขบัญชี</button>
                </div>
              )}
              <h3 style={{ alignSelf: 'flex-start' }}>3. แนบสลิป</h3>
              <button className="btn btn-primary btn-block btn-lg" onClick={() => fileRef.current?.click()}><Icon name="camera" />แนบสลิปโอนเงิน</button>
              <p className="caption">แนบแล้วร้านเปิดรับออเดอร์ทันที ทีมงานจะตรวจสลิปภายหลัง</p>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { sendSlip(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          )}

          {(way === 'card' || !hasQr) && d.card && plan && (
            <div className="stack-sm">
              {plan === '1' ? <>
                <button className="btn btn-primary btn-block btn-lg" onClick={() => payCard(true)}>จ่ายด้วยบัตร {baht(price)} · ตัดอัตโนมัติทุกเดือน</button>
                <button className="btn btn-outline btn-block" onClick={() => payCard(false)}>จ่ายเดือนเดียว (ไม่ตัดอัตโนมัติ)</button>
                <p className="caption">ตัดอัตโนมัติ: ไม่ต้องกลับมาต่ออายุเอง ยกเลิกได้ตลอด</p>
              </> : <button className="btn btn-primary btn-block btn-lg" onClick={() => payCard(false)}>จ่ายด้วยบัตร {baht(price)}</button>}
            </div>
          )}
          {!hasQr && !d.card && <div className="alert warn"><span>⚠️</span><span>ยังไม่เปิดช่องทางรับชำระ ติดต่อทีมงาน</span></div>}
        </div>
      )}

      {d.me?.auto && (
        <div className="card between">
          <div><b>ตัดบัตรอัตโนมัติทุกเดือน</b><p className="small muted">{d.me.auto_status === 'past_due' ? '⚠️ ตัดบัตรรอบล่าสุดไม่ผ่าน ตรวจบัตร หรือโอนพร้อมเพย์แทน' : 'เปิดอยู่'}</p></div>
          <button className="btn btn-outline btn-sm" onClick={cancelAuto}>ยกเลิก</button>
        </div>
      )}

      {d.payments.length > 0 && (
        <div className="card stack-sm">
          <h3>ประวัติการชำระ</h3>
          <div className="list">
            {d.payments.map((p) => (
              <div key={p.id} className="li">
                <div className="grow">
                  <b>{p.method === 'free' ? `ใช้ฟรี ${p.days} วัน` : p.method === 'admin' ? 'ทีมงานกำหนดวันใช้งาน' : `${PLAN[String(p.months) as PlanKey] ?? `${p.months} เดือน`} · ${baht(p.amount)}`}</b>
                  <p className="small muted">{thDate(p.created_at, true)} · {METHOD[p.method] ?? p.method}{p.period_to && p.status === 'paid' ? ` · ถึง ${thDate(p.period_to)}` : ''}</p>
                </div>
                <span className={`pill ${p.status === 'paid' ? 'shipped' : p.status === 'rejected' ? 'cancelled' : 'pending'}`}>{p.status === 'paid' ? '✓ สำเร็จ' : p.status === 'rejected' ? '✕ สลิปไม่ถูกต้อง' : '⏳ รอชำระ'}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {d.admin && <Link to="/admin" className="btn btn-outline btn-block">⚙️ หน้าผู้ดูแลระบบ (ตั้งราคา / โปร / ตรวจสลิป)</Link>}
    </div>
  );
}
