import { useState, type ReactNode } from 'react';
import { Sheet } from './ui';

/** ประกาศความเป็นส่วนตัวสำหรับลูกค้าที่สั่งซื้อ (ใช้ทั้งในหน้าต่างตอนสั่ง และหน้า #/privacy) */
export function PrivacyText({ shopName, shopPhone }: { shopName?: string; shopPhone?: string | null }) {
  const shopLabel = shopName ? (shopName.trim().startsWith('ร้าน') ? shopName : `ร้าน ${shopName}`) : 'ร้านที่คุณสั่งซื้อ';
  const S = ({ t, children }: { t: string; children: ReactNode }) => <section className="stack-sm"><h3>{t}</h3>{children}</section>;
  const ul = { margin: 0, paddingLeft: 20, lineHeight: '26px' };
  return (
    <div className="stack">
      <S t="เก็บอะไรบ้าง">
        <ul style={ul}>
          <li>ชื่อผู้รับ เบอร์โทร ที่อยู่จัดส่ง และข้อความที่ฝากถึงร้าน</li>
          <li>รายการสินค้า ยอดเงิน และรูปสลิปโอนเงิน</li>
          <li>ถ้าคุยกับร้านทาง LINE: ชื่อ รูปโปรไฟล์ และข้อความล่าสุดที่ส่งหาร้าน</li>
        </ul>
      </S>
      <S t="ใช้ทำอะไร"><p>ใช้จัดส่งสินค้า ตรวจการโอนเงิน และติดต่อเรื่องออเดอร์นี้ ระบบเลขาแม่ค้าไม่ขายข้อมูลและไม่นำไปโฆษณา</p></S>
      <S t="ใครเห็นข้อมูล">
        <ul style={ul}>
          <li>{shopLabel} ซึ่งเป็นผู้ดูแลข้อมูล (ร้านอื่นมองไม่เห็น) และบริษัทขนส่งที่ร้านใช้</li>
          <li>เลขาแม่ค้า เป็นผู้ให้บริการระบบแก่ร้าน เข้าถึงเฉพาะเมื่อจำเป็นต้องดูแลระบบ</li>
          <li>ข้อมูลเก็บบนระบบคลาวด์ Supabase ในสหภาพยุโรป เบอร์โทรและที่อยู่ถูกเข้ารหัสไว้</li>
        </ul>
      </S>
      <S t="เก็บนานแค่ไหน">
        <ul style={ul}>
          <li>เบอร์โทร ที่อยู่ และรูปสลิป ลบอัตโนมัติเมื่อครบ 90 วันหลังร้านส่งของหรือยกเลิกออเดอร์</li>
          <li>ชื่อ ข้อความฝากถึงร้าน รายการสินค้า และยอดเงิน เก็บต่อเป็นประวัติการขายของร้าน</li>
        </ul>
      </S>
      <S t="สิทธิ์ของคุณ">
        <p>ขอดู แก้ไข หรือลบข้อมูลได้ โดยติดต่อ{shopLabel}{shopPhone ? <> โทร <a href={`tel:${shopPhone}`}>{shopPhone}</a></> : ' ทางแชทหรือเบอร์โทรของร้าน'} และร้องเรียนต่อสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล (PDPC) ได้</p>
      </S>
    </div>
  );
}

export function PrivacyLink({ shopName, shopPhone, pre }: { shopName?: string; shopPhone?: string | null; pre: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="small muted center">🔒 {pre}{' '}
        <button type="button" onClick={() => setOpen(true)} style={{ background: 'none', border: 0, padding: '12px 4px', margin: '-12px 0', color: 'var(--primary-text)', textDecoration: 'underline', font: 'inherit', cursor: 'pointer' }}>อ่านวิธีดูแลข้อมูลของคุณ</button>
      </p>
      {open && <Sheet title="การดูแลข้อมูลส่วนตัว" onClose={() => setOpen(false)}><PrivacyText shopName={shopName} shopPhone={shopPhone} /></Sheet>}
    </>
  );
}

/* ---------- จำที่อยู่ในเครื่องนี้ (เฉพาะเมื่อลูกค้าติ๊ก) ---------- */
export interface Cust { name: string; phone: string; address: string }
const KEY = 'lekha-cust-ok';
export function savedCust(): Cust | null {
  localStorage.removeItem('lekha-cust'); // รุ่นเก่าจำให้เองโดยไม่ได้ถาม
  try { return JSON.parse(localStorage.getItem(KEY) || 'null') as Cust | null; } catch { return null; }
}
export function keepCust(on: boolean, c: Cust) {
  if (on) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY);
}
export function RememberMe({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return <label className={`check ${on ? 'on' : ''}`}><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span>จำข้อมูลผู้รับไว้ในเครื่องนี้ ครั้งหน้าไม่ต้องกรอกใหม่<br /><span className="caption">อย่าติ๊กถ้าใช้เครื่องของคนอื่น</span></span></label>;
}
