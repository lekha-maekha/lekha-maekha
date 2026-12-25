import { useCallback, useEffect, useState } from 'react';
import { callAuthFn, errText, supabase } from '../lib/supabase';
import { baht, digits, thDate } from '../lib/format';
import type { BillState } from '../lib/types';
import { Sheet, Spinner, Switch, ask, toast, withBusy } from '../components/ui';

type PlanKey = '1' | '6' | '12';
interface Promo { id: string; name: string; from: string; to: string; kind: 'price' | 'free'; price: number; months: number; days: number }
interface Cfg { enabled: boolean; plans: Record<PlanKey, number>; promos: Promo[]; promptpay: string; promptpayName: string; bankName: string;
  bankAccount: string; bankAccountName: string; graceDays: number; remindDays: number;
  fee: { type: 'baht' | 'pct'; value: number } }
interface AShop { id: string; name: string; slug: string; email: string; phone: string | null; state: BillState; until: string | null; created_at: string; products: number; orders: number; promo: Promo | null }
interface APay { id: string; shop_id: string; method: string; months: number; days: number; amount: number; status: string; slip_path: string | null;
  period_to: string | null; created_at: string; reviewed_at: string | null; note: string | null; shops: { name: string } | null }
interface AData { cfg: Cfg; stripe: { connected: boolean; account?: string; live?: boolean }; shops: AShop[]; payments: APay[] }

const STATE: Record<BillState, [string, string]> = {
  off: ['ไม่เก็บเงิน', 'cancelled'], unpaid: ['ยังไม่จ่าย', 'pending'], ok: ['ใช้งานได้', 'shipped'], soon: ['ใกล้หมด', 'slip'], grace: ['หมดอายุ (ผ่อนผัน)', 'pending'], blocked: ['ปิดแล้ว', 'cancelled'],
};
const METHOD: Record<string, string> = { qr: 'โอน + สลิป', card: 'บัตร', auto: 'บัตรอัตโนมัติ', admin: 'กำหนดเอง', free: 'ใช้ฟรี' };
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

export default function Admin() {
  const [d, setD] = useState<AData | null>(null);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [tab, setTab] = useState<'pay' | 'shops' | 'promo' | 'cfg'>('pay');
  const [denied, setDenied] = useState('');
  const [email, setEmail] = useState('');
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? '')); }, []);

  const load = useCallback(async () => {
    try { const r = await callAuthFn<AData>('billing', { action: 'admin_get' }); setD(r); setCfg((c) => c ?? r.cfg); }
    catch (e) { setDenied(errText(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (denied) return (
    <div className="empty"><div className="ico">🔒</div>
      <h2>บัญชีนี้ยังไม่ได้รับสิทธิ์ผู้ดูแลระบบ</h2>
      <p style={{ marginTop: 8 }}>แจ้งทีมงานให้เปิดสิทธิ์ให้อีเมล <b>{email}</b> แล้วเปิดหน้านี้ใหม่</p>
      <button className="btn btn-outline" style={{ marginTop: 16 }} onClick={() => location.reload()}>ลองใหม่</button>
    </div>
  );
  if (!d || !cfg) return <Spinner text="กำลังโหลดหน้าผู้ดูแล…" />;

  const toReview = d.payments.filter((p) => p.method === 'qr' && p.status === 'paid' && !p.reviewed_at);
  const dirty = JSON.stringify(cfg) !== JSON.stringify(d.cfg);

  async function save(next = cfg!) {
    try {
      const r = await withBusy('กำลังบันทึก…', () => callAuthFn<{ cfg: Cfg }>('billing', { action: 'admin_save', cfg: next }));
      setCfg(r.cfg); setD((x) => x && { ...x, cfg: r.cfg }); toast('บันทึกแล้ว');
      return true;
    } catch (e) { toast(errText(e), true); return false; }
  }

  return (
    <div className="stack">
      <h1>ผู้ดูแลระบบ</h1>
      <div className={`alert ${cfg.enabled ? 'ok' : 'warn'}`}><span>{cfg.enabled ? '✓' : '⏸'}</span>
        <span><b>{d.cfg.enabled ? 'เปิดเก็บค่าบริการอยู่' : 'ยังไม่เปิดเก็บค่าบริการ'}</b><br /><span className="small">{d.cfg.enabled ? 'ร้านที่ยังไม่จ่าย ลูกค้าจะสั่งซื้อไม่ได้' : 'ทุกร้านรับออเดอร์ได้ฟรี จนกว่าจะเปิดในแท็บ "ตั้งค่า"'}</span></span></div>

      <div className="chips" role="tablist">
        <button className={`chip ${tab === 'pay' ? 'on' : ''}`} onClick={() => setTab('pay')}>ชำระเงิน {toReview.length > 0 && <span className="n">{toReview.length}</span>}</button>
        <button className={`chip ${tab === 'shops' ? 'on' : ''}`} onClick={() => setTab('shops')}>ร้านค้า <span className="n">{d.shops.length}</span></button>
        <button className={`chip ${tab === 'promo' ? 'on' : ''}`} onClick={() => setTab('promo')}>โปร</button>
        <button className={`chip ${tab === 'cfg' ? 'on' : ''}`} onClick={() => setTab('cfg')}>ตั้งค่า{dirty && ' •'}</button>
      </div>

      {tab === 'pay' && <Payments d={d} reload={load} />}
      {tab === 'shops' && <Shops d={d} reload={load} />}
      {tab === 'promo' && <Promos cfg={d.cfg} save={save} />}
      {tab === 'cfg' && <Settings cfg={cfg} setCfg={setCfg} saved={d.cfg} save={save} stripe={d.stripe} reload={load} />}
    </div>
  );
}

function Payments({ d, reload }: { d: AData; reload: () => void }) {
  const [only, setOnly] = useState(true);
  const list = d.payments.filter((p) => !only || (p.method === 'qr' && p.status === 'paid' && !p.reviewed_at));
  async function slip(id: string) {
    try { const r = await callAuthFn<{ url: string }>('billing', { action: 'admin_slip', id }); window.open(r.url, '_blank'); }
    catch (e) { toast(errText(e), true); }
  }
  async function ok(id: string) {
    try { await callAuthFn('billing', { action: 'admin_ok', id }); toast('ตรวจแล้ว ✓'); reload(); } catch (e) { toast(errText(e), true); }
  }
  async function reject(p: APay) {
    if (!(await ask({ title: 'สลิปไม่ถูกต้อง?', text: `ยกเลิกวันใช้งานที่เพิ่มให้ร้าน "${p.shops?.name ?? ''}" จากรายการนี้`, ok: 'สลิปไม่ถูกต้อง', tone: 'danger' }))) return;
    try { await withBusy('กำลังยกเลิก…', () => callAuthFn('billing', { action: 'admin_reject', id: p.id, note: 'สลิปไม่ถูกต้อง' })); toast('ยกเลิกแล้ว'); reload(); }
    catch (e) { toast(errText(e), true); }
  }
  return (
    <div className="card stack-sm">
      <label className={`check ${only ? 'on' : ''}`}><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />แสดงเฉพาะสลิปที่ยังไม่ได้ตรวจ</label>
      {list.length === 0 ? <p className="muted center" style={{ padding: 16 }}>{only ? 'ไม่มีสลิปรอตรวจ 🎉' : 'ยังไม่มีการชำระเงิน'}</p> : (
        <div className="list">
          {list.map((p) => (
            <div key={p.id} className="li" style={{ flexWrap: 'wrap' }}>
              <div className="grow">
                <b>{p.shops?.name ?? '-'} · {p.method === 'free' ? `ฟรี ${p.days} วัน` : p.method === 'admin' ? 'กำหนดเอง' : `${p.months} เดือน ${baht(p.amount)}`}</b>
                <p className="small muted">{thDate(p.created_at, true)} · {METHOD[p.method] ?? p.method}{p.period_to ? ` · ถึง ${thDate(p.period_to)}` : ''}</p>
              </div>
              <span className={`pill ${p.status === 'paid' ? 'shipped' : p.status === 'rejected' ? 'cancelled' : 'pending'}`}>{p.status === 'paid' ? (p.method === 'qr' && !p.reviewed_at ? '⏳ รอตรวจสลิป' : '✓ สำเร็จ') : p.status === 'rejected' ? '✕ ไม่ถูกต้อง' : '⏳ ยังไม่จ่าย'}</span>
              {p.slip_path && (
                <div className="row" style={{ width: '100%', gap: 8 }}>
                  <button className="btn btn-outline btn-sm" onClick={() => slip(p.id)}>ดูสลิป</button>
                  {p.status === 'paid' && !p.reviewed_at && <button className="btn btn-success btn-sm" onClick={() => ok(p.id)}>✓ ถูกต้อง</button>}
                  {p.status === 'paid' && <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => reject(p)}>สลิปไม่ถูกต้อง</button>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Shops({ d, reload }: { d: AData; reload: () => void }) {
  const [edit, setEdit] = useState<AShop | null>(null);
  const [until, setUntil] = useState('');
  const [q, setQ] = useState('');
  const list = d.shops.filter((s) => !q || `${s.name} ${s.email} ${s.slug} ${s.phone ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  async function saveUntil() {
    if (!edit || !until) return toast('เลือกวันที่ก่อน', true);
    try {
      await withBusy('กำลังบันทึก…', () => callAuthFn('billing', { action: 'admin_set_until', shop_id: edit.id, until: `${until}T23:59:59+07:00` }));
      toast('บันทึกวันใช้งานแล้ว'); setEdit(null); reload();
    } catch (e) { toast(errText(e), true); }
  }
  return (
    <div className="stack-sm">
      <input className="input" placeholder="ค้นหาชื่อร้าน / อีเมล / เบอร์" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card"><div className="list">
        {list.map((s) => (
          <div key={s.id} className="li" style={{ flexWrap: 'wrap' }}>
            <div className="grow">
              <b>{s.name}</b>
              <p className="small muted">{s.email}{s.phone ? ` · ${s.phone}` : ''}</p>
              <p className="small muted">สมัคร {thDate(s.created_at)} · สินค้า {s.products} · ออเดอร์ {s.orders}{s.until ? ` · ถึง ${thDate(s.until)}` : ''}</p>
            </div>
            <span className={`pill ${STATE[s.state][1]}`}>{STATE[s.state][0]}</span>
            <button className="btn btn-outline btn-sm" onClick={() => { setEdit(s); setUntil(s.until ? s.until.slice(0, 10) : today()); }}>กำหนดวันใช้งาน</button>
          </div>
        ))}
        {list.length === 0 && <p className="muted center" style={{ padding: 16 }}>ไม่พบร้าน</p>}
      </div></div>
      {edit && (
        <Sheet title={`วันใช้งาน · ${edit.name}`} onClose={() => setEdit(null)}>
          <div className="stack">
            <label className="field"><span className="label">ใช้งานได้ถึงวันที่</span><input className="input" type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
            <p className="caption">ใช้เมื่อรับเงินช่องทางอื่น หรือให้ใช้ฟรีเป็นพิเศษ</p>
            <button className="btn btn-primary btn-block btn-lg" onClick={saveUntil}>บันทึก</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function Promos({ cfg, save }: { cfg: Cfg; save: (c: Cfg) => Promise<boolean> }) {
  const [edit, setEdit] = useState<Promo | null>(null);
  const blank = (): Promo => ({ id: `p${Date.now().toString(36)}`, name: '', from: today(), to: today(), kind: 'free', price: 0, months: 1, days: 30 });
  async function put(p: Promo) {
    if (!p.name.trim()) return toast('ใส่ชื่อโปร', true);
    if (p.from > p.to) return toast('วันเริ่มต้องไม่เกินวันสิ้นสุด', true);
    if (p.kind === 'free' && !(p.days > 0)) return toast('ใส่จำนวนวันที่ใช้ฟรี', true);
    if (p.kind === 'price' && (!(p.price > 0) || !(p.months > 0))) return toast('ใส่ราคาและจำนวนเดือน', true);
    const promos = cfg.promos.some((x) => x.id === p.id) ? cfg.promos.map((x) => (x.id === p.id ? p : x)) : [...cfg.promos, p];
    if (await save({ ...cfg, promos })) setEdit(null);
  }
  async function del(p: Promo) {
    if (!(await ask({ title: `ลบโปร "${p.name}"?`, text: 'ร้านที่ใช้โปรนี้ไปแล้วยังได้ราคาเดิมต่อ', ok: 'ลบ', tone: 'danger' }))) return;
    await save({ ...cfg, promos: cfg.promos.filter((x) => x.id !== p.id) });
  }
  const set = <K extends keyof Promo>(k: K, v: Promo[K]) => setEdit((x) => x && { ...x, [k]: v });
  return (
    <div className="stack-sm">
      <p className="small muted">โปรใช้กับร้านที่ <b>สมัคร</b> ในช่วงวันที่กำหนด ร้านละ 1 โปร (บันทึกทันที)</p>
      {cfg.promos.length === 0 && <div className="card center muted">ยังไม่มีโปร</div>}
      {cfg.promos.map((p) => (
        <div key={p.id} className="card between">
          <div><b>{p.name}</b><p className="small muted">สมัคร {thDate(p.from)} – {thDate(p.to)} · {p.kind === 'free' ? `ใช้ฟรี ${p.days} วัน` : `รายเดือน ${baht(p.price)} × ${p.months} เดือนแรก`}</p></div>
          <div className="row" style={{ gap: 4 }}>
            <button className="btn btn-outline btn-sm" onClick={() => setEdit(p)}>แก้</button>
            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => del(p)}>ลบ</button>
          </div>
        </div>
      ))}
      <button className="btn btn-primary btn-block" onClick={() => setEdit(blank())}>+ สร้างโปรใหม่</button>
      {edit && (
        <Sheet title={cfg.promos.some((x) => x.id === edit.id) ? 'แก้โปร' : 'สร้างโปรใหม่'} onClose={() => setEdit(null)}>
          <div className="stack">
            <label className="field"><span className="label">ชื่อโปร (ลูกค้าเห็น)</span><input className="input" value={edit.name} placeholder="เช่น เปิดตัว ใช้ฟรี 30 วัน" onChange={(e) => set('name', e.target.value)} /></label>
            <div className="stack-sm">
              <span className="label">แบบโปร</span>
              <label className={`check ${edit.kind === 'free' ? 'on' : ''}`}><input type="radio" checked={edit.kind === 'free'} onChange={() => set('kind', 'free')} />ใช้ฟรีกี่วัน (ไม่ต้องจ่าย)</label>
              <label className={`check ${edit.kind === 'price' ? 'on' : ''}`}><input type="radio" checked={edit.kind === 'price'} onChange={() => set('kind', 'price')} />ลดราคารายเดือน ช่วงแรก</label>
            </div>
            {edit.kind === 'free'
              ? <label className="field"><span className="label">ใช้ฟรี (วัน)</span><input className="input" inputMode="numeric" value={edit.days || ''} onChange={(e) => set('days', Number(digits(e.target.value)))} /></label>
              : <div className="row" style={{ gap: 8 }}>
                  <label className="field grow"><span className="label">ราคาต่อเดือน (บาท)</span><input className="input" inputMode="decimal" value={edit.price || ''} onChange={(e) => set('price', Number(e.target.value.replace(/[^0-9.]/g, '')))} /></label>
                  <label className="field grow"><span className="label">กี่เดือนแรก</span><input className="input" inputMode="numeric" value={edit.months || ''} onChange={(e) => set('months', Number(digits(e.target.value)))} /></label>
                </div>}
            <div className="row" style={{ gap: 8 }}>
              <label className="field grow"><span className="label">ร้านที่สมัครตั้งแต่</span><input className="input" type="date" value={edit.from} onChange={(e) => set('from', e.target.value)} /></label>
              <label className="field grow"><span className="label">ถึงวันที่</span><input className="input" type="date" value={edit.to} onChange={(e) => set('to', e.target.value)} /></label>
            </div>
            <button className="btn btn-primary btn-block btn-lg" onClick={() => put(edit)}>บันทึกโปร</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function Settings({ cfg, setCfg, saved, save, stripe, reload }: { cfg: Cfg; setCfg: (c: Cfg) => void; saved: Cfg; save: (c?: Cfg) => Promise<boolean>;
  stripe: AData['stripe']; reload: () => void }) {
  const [key, setKey] = useState('');
  const set = <K extends keyof Cfg>(k: K, v: Cfg[K]) => setCfg({ ...cfg, [k]: v });
  const setPlan = (k: PlanKey, v: string) => setCfg({ ...cfg, plans: { ...cfg.plans, [k]: Number(v.replace(/[^0-9.]/g, '')) || 0 } });
  const dirty = JSON.stringify(cfg) !== JSON.stringify(saved);
  const fee = cfg.fee ?? { type: 'baht' as const, value: 0 };
  const feeAmt = Math.round((fee.type === 'pct' ? cfg.plans['1'] * fee.value / 100 : fee.value) * 100) / 100;
  async function toggle(v: boolean) {
    if (v && !(await ask({ title: 'เปิดเก็บค่าบริการ?', text: 'ร้านที่ยังไม่จ่าย (หรือไม่มีโปรใช้ฟรี) จะรับออเดอร์ไม่ได้ทันที ตั้งวันใช้งานให้ร้านเดิมในแท็บ "ร้านค้า" ก่อนได้', ok: 'เปิดเก็บเงิน' }))) return;
    await save({ ...cfg, enabled: v });
  }
  async function saveKey(k: string) {
    try {
      await withBusy(k ? 'กำลังเชื่อม Stripe…' : 'กำลังยกเลิก…', () => callAuthFn('billing', { action: 'admin_stripe_key', key: k }));
      setKey(''); toast(k ? 'เชื่อม Stripe แล้ว' : 'ยกเลิกการเชื่อมแล้ว'); reload();
    } catch (e) { toast(errText(e), true); }
  }
  return (
    <div className="stack">
      <div className="card between">
        <div><b>เปิดเก็บค่าบริการ</b><p className="small muted">{saved.enabled ? 'เปิดอยู่' : 'ปิดอยู่ ทุกร้านใช้ฟรี'}</p></div>
        <Switch checked={saved.enabled} label="เปิดเก็บค่าบริการ" onChange={toggle} />
      </div>
      <div className="card stack">
        <h3>ราคา (บาท) — เว้นว่าง = ไม่เปิดแพ็กนั้น</h3>
        <div className="row" style={{ gap: 8 }}>
          {(['1', '6', '12'] as PlanKey[]).map((k) => (
            <label key={k} className="field grow"><span className="label">{k === '1' ? 'รายเดือน' : k === '6' ? '6 เดือน' : '1 ปี'}</span>
              <input className="input" inputMode="decimal" value={cfg.plans[k] || ''} onChange={(e) => setPlan(k, e.target.value)} /></label>
          ))}
        </div>
        <div className="stack-sm fee-box">
          <b>ค่าธรรมเนียม (เฉพาะรายเดือน)</b>
          <p className="small muted">เก็บเพิ่มทุกครั้งที่ร้านจ่ายแพ็กรายเดือน แพ็ก 6 เดือน และ 1 ปี ฟรีค่าธรรมเนียม · ใส่ 0 = ไม่เก็บ</p>
          <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
            <div className="chips" role="radiogroup" aria-label="แบบค่าธรรมเนียม">
              <button type="button" role="radio" aria-checked={fee.type === 'baht'} className={`chip ${fee.type === 'baht' ? 'on' : ''}`} onClick={() => set('fee', { ...fee, type: 'baht' })}>เป็นบาท</button>
              <button type="button" role="radio" aria-checked={fee.type === 'pct'} className={`chip ${fee.type === 'pct' ? 'on' : ''}`} onClick={() => set('fee', { ...fee, type: 'pct' })}>เป็น %</button>
            </div>
            <label className="field grow"><span className="label">{fee.type === 'pct' ? 'กี่ % ของราคารายเดือน' : 'กี่บาทต่อครั้ง'}</span>
              <input className="input" inputMode="decimal" value={fee.value || ''} placeholder="0" onChange={(e) => set('fee', { ...fee, value: Number(e.target.value.replace(/[^0-9.]/g, '')) || 0 })} /></label>
          </div>
          {cfg.plans['1'] > 0 && fee.value > 0 && (
            <p className="small">ร้านจ่ายรายเดือน: {baht(cfg.plans['1'])} + ค่าธรรมเนียม {baht(feeAmt)} = <b>{baht(cfg.plans['1'] + feeAmt)}</b></p>
          )}
          {fee.type === 'pct' && fee.value > 100 && <p className="small" style={{ color: 'var(--danger)' }}>ใส่ได้ไม่เกิน 100%</p>}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <label className="field grow"><span className="label">ผ่อนผันหลังหมดอายุ (วัน)</span><input className="input" inputMode="numeric" value={cfg.graceDays} onChange={(e) => set('graceDays', Number(digits(e.target.value)) || 0)} /></label>
          <label className="field grow"><span className="label">เตือนก่อนหมด (วัน)</span><input className="input" inputMode="numeric" value={cfg.remindDays} onChange={(e) => set('remindDays', Number(digits(e.target.value)) || 0)} /></label>
        </div>
      </div>
      <div className="card stack">
        <h3>รับเงินโอน</h3>
        <label className="field"><span className="label">พร้อมเพย์ (เบอร์ 10 หลัก / บัตร 13 หลัก)</span><input className="input" inputMode="numeric" value={cfg.promptpay} onChange={(e) => set('promptpay', digits(e.target.value))} /></label>
        <label className="field"><span className="label">ชื่อบัญชีพร้อมเพย์</span><input className="input" value={cfg.promptpayName} onChange={(e) => set('promptpayName', e.target.value)} /></label>
        <label className="field"><span className="label">ธนาคาร (ไม่บังคับ)</span><input className="input" value={cfg.bankName} onChange={(e) => set('bankName', e.target.value)} /></label>
        <label className="field"><span className="label">เลขบัญชี</span><input className="input" inputMode="numeric" value={cfg.bankAccount} onChange={(e) => set('bankAccount', digits(e.target.value))} /></label>
        <label className="field"><span className="label">ชื่อบัญชี</span><input className="input" value={cfg.bankAccountName} onChange={(e) => set('bankAccountName', e.target.value)} /></label>
      </div>
      {dirty && <button className="btn btn-primary btn-block btn-lg" style={{ position: 'sticky', bottom: 16 }} onClick={() => save()}>บันทึกการตั้งค่า</button>}
      <div className="card stack">
        <h3>บัตรเครดิต (Stripe)</h3>
        {stripe.connected
          ? <><div className="alert ok"><span>✓</span><span>เชื่อมแล้ว: <b>{stripe.account}</b> {stripe.live ? '' : '(โหมดทดสอบ)'}</span></div>
              <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)', alignSelf: 'flex-start' }} onClick={async () => { if (await ask({ title: 'ยกเลิกการเชื่อม Stripe?', text: 'แม่ค้าจะจ่ายด้วยบัตรไม่ได้', ok: 'ยกเลิกการเชื่อม', tone: 'danger' })) saveKey(''); }}>ยกเลิกการเชื่อม</button></>
          : <p className="small muted">Stripe → Developers → API keys → คัดลอก Secret key (sk_live_…) มาวาง ระบบจะตั้งค่าที่เหลือให้เอง</p>}
        <input className="input" type="password" autoComplete="off" placeholder={stripe.connected ? 'วาง key ใหม่ถ้าต้องการเปลี่ยน' : 'sk_live_…'} value={key} onChange={(e) => setKey(e.target.value.trim())} />
        <button className="btn btn-outline btn-block" disabled={!key} onClick={() => saveKey(key)}>บันทึก Secret key</button>
      </div>
    </div>
  );
}
