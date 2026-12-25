import { shopUrl } from '../lib/auth';
import type { Shop } from '../lib/types';
import { Icon, QrImg, copyText, qrDataUrl } from './ui';

export default function ShareShop({ shop, showGuide = false }: { shop: Shop; showGuide?: boolean }) {
  const url = shopUrl(shop.slug);
  async function saveQr() {
    const a = document.createElement('a');
    a.href = await qrDataUrl(url);
    a.download = `QR-ร้าน-${shop.name}.png`;
    a.click();
  }
  const lineShare = `https://line.me/R/share?text=${encodeURIComponent(`สั่งซื้อสินค้าร้าน ${shop.name} ได้ที่นี่เลย 👇\n${url}`)}`;
  return (
    <div className="card stack">
      <div>
        <h3>ลิงก์หน้าร้านของคุณ</h3>
        <p className="small muted">ลูกค้ากดลิงก์นี้แล้วเลือกสินค้า สั่ง และจ่ายเงินได้เอง</p>
      </div>
      <div className="link-box"><span className="grow">{url}</span></div>
      <div className="row">
        <button className="btn btn-primary grow" onClick={() => copyText(url, 'คัดลอกลิงก์ร้านแล้ว')}><Icon name="copy" size={20} />คัดลอกลิงก์</button>
        <a className="btn btn-outline grow" href={lineShare} target="_blank" rel="noreferrer"><Icon name="share" size={20} />ส่งทาง LINE</a>
      </div>
      <div style={{ paddingTop: 8 }}><QrImg text={url} alt={`QR หน้าร้าน ${shop.name}`} /><p className="caption center" style={{ marginTop: 6 }}>พิมพ์ QR นี้ติดหน้าร้าน หรือส่งให้ลูกค้าสแกน</p></div>
      <div className="row">
        <button className="btn btn-outline grow" onClick={saveQr}><Icon name="download" size={20} />บันทึกรูป QR</button>
        <a className="btn btn-outline grow" href={url} target="_blank" rel="noreferrer"><Icon name="open" size={20} />ดูหน้าร้าน</a>
      </div>
      {showGuide && <LineGuide />}
    </div>
  );
}

export function LineGuide() {
  return (
    <details className="card flat" style={{ background: 'var(--primary-soft)', borderColor: 'transparent' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--primary-text)', minHeight: 44, display: 'flex', alignItems: 'center' }}>วิธีใส่ลิงก์ร้านในเมนู LINE OA (2 นาที)</summary>
      <ol className="guide">
        <li>กด <b>คัดลอกลิงก์</b> ด้านบน</li>
        <li>เปิดแอป <b>LINE Official Account</b> แล้วเลือกบัญชีร้าน</li>
        <li>ไปที่ <b>หน้าหลัก → ริชเมนู</b> แล้วกดสร้าง หรือแก้เมนูเดิม</li>
        <li>เลือกปุ่มที่จะใช้ ตั้ง <b>แอคชัน = ลิงก์</b> แล้ววางลิงก์ร้าน ตั้งชื่อปุ่มว่า “สั่งซื้อสินค้า”</li>
        <li>กด <b>บันทึก</b> แล้วลองกดเมนูในแชทดู</li>
      </ol>
      <p className="small muted" style={{ marginTop: 12 }}>ยังไม่มี LINE OA? ส่งลิงก์ร้านในแชท หรือโพสต์ใน Facebook ได้เลย</p>
    </details>
  );
}
