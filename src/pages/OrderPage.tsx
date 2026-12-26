import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { callFn, errText, oaMessageUrl, supabase } from '../lib/supabase';
import { baht, digits, fmtPhone, phoneOk, thDate } from '../lib/format';
import { promptPayPayload } from '../lib/promptpay';
import { blobToBase64, shrinkImage } from '../lib/image';
import type { OrderItem, OrderStatus } from '../lib/types';
import { PrivacyLink, RememberMe, keepCust, savedCust } from '../components/Privacy';
import { Icon, QrImg, Spinner, copyText, qrDataUrl, toast, withBusy } from '../components/ui';

interface PubOrder {
  id: string; no: number; status: OrderStatus; customer_name: string; phone: string | null; address: string | null; address_hidden: boolean; purged: boolean;
  source: 'web' | 'bill'; confirm_code: string; in_line: boolean;
  delivery: 'ship' | 'pickup'; note: string | null; items: OrderItem[]; subtotal: number; ship_fee: number; total: number;
  tracking: string | null; has_slip: boolean; created_at: string;
  shop: { name: string; slug: string; phone: string | null; logo_url: string | null; promptpay: string | null; bank_name: string | null; bank_account: string | null; bank_account_name: string | null; line_basic_id: string | null };
}

const STEPS: [OrderStatus[], string][] = [[['pending', 'slip', 'paid', 'shipped'], 'สั่งแล้ว'], [['slip', 'paid', 'shipped'], 'แนบสลิป'], [['paid', 'shipped'], 'ร้านรับเงิน'], [['shipped'], 'ส่งแล้ว']];

export default function OrderPage() {
  const { id = '', token = '' } = useParams();
  const [o, setO] = useState<PubOrder | null | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_order', { p_id: id, p_token: token });
    if (error) { setO((x) => (x === undefined ? null : x)); return; }
    setO((data as PubOrder) ?? null);
  }, [id, token]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 15000);
    return () => clearInterval(t);
  }, [load]);

  async function upload(file?: File) {
    if (!file || !o) return;
    try {
      await withBusy('กำลังส่งสลิป…', async () => {
        const b = await shrinkImage(file, 1600, 0.85);
        await callFn('slip', { id: o.id, token, data: await blobToBase64(b) });
      });
      toast('ส่งสลิปแล้ว ร้านจะตรวจและยืนยันให้');
      load();
    } catch (e) { toast(errText(e), true); }
  }

  if (o === undefined) return <Spinner text="กำลังโหลดออเดอร์…" />;
  if (o === null) return <div className="page"><div className="empty"><div className="ico">🔍</div><h2>ไม่พบออเดอร์นี้</h2><p style={{ marginTop: 8 }}>ลิงก์อาจไม่ครบ ลองกดลิงก์จากร้านอีกครั้ง</p></div></div>;

  const pay = o.status === 'pending' || o.status === 'slip';
  const needInfo = pay && (!o.phone || (o.delivery === 'ship' && !o.address));
  const toChat = o.shop.line_basic_id && !o.in_line && pay
    ? oaMessageUrl(o.shop.line_basic_id, `ยืนยันออเดอร์ #${o.no} (รหัส ${o.confirm_code})\nยอด ${baht(o.total)}`) : '';
  const qrText = o.shop.promptpay ? promptPayPayload(o.shop.promptpay, Number(o.total)) : '';
  async function saveQr() {
    const a = document.createElement('a');
    a.href = await qrDataUrl(qrText);
    a.download = `QR-จ่าย-${o!.shop.name}-${o!.no}.png`;
    a.click();
    toast('บันทึกรูป QR แล้ว เปิดแอปธนาคารแล้วเลือกสแกนจากรูปได้เลย');
  }

  return (
    <>
      <header className="topbar"><div className="topbar-in">
        {o.shop.logo_url ? <img className="logo" src={o.shop.logo_url} alt="" /> : <span className="logo" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--primary)' }}><Icon name="store" /></span>}
        <div className="grow"><div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 18 }}>{o.shop.name}</div><div className="caption">ออเดอร์ #{o.no} · {thDate(o.created_at, true)}</div></div>
      </div></header>
      <main className="page stack">
        {o.status === 'cancelled' ? <div className="alert bad" role="status"><span>✕</span><span>ออเดอร์นี้ถูกยกเลิกแล้ว ถ้าสงสัยติดต่อร้านได้เลย</span></div> : (
          <div className="card">
            <div className="timeline">{STEPS.map(([ss, l], i) => <div key={l} className={`t ${ss.includes(o.status) ? 'done' : ''}`}><div className="dot">{ss.includes(o.status) ? '✓' : i + 1}</div>{l}</div>)}</div>
          </div>
        )}

        {o.status === 'slip' && <div className="alert ok" role="status"><span>✓</span><span><b>ส่งสลิปแล้ว</b> รอร้านตรวจและยืนยัน (หน้านี้อัปเดตเอง)</span></div>}
        {o.status === 'paid' && <div className="alert ok" role="status"><span>✓</span><span><b>ร้านได้รับเงินแล้ว</b> กำลังเตรียม{o.delivery === 'ship' ? 'ส่งของ' : 'ของให้มารับ'}</span></div>}
        {o.status === 'shipped' && <div className="alert ok" role="status"><span>🎉</span><span><b>{o.delivery === 'ship' ? 'ร้านส่งของแล้ว' : 'รับของเรียบร้อย'}</b>{o.tracking && <> · เลขพัสดุ <b>{o.tracking}</b></>}</span></div>}
        {o.status === 'shipped' && o.tracking && <button className="btn btn-outline btn-block" onClick={() => copyText(o.tracking!, 'คัดลอกเลขพัสดุแล้ว')}><Icon name="copy" size={20} />คัดลอกเลขพัสดุ</button>}

        {toChat && (
          <div className="card stack center" style={{ borderColor: '#06c755', borderWidth: 2 }}>
            <h3>💬 รับบิลและส่งสลิปในแชท LINE ของร้าน</h3>
            <p className="small muted">กดปุ่ม แล้วกด “ส่ง” ในแชท ร้านจะส่งบิลกับปุ่มจ่ายเงินให้ และคุณส่งรูปสลิปในแชทได้เลย</p>
            <a className="btn btn-block btn-lg" style={{ background: '#06c755', color: '#fff' }} href={toChat}>ส่งออเดอร์เข้าแชท LINE ร้าน</a>
            <p className="caption">หรือจ่ายเงินที่หน้านี้ก็ได้ ด้านล่าง</p>
          </div>
        )}
        {o.in_line && o.status === 'pending' && <div className="alert ok" role="status"><span>💬</span><span>ออเดอร์นี้อยู่ในแชท LINE ของร้านแล้ว ส่งรูปสลิปในแชทได้เลย</span></div>}

        {needInfo && <ContactForm o={o} token={token} onSaved={load} />}

        {pay && !needInfo && (
          <div className="card stack center">
            <h2>{o.status === 'slip' ? 'ยอดที่โอนแล้ว' : 'สแกนจ่ายเงิน'}</h2>
            <div className="price" style={{ fontSize: 36, lineHeight: '48px', color: 'var(--primary-text)' }}>{baht(o.total)}</div>
            {o.status === 'pending' && qrText && <>
              <QrImg text={qrText} alt={`QR พร้อมเพย์ ${baht(o.total)}`} />
              <p className="small muted">สแกนด้วยแอปธนาคาร ยอดเงินจะขึ้นให้อัตโนมัติ</p>
              <button className="btn btn-outline btn-block" onClick={saveQr}><Icon name="download" size={20} />บันทึกรูป QR (ใช้มือถือเครื่องเดียว)</button>
            </>}
            {o.status === 'pending' && o.shop.bank_account && (
              <div className="card flat stack-sm" style={{ textAlign: 'left', background: 'var(--surface-sunken)', borderColor: 'transparent' }}>
                <span className="small muted">หรือโอนเข้าบัญชี</span>
                <span><b>{o.shop.bank_name}</b> {o.shop.bank_account} {o.shop.bank_account_name && <span className="muted">· {o.shop.bank_account_name}</span>}</span>
                <button className="btn btn-outline btn-sm" onClick={() => copyText(o.shop.bank_account!, 'คัดลอกเลขบัญชีแล้ว')}><Icon name="copy" size={18} />คัดลอกเลขบัญชี</button>
              </div>
            )}
            {o.status === 'slip' ? (
              <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'center' }} onClick={() => fileRef.current?.click()}><Icon name="camera" size={18} />ส่งรูปผิดไป? กดแนบรูปใหม่แทน</button>
            ) : <>
              <div className="alert warn" style={{ textAlign: 'left' }}><span>⚠️</span><span><b>โอนแล้วอย่าลืมกลับมาแนบสลิป</b> ร้านจะได้ส่งของให้เร็วขึ้น</span></div>
              <button className="btn btn-primary btn-block btn-lg" onClick={() => fileRef.current?.click()}><Icon name="camera" />แนบสลิปโอนเงิน</button>
            </>}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        )}

        <div className="card">
          <h3 style={{ marginBottom: 8 }}>รายการที่สั่ง</h3>
          <div className="list">
            {o.items.map((i, k) => <div key={k} className="li"><span className="grow">{i.name}<span className="muted"> ×{i.qty}</span></span><span className="price">{baht(i.amount)}</span></div>)}
            {Number(o.ship_fee) > 0 && <div className="li"><span className="grow muted">ค่าส่ง</span><span>{baht(o.ship_fee)}</span></div>}
            <div className="li"><span className="grow" style={{ fontWeight: 600 }}>รวม</span><span className="price" style={{ fontSize: 20 }}>{baht(o.total)}</span></div>
          </div>
        </div>
        <div className="card stack-sm small">
          <p><b>{o.customer_name}</b>{o.phone ? ` · ${o.phone.includes('x') ? o.phone : fmtPhone(o.phone)}` : ''}</p>
          <p>{o.delivery === 'ship' ? '🚚 ส่งพัสดุ' : '🏪 มารับเองที่ร้าน'}</p>
          {o.address && <p style={{ whiteSpace: 'pre-line' }}>{o.address}</p>}
          {o.address_hidden && <p className="muted">🔒 ปิดบังเบอร์และที่อยู่ไว้เพื่อความปลอดภัย ร้านยังเห็นครบ ถ้าต้องแก้ไขติดต่อร้านได้เลย</p>}
          {o.purged && <p className="muted">🔒 ลบเบอร์โทรและที่อยู่ของออเดอร์นี้ออกจากระบบแล้ว</p>}
          {o.note && <p className="muted">ฝากถึงร้าน: {o.note}</p>}
        </div>
        <div className="row">
          {o.shop.phone && <a className="btn btn-outline grow" href={`tel:${o.shop.phone}`}><Icon name="phone" size={20} />โทรหาร้าน</a>}
          <Link className="btn btn-outline grow" to={`/s/${o.shop.slug}`}>กลับไปหน้าร้าน</Link>
        </div>
        <p className="caption center">เก็บลิงก์นี้ไว้ดูสถานะออเดอร์ได้ตลอด</p>
      </main>
    </>
  );
}

function ContactForm({ o, token, onSaved }: { o: PubOrder; token: string; onSaved: () => void }) {
  const [saved] = useState(savedCust);
  const [keep, setKeep] = useState(Boolean(saved));
  const [name, setName] = useState(o.customer_name && o.customer_name !== 'ลูกค้า' ? o.customer_name : saved?.name ?? '');
  const [phone, setPhone] = useState(o.phone ?? saved?.phone ?? '');
  const [addr, setAddr] = useState(o.address ?? saved?.address ?? '');
  const [tried, setTried] = useState(false);
  const errs = { name: !name.trim(), phone: !phoneOk(phone), addr: o.delivery === 'ship' && addr.trim().length < 10 };
  async function save() {
    setTried(true);
    if (errs.name || errs.phone || errs.addr) return toast('กรอกข้อมูลให้ครบก่อน ดูช่องสีแดง', true);
    try {
      await withBusy('กำลังบันทึก…', async () => {
        const { error } = await supabase.rpc('update_order_contact', { p_id: o.id, p_token: token, p_name: name.trim(), p_phone: digits(phone), p_address: addr.trim() || null });
        if (error) throw error;
      });
      keepCust(keep, { name: name.trim(), phone: digits(phone), address: addr.trim() || saved?.address || '' });
      toast('บันทึกแล้ว สแกน QR จ่ายเงินได้เลย');
      onSaved();
    } catch (e) { toast(errText(e), true); }
  }
  return (
    <div className="card stack">
      <h2>ขั้นที่ 1: กรอกข้อมูลผู้รับ</h2>
      <label className="field"><span className="label">ชื่อผู้รับ</span><input className={`input ${tried && errs.name ? 'bad' : ''}`} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />{tried && errs.name && <div className="err">กรอกชื่อ</div>}</label>
      <label className="field"><span className="label">เบอร์โทร</span><input className={`input ${tried && errs.phone ? 'bad' : ''}`} type="tel" inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />{tried && errs.phone && <div className="err">เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก</div>}</label>
      {o.delivery === 'ship' && <label className="field"><span className="label">ที่อยู่จัดส่ง</span><textarea className={`textarea ${tried && errs.addr ? 'bad' : ''}`} autoComplete="street-address" placeholder="บ้านเลขที่ ซอย ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์" value={addr} onChange={(e) => setAddr(e.target.value)} />{tried && errs.addr && <div className="err">กรอกที่อยู่ให้ครบ</div>}</label>}
      <RememberMe on={keep} set={setKeep} />
      <button className="btn btn-primary btn-block btn-lg" onClick={save}>บันทึก แล้วไปจ่ายเงิน ›</button>
      <PrivacyLink pre="ใช้ข้อมูลเพื่อส่งของและติดต่อเรื่องออเดอร์" shopName={o.shop.name} shopPhone={o.shop.phone} />
    </div>
  );
}
