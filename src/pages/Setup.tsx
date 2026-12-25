import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { errText, supabase } from '../lib/supabase';
import { digits, fmtPhone, phoneOk } from '../lib/format';
import type { Shop } from '../lib/types';
import { toast } from '../components/ui';
import ProductForm from '../components/ProductForm';
import ShareShop from '../components/ShareShop';

export default function Setup() {
  const { shop, setShop, setSetup } = useAuth();
  const [step, setStep] = useState(shop ? 2 : 1);
  const [name, setName] = useState(shop?.name ?? '');
  const [phone, setPhone] = useState(shop?.phone ?? '');
  const [pp, setPp] = useState(shop?.promptpay ?? '');
  const [ppSame, setPpSame] = useState(!shop?.promptpay || shop?.promptpay === shop?.phone);
  const [ship, setShip] = useState(shop?.allow_ship ?? true);
  const [fee, setFee] = useState(String(shop?.ship_fee ?? 0));
  const [pickup, setPickup] = useState(shop?.allow_pickup ?? false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  const nameBad = !name.trim();
  const phoneBad = !phoneOk(phone);
  const ppVal = ppSame ? digits(phone) : digits(pp);
  const ppBad = !/^([0-9]{10}|[0-9]{13})$/.test(ppVal);

  async function step1() {
    setTried(true);
    if (nameBad || phoneBad) return;
    setBusy(true);
    try {
      if (shop) {
        const { data, error } = await supabase.from('shops').update({ name: name.trim(), phone: digits(phone) }).eq('id', shop.id).select().single();
        if (error) throw error;
        setShop(data as Shop);
      } else {
        const { data, error } = await supabase.rpc('create_shop', { p_name: name.trim(), p_phone: digits(phone), p_promptpay: digits(phone) });
        if (error) throw error;
        setSetup(true);
        setShop(data as Shop);
      }
      setTried(false); setStep(2);
    } catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  }

  async function step2() {
    setTried(true);
    if (ppBad || (!ship && !pickup)) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.from('shops').update({
        promptpay: ppVal, allow_ship: ship, allow_pickup: pickup, ship_fee: ship ? Math.max(0, Number(fee) || 0) : 0,
      }).eq('id', shop!.id).select().single();
      if (error) throw error;
      setShop(data as Shop);
      setTried(false); setStep(3);
    } catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  }

  return (
    <div className="page stack" style={{ paddingTop: 24 }}>
      <div className="stack-sm">
        <div className="between"><span className="small muted">ตั้งร้าน ขั้นที่ {Math.min(step, 3)} จาก 3</span>{step > 1 && step < 4 && <button className="btn btn-ghost btn-sm" onClick={() => setStep(step - 1)}>‹ ย้อนกลับ</button>}</div>
        <div className="steps" aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div>
      </div>

      {step === 1 && (
        <div className="card stack">
          <h1>ร้านของคุณชื่ออะไร?</h1>
          <label className="field">
            <span className="label">ชื่อร้าน</span>
            <input className={`input ${tried && nameBad ? 'bad' : ''}`} placeholder="เช่น น้ำพริกแม่ศรี" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            {tried && nameBad && <div className="err">กรอกชื่อร้าน</div>}
          </label>
          <label className="field">
            <span className="label">เบอร์โทรร้าน</span>
            <input className={`input ${tried && phoneBad ? 'bad' : ''}`} type="tel" inputMode="numeric" placeholder="เช่น 081-234-5678" value={phone} onChange={(e) => setPhone(e.target.value)} />
            {tried && phoneBad ? <div className="err">เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0</div> : <div className="hint">ลูกค้าจะเห็นเบอร์นี้ไว้โทรหาร้าน</div>}
          </label>
          <button className="btn btn-primary btn-block btn-lg" disabled={busy} onClick={step1}>{busy ? <><span className="spin" />กำลังบันทึก…</> : 'ถัดไป ›'}</button>
        </div>
      )}

      {step === 2 && (
        <div className="card stack">
          <h1>รับเงินและส่งของยังไง?</h1>
          <div className="stack-sm">
            <span className="label" style={{ fontWeight: 500, fontSize: 14 }}>รับเงินผ่านพร้อมเพย์</span>
            <label className={`check ${ppSame ? 'on' : ''}`}><input type="checkbox" checked={ppSame} onChange={(e) => setPpSame(e.target.checked)} />ใช้เบอร์ร้าน {fmtPhone(phone)} เป็นพร้อมเพย์</label>
            {!ppSame && (
              <label className="field">
                <input className={`input ${tried && ppBad ? 'bad' : ''}`} inputMode="numeric" placeholder="เบอร์ 10 หลัก หรือเลขบัตรประชาชน 13 หลัก" value={pp} onChange={(e) => setPp(e.target.value)} />
              </label>
            )}
            {tried && ppBad && <div className="err small" style={{ color: 'var(--danger)' }}>พร้อมเพย์ต้องเป็นเบอร์ 10 หลัก หรือเลขบัตร 13 หลัก</div>}
            <p className="caption">ระบบจะสร้าง QR พร้อมยอดเงินให้ลูกค้าสแกนจ่ายเอง</p>
          </div>
          <div className="stack-sm">
            <span className="label" style={{ fontWeight: 500, fontSize: 14 }}>ลูกค้ารับของยังไง (เลือกได้ทั้ง 2 แบบ)</span>
            <label className={`check ${ship ? 'on' : ''}`}><input type="checkbox" checked={ship} onChange={(e) => setShip(e.target.checked)} />ส่งพัสดุถึงบ้าน</label>
            {ship && (
              <label className="field" style={{ paddingLeft: 12 }}>
                <span className="label">ค่าส่ง (ใส่ 0 ถ้าส่งฟรี)</span>
                <div className="input-group"><input className="input" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.]/g, ''))} /><span className="addon">บาท</span></div>
              </label>
            )}
            <label className={`check ${pickup ? 'on' : ''}`}><input type="checkbox" checked={pickup} onChange={(e) => setPickup(e.target.checked)} />ลูกค้ามารับเองที่ร้าน</label>
            {tried && !ship && !pickup && <div className="err small" style={{ color: 'var(--danger)' }}>เลือกอย่างน้อย 1 แบบ</div>}
          </div>
          <button className="btn btn-primary btn-block btn-lg" disabled={busy} onClick={step2}>{busy ? <><span className="spin" />กำลังบันทึก…</> : 'ถัดไป ›'}</button>
        </div>
      )}

      {step === 3 && shop && (
        <div className="card stack">
          <h1>เพิ่มสินค้าชิ้นแรก</h1>
          <p className="muted">ใส่แค่รูป ชื่อ กับราคาก็พอ ที่เหลือเพิ่มทีหลังได้</p>
          <ProductForm shopId={shop.id} onSaved={() => setStep(4)} submitLabel="บันทึกสินค้า ›" />
          <button className="btn btn-ghost btn-block" onClick={() => setStep(4)}>ข้ามไปก่อน เพิ่มสินค้าทีหลัง</button>
        </div>
      )}

      {step === 4 && shop && (
        <div className="stack">
          <div className="alert ok" role="status"><span>✓</span><span><b>ร้านพร้อมขายแล้ว!</b> ส่งลิงก์ร้านให้ลูกค้า หรือใส่ในเมนู LINE OA ของร้าน</span></div>
          <ShareShop shop={shop} showGuide />
          <div className="alert info"><span>💬</span><span>อยากให้ลูกค้าได้บิลและส่งสลิปในแชท LINE? กด <b>เชื่อม LINE OA</b> ได้ที่เมนู “ร้านค้า”</span></div>
          <button className="btn btn-primary btn-block btn-lg" onClick={() => setSetup(false)}>ไปหน้าร้านของฉัน ›</button>
        </div>
      )}
    </div>
  );
}
