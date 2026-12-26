import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { callFn, errText, supabase } from '../lib/supabase';
import { baht, digits, fmtPhone, phoneOk } from '../lib/format';
import type { PublicShop } from '../lib/types';
import { PrivacyLink, RememberMe, keepCust, savedCust, type Cust } from '../components/Privacy';
import { Icon, Sheet, Spinner, toast, withBusy } from '../components/ui';

type Cart = Record<string, number>;
export interface SavedOrder { id: string; token: string; no: number; total: number; at: string }

export default function Store() {
  const { slug = '' } = useParams();
  const nav = useNavigate();
  const [shop, setShop] = useState<PublicShop | null | undefined>(undefined);
  const [cart, setCart] = useState<Cart>(() => JSON.parse(localStorage.getItem(`lekha-cart-${slug}`) || '{}'));
  const [checkout, setCheckout] = useState(false);
  const mine: SavedOrder[] = JSON.parse(localStorage.getItem(`lekha-orders-${slug}`) || '[]');

  useEffect(() => {
    supabase.rpc('get_shop', { p_slug: slug }).then(({ data, error }) => {
      if (error) { toast(errText(error), true); setShop(null); return; }
      const d = data as PublicShop | null;
      // shop not paid yet = same as closed for customers
      setShop(d ? { ...d, open: d.open && d.active !== false, active: d.active !== false } : null);
      if (data) document.title = `${(data as PublicShop).name} · สั่งซื้อออนไลน์`;
    });
  }, [slug]);
  useEffect(() => { localStorage.setItem(`lekha-cart-${slug}`, JSON.stringify(cart)); }, [cart, slug]);

  const lines = useMemo(() => (shop?.products ?? []).filter((p) => cart[p.id] > 0).map((p) => ({ p, qty: cart[p.id] })), [shop, cart]);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + l.qty * Number(l.p.price), 0);

  if (shop === undefined) return <Spinner text="กำลังเปิดร้าน…" />;
  if (shop === null) return <div className="page"><div className="empty"><div className="ico">🔍</div><h2>ไม่พบร้านนี้</h2><p style={{ marginTop: 8 }}>ลิงก์อาจพิมพ์ผิด หรือร้านเปลี่ยนลิงก์แล้ว ลองขอลิงก์ใหม่จากร้าน</p></div></div>;

  const setQty = (id: string, q: number, max: number | null) => {
    const n = Math.max(0, Math.min(q, max ?? 999));
    if (max != null && q > max) toast(`สินค้านี้เหลือ ${max} ชิ้น`, true);
    setCart((c) => ({ ...c, [id]: n }));
  };

  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          {shop.logo_url ? <img className="logo" src={shop.logo_url} alt="" /> : <span className="logo" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--primary)' }}><Icon name="store" /></span>}
          <div className="grow"><div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 18 }}>{shop.name}</div>
            {shop.phone && <a className="caption" href={`tel:${shop.phone}`} style={{ color: 'var(--ink-muted)' }}>โทร {fmtPhone(shop.phone)}</a>}</div>
        </div>
      </header>
      <main className="page stack">
        {!shop.open && <div className="alert warn" role="status"><span>⏸</span><span>{shop.active === false ? 'ร้านยังไม่เปิดรับออเดอร์ทางเว็บ ดูสินค้าได้ หากต้องการสั่ง ติดต่อร้านโดยตรงนะคะ' : 'ร้านปิดรับออเดอร์ชั่วคราว ดูสินค้าได้ แต่ยังสั่งไม่ได้'}</span></div>}
        {shop.note && <div className="alert info"><span>📢</span><span style={{ whiteSpace: 'pre-line' }}>{shop.note}</span></div>}
        {mine.length > 0 && (
          <details className="card flat">
            <summary style={{ cursor: 'pointer', fontWeight: 600, minHeight: 44, display: 'flex', alignItems: 'center' }}>ออเดอร์ของฉัน ({mine.length})</summary>
            <div className="list" style={{ marginTop: 8 }}>
              {mine.slice(0, 10).map((o) => <Link key={o.id} to={`/o/${o.id}/${o.token}`} className="li" style={{ textDecoration: 'none', color: 'inherit' }}><span className="grow">ออเดอร์ #{o.no}</span><span className="price">{baht(o.total)}</span><span>›</span></Link>)}
            </div>
          </details>
        )}
        {shop.products.length === 0 ? <div className="empty"><div className="ico">🛍️</div><p>ร้านยังไม่ได้ลงสินค้า</p></div> : (
          <div className="pgrid">
            {shop.products.map((p) => {
              const q = cart[p.id] ?? 0;
              const out = p.stock === 0;
              return (
                <div key={p.id} className="pcard">
                  {p.image_url ? <img className="img" src={p.image_url} alt={p.name} loading="lazy" /> : <div className="img" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-muted)' }}><Icon name="box" size={40} /></div>}
                  <div className="body">
                    <div className="name">{p.name}</div>
                    {p.detail && <div className="caption" style={{ whiteSpace: 'pre-line' }}>{p.detail}</div>}
                    <div className="between" style={{ marginTop: 'auto' }}>
                      <span className="price" style={{ fontSize: 18 }}>{baht(p.price)}</span>
                      {p.stock != null && p.stock > 0 && p.stock <= 5 && <span className="caption" style={{ color: 'var(--secondary-text)', fontWeight: 600 }}>เหลือ {p.stock}</span>}
                    </div>
                    {out ? <button className="btn btn-outline btn-sm" disabled>สินค้าหมด</button>
                      : q === 0 ? <button className="btn btn-primary btn-sm" disabled={!shop.open} onClick={() => setQty(p.id, 1, p.stock)}><Icon name="plus" size={18} />ใส่ตะกร้า</button>
                      : (
                        <div className="stepper">
                          <button aria-label={`ลด ${p.name}`} onClick={() => setQty(p.id, q - 1, p.stock)}>−</button>
                          <span aria-live="polite">{q}</span>
                          <button aria-label={`เพิ่ม ${p.name}`} disabled={p.stock != null && q >= p.stock} onClick={() => setQty(p.id, q + 1, p.stock)}>+</button>
                        </div>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="caption center" style={{ marginTop: 32 }}>ร้านค้านี้ใช้ <b>เลขาแม่ค้า</b></p>
      </main>
      {count > 0 && shop.open && (
        <div className="cartbar"><div className="cartbar-in">
          <button className="btn btn-primary btn-block btn-lg" onClick={() => setCheckout(true)}>
            <Icon name="cart" /><span className="grow" style={{ textAlign: 'left' }}>ดูตะกร้า · {count} ชิ้น</span><span className="price">{baht(subtotal)}</span>
          </button>
        </div></div>
      )}
      {checkout && <Checkout shop={shop} lines={lines} subtotal={subtotal} onClose={() => setCheckout(false)} setQty={setQty}
        onDone={(o) => {
          setCart({});
          localStorage.setItem(`lekha-orders-${slug}`, JSON.stringify([o, ...mine].slice(0, 30)));
          nav(`/o/${o.id}/${o.token}`);
        }} />}
    </>
  );
}

function Checkout({ shop, lines, subtotal, onClose, onDone, setQty }: {
  shop: PublicShop; lines: { p: PublicShop['products'][number]; qty: number }[]; subtotal: number;
  onClose: () => void; onDone: (o: SavedOrder) => void; setQty: (id: string, q: number, max: number | null) => void;
}) {
  const [saved] = useState(savedCust);
  const [c, setC] = useState<Cust>(saved ?? { name: '', phone: '', address: '' });
  const [keep, setKeep] = useState(Boolean(saved));
  const [delivery, setDelivery] = useState<'ship' | 'pickup'>(shop.allow_ship ? 'ship' : 'pickup');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const fee = delivery === 'ship' ? (shop.free_ship_min && subtotal >= Number(shop.free_ship_min) ? 0 : Number(shop.ship_fee)) : 0;
  const errs = { name: !c.name.trim(), phone: !phoneOk(c.phone), address: delivery === 'ship' && c.address.trim().length < 10 };

  async function place() {
    setTried(true);
    if (errs.name || errs.phone || errs.address) return toast('กรอกข้อมูลให้ครบก่อน ดูช่องสีแดง', true);
    setBusy(true);
    try {
      const out = await withBusy('กำลังส่งออเดอร์…', async () => {
        const { data, error } = await supabase.rpc('place_order', {
          p_slug: shop.slug, p_items: lines.map((l) => ({ id: l.p.id, qty: l.qty })), p_name: c.name.trim(), p_phone: digits(c.phone),
          p_address: delivery === 'ship' ? c.address.trim() : null, p_delivery: delivery, p_note: note.trim() || null,
        });
        if (error) throw error;
        return data as { id: string; token: string; no: number; total: number };
      });
      callFn('line-notify', { kind: 'new', id: out.id, token: out.token }).catch(() => {});
      keepCust(keep, { name: c.name.trim(), phone: digits(c.phone), address: c.address.trim() });
      onDone({ ...out, at: new Date().toISOString() });
    } catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  }

  return (
    <Sheet title="ยืนยันการสั่งซื้อ" onClose={onClose}>
      <div className="stack">
        <div className="card list" style={{ padding: '4px 16px' }}>
          {lines.map(({ p, qty }) => (
            <div key={p.id} className="li">
              <span className="grow">{p.name}<br /><span className="small muted">{baht(p.price)} × {qty}</span></span>
              <div className="stepper" style={{ width: 128 }}>
                <button aria-label={`ลด ${p.name}`} onClick={() => setQty(p.id, qty - 1, p.stock)}>−</button><span>{qty}</span>
                <button aria-label={`เพิ่ม ${p.name}`} disabled={p.stock != null && qty >= p.stock} onClick={() => setQty(p.id, qty + 1, p.stock)}>+</button>
              </div>
            </div>
          ))}
        </div>
        {(shop.allow_ship && shop.allow_pickup) && (
          <div className="stack-sm">
            <span className="label" style={{ fontSize: 14, fontWeight: 500 }}>รับสินค้ายังไง</span>
            <label className={`check ${delivery === 'ship' ? 'on' : ''}`}><input type="radio" name="dl" checked={delivery === 'ship'} onChange={() => setDelivery('ship')} />🚚 ส่งพัสดุถึงบ้าน {Number(shop.ship_fee) > 0 ? `(ค่าส่ง ${baht(shop.ship_fee)})` : '(ส่งฟรี)'}</label>
            <label className={`check ${delivery === 'pickup' ? 'on' : ''}`}><input type="radio" name="dl" checked={delivery === 'pickup'} onChange={() => setDelivery('pickup')} />🏪 มารับเองที่ร้าน</label>
          </div>
        )}
        <label className="field"><span className="label">ชื่อผู้รับ</span><input className={`input ${tried && errs.name ? 'bad' : ''}`} autoComplete="name" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />{tried && errs.name && <div className="err">กรอกชื่อ</div>}</label>
        <label className="field"><span className="label">เบอร์โทร</span><input className={`input ${tried && errs.phone ? 'bad' : ''}`} type="tel" inputMode="numeric" autoComplete="tel" placeholder="เช่น 081-234-5678" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} />{tried && errs.phone && <div className="err">เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก</div>}</label>
        {delivery === 'ship' && (
          <label className="field"><span className="label">ที่อยู่จัดส่ง</span><textarea className={`textarea ${tried && errs.address ? 'bad' : ''}`} autoComplete="street-address" placeholder="บ้านเลขที่ ซอย ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์" value={c.address} onChange={(e) => setC({ ...c, address: e.target.value })} />{tried && errs.address && <div className="err">กรอกที่อยู่ให้ครบ</div>}</label>
        )}
        <RememberMe on={keep} set={setKeep} />
        <label className="field"><span className="label">ฝากถึงร้าน (ไม่บังคับ)</span><input className="input" maxLength={300} placeholder="เช่น ไม่เผ็ด / ห่อของขวัญ" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="card list" style={{ padding: '4px 16px' }}>
          <div className="li"><span className="grow muted">ค่าสินค้า</span><span>{baht(subtotal)}</span></div>
          {delivery === 'ship' && <div className="li"><span className="grow muted">ค่าส่ง</span><span>{fee === 0 ? 'ฟรี' : baht(fee)}</span></div>}
          <div className="li"><span className="grow" style={{ fontWeight: 600 }}>ยอดที่ต้องโอน</span><span className="price" style={{ fontSize: 22 }}>{baht(subtotal + fee)}</span></div>
        </div>
        <button className="btn btn-primary btn-block btn-lg" disabled={busy || lines.length === 0} onClick={place}>{busy ? <><span className="spin" />กำลังส่งออเดอร์…</> : 'ยืนยันสั่งซื้อ · ไปหน้าจ่ายเงิน'}</button>
        <p className="caption center">ขั้นต่อไป: สแกน QR จ่ายเงิน แล้วแนบสลิป</p>
        <PrivacyLink pre="ใช้ข้อมูลเพื่อส่งของและติดต่อเรื่องออเดอร์" shopName={shop.name} shopPhone={shop.phone} />
      </div>
    </Sheet>
  );
}
