import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { errText, supabase } from '../lib/supabase';
import { digits, phoneOk } from '../lib/format';
import { shrinkImage } from '../lib/image';
import type { Shop } from '../lib/types';
import ShareShop, { LineGuide } from '../components/ShareShop';
import LineConnect from '../components/LineConnect';
import PasswordCard from '../components/PasswordCard';
import { Icon, Switch, ask, toast, withBusy } from '../components/ui';

export default function ShopSettings() {
  const { shop, setShop } = useAuth();
  const [f, setF] = useState<Shop>(shop!);
  const [tried, setTried] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!shop) return null;
  const set = <K extends keyof Shop>(k: K, v: Shop[K]) => setF((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(f) !== JSON.stringify(shop);

  const errs: Record<string, string> = {};
  if (!f.name.trim()) errs.name = 'กรอกชื่อร้าน';
  if (f.phone && !phoneOk(f.phone)) errs.phone = 'เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก';
  if (!f.promptpay || !/^([0-9]{10}|[0-9]{13})$/.test(digits(f.promptpay))) errs.promptpay = 'พร้อมเพย์ต้องเป็นเบอร์ 10 หลัก หรือเลขบัตร 13 หลัก';
  if (f.bank_account && !/^[0-9]{10,15}$/.test(digits(f.bank_account))) errs.bank_account = 'เลขบัญชีต้องเป็นตัวเลข 10–15 หลัก';
  if (!f.allow_ship && !f.allow_pickup) errs.delivery = 'เลือกอย่างน้อย 1 แบบ';

  async function save(patch?: Partial<Shop>) {
    const next = { ...f, ...patch };
    if (!patch) { setTried(true); if (Object.keys(errs).length) return toast('ยังกรอกไม่ครบ ดูช่องสีแดง', true); }
    try {
      const data = await withBusy('กำลังบันทึก…', async () => {
        const { data, error } = await supabase.from('shops').update({
          name: next.name.trim(), phone: next.phone ? digits(next.phone) : null, promptpay: next.promptpay ? digits(next.promptpay) : null,
          bank_name: next.bank_name?.trim() || null, bank_account: next.bank_account ? digits(next.bank_account) || null : null,
          bank_account_name: next.bank_account_name?.trim() || null, allow_ship: next.allow_ship, allow_pickup: next.allow_pickup,
          ship_fee: Math.max(0, Number(next.ship_fee) || 0), free_ship_min: next.free_ship_min ? Number(next.free_ship_min) : null,
          note: next.note?.trim() || null, open: next.open, logo_url: next.logo_url,
        }).eq('id', shop!.id).select().single();
        if (error) throw error;
        return data as Shop;
      });
      setShop(data); setF(data); setTried(false);
      toast('บันทึกแล้ว');
    } catch (e) { toast(errText(e), true); }
  }

  async function logo(file?: File) {
    if (!file) return;
    try {
      const b = await shrinkImage(file, 400, 0.85);
      const path = `${shop!.id}/logo-${Date.now()}.jpg`;
      const up = await withBusy('กำลังอัปโหลดโลโก้…', () => supabase.storage.from('products').upload(path, b, { contentType: 'image/jpeg' }));
      if (up.error) throw new Error('อัปโหลดโลโก้ไม่สำเร็จ');
      await save({ logo_url: supabase.storage.from('products').getPublicUrl(path).data.publicUrl });
    } catch (e) { toast(errText(e), true); }
  }

  const E = ({ k }: { k: string }) => (tried && errs[k] ? <div className="err">{errs[k]}</div> : null);
  const bad = (k: string) => (tried && errs[k] ? 'bad' : '');

  return (
    <div className="stack">
      <h1>ร้านค้า</h1>
      <div className="card between">
        <div><b>เปิดรับออเดอร์</b><p className="small muted">{f.open ? 'ลูกค้าสั่งซื้อได้ตามปกติ' : 'ปิดอยู่ ลูกค้าดูสินค้าได้แต่สั่งไม่ได้'}</p></div>
        <Switch checked={f.open} label="เปิดรับออเดอร์" onChange={(v) => { set('open', v); save({ open: v }); }} />
      </div>

      <Link to="/billing" className="card card-tap between" style={{ textDecoration: 'none', color: 'inherit' }}>
        <div><b>💳 ค่าบริการเลขาแม่ค้า</b><p className="small muted">ดูวันหมดอายุ · ต่ออายุ · ประวัติการชำระ</p></div><span aria-hidden>›</span>
      </Link>

      <LineConnect />
      <ShareShop shop={shop} />
      <LineGuide />

      <div className="card stack">
        <h3>ข้อมูลร้าน</h3>
        <div className="row">
          {f.logo_url ? <img src={f.logo_url} alt="โลโก้ร้าน" style={{ width: 64, height: 64, borderRadius: 16, objectFit: 'cover' }} /> : <span className="thumb" style={{ width: 64, height: 64, borderRadius: 16 }}><Icon name="store" /></span>}
          <button className="btn btn-outline btn-sm" onClick={() => fileRef.current?.click()}><Icon name="camera" size={18} />{f.logo_url ? 'เปลี่ยนโลโก้' : 'ใส่โลโก้ร้าน'}</button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { logo(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        <label className="field"><span className="label">ชื่อร้าน</span><input className={`input ${bad('name')}`} maxLength={80} value={f.name} onChange={(e) => set('name', e.target.value)} /><E k="name" /></label>
        <label className="field"><span className="label">เบอร์โทรร้าน</span><input className={`input ${bad('phone')}`} type="tel" inputMode="numeric" value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /><E k="phone" /></label>
        <label className="field"><span className="label">ข้อความหน้าร้าน (ไม่บังคับ)</span><textarea className="textarea" maxLength={500} placeholder="เช่น สั่งก่อนบ่าย 2 ส่งวันนี้ · ส่ง Flash Express" value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></label>
      </div>

      <div className="card stack">
        <h3>การรับเงิน</h3>
        <label className="field"><span className="label">พร้อมเพย์</span><input className={`input ${bad('promptpay')}`} inputMode="numeric" placeholder="เบอร์ 10 หลัก หรือเลขบัตร 13 หลัก" value={f.promptpay ?? ''} onChange={(e) => set('promptpay', e.target.value)} /><E k="promptpay" /></label>
        <details>
          <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center', color: 'var(--primary-text)', fontWeight: 600 }}>บัญชีธนาคาร (ไม่บังคับ)</summary>
          <div className="stack" style={{ marginTop: 8 }}>
            <label className="field"><span className="label">ธนาคาร</span><input className="input" placeholder="เช่น กสิกรไทย" value={f.bank_name ?? ''} onChange={(e) => set('bank_name', e.target.value)} /></label>
            <label className="field"><span className="label">เลขบัญชี</span><input className={`input ${bad('bank_account')}`} inputMode="numeric" value={f.bank_account ?? ''} onChange={(e) => set('bank_account', e.target.value)} /><E k="bank_account" /></label>
            <label className="field"><span className="label">ชื่อบัญชี</span><input className="input" value={f.bank_account_name ?? ''} onChange={(e) => set('bank_account_name', e.target.value)} /></label>
          </div>
        </details>
      </div>

      <div className="card stack">
        <h3>การส่งของ</h3>
        <label className={`check ${f.allow_ship ? 'on' : ''}`}><input type="checkbox" checked={f.allow_ship} onChange={(e) => set('allow_ship', e.target.checked)} />ส่งพัสดุถึงบ้าน</label>
        {f.allow_ship && (
          <div className="stack" style={{ paddingLeft: 12 }}>
            <label className="field"><span className="label">ค่าส่ง</span><div className="input-group"><input className="input" inputMode="decimal" value={String(f.ship_fee ?? 0)} onChange={(e) => set('ship_fee', e.target.value.replace(/[^0-9.]/g, '') as unknown as number)} /><span className="addon">บาท</span></div></label>
            <label className="field"><span className="label">ส่งฟรีเมื่อซื้อครบ (ไม่บังคับ)</span><div className="input-group"><input className="input" inputMode="decimal" placeholder="เช่น 500" value={f.free_ship_min == null ? '' : String(f.free_ship_min)} onChange={(e) => set('free_ship_min', (e.target.value.replace(/[^0-9.]/g, '') || null) as unknown as number | null)} /><span className="addon">บาท</span></div></label>
          </div>
        )}
        <label className={`check ${f.allow_pickup ? 'on' : ''}`}><input type="checkbox" checked={f.allow_pickup} onChange={(e) => set('allow_pickup', e.target.checked)} />ลูกค้ามารับเองที่ร้าน</label>
        <E k="delivery" />
      </div>

      <PasswordCard />

      {dirty && (
        <div style={{ position: 'sticky', bottom: 72, zIndex: 10 }}>
          <div className="card row" style={{ background: 'var(--warning-soft)', borderColor: 'var(--warning)', boxShadow: 'var(--shadow-md)' }}>
            <span className="grow small" style={{ color: 'var(--warning)', fontWeight: 600 }}>● ยังไม่ได้บันทึก</span>
            <button className="btn btn-outline btn-sm" onClick={() => { setF(shop); setTried(false); }}>ยกเลิก</button>
            <button className="btn btn-primary btn-sm" onClick={() => save()}>บันทึก</button>
          </div>
        </div>
      )}

      <button className="btn btn-ghost btn-block" onClick={async () => {
        if (await ask({ title: 'ออกจากระบบ?', text: 'ครั้งหน้าต้องเข้าสู่ระบบด้วยอีเมลและรหัสผ่านอีกครั้ง', ok: 'ออกจากระบบ' })) supabase.auth.signOut();
      }}><Icon name="logout" size={20} />ออกจากระบบ</button>
    </div>
  );
}
