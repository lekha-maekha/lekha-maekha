import { useEffect, useMemo, useState } from 'react';
import { useAuth, orderUrl } from '../lib/auth';
import { callAuthFn, errText, supabase } from '../lib/supabase';
import { baht, digits, phoneOk, thDate } from '../lib/format';
import type { LineUser, Product } from '../lib/types';
import { Icon, Sheet, Spinner, copyText, toast, withBusy } from './ui';

/** Seller opens a bill for a customer who ordered in the chat, and sends it into that chat. */
export default function BillForm({ onClose, onDone, lineOn }: { onClose: () => void; onDone: () => void; lineOn: boolean }) {
  const { shop } = useAuth();
  const [users, setUsers] = useState<LineUser[] | null>(null);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [delivery, setDelivery] = useState<'ship' | 'pickup'>(shop?.allow_ship ? 'ship' : 'pickup');
  const [fee, setFee] = useState(String(shop?.ship_fee ?? 0));
  const [more, setMore] = useState(false);
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [addr, setAddr] = useState('');
  const [tried, setTried] = useState(false);

  useEffect(() => {
    supabase.from('products').select('*').eq('active', true).order('sort').order('created_at').then(({ data }) => setProducts((data as Product[]) ?? []));
    if (lineOn) supabase.from('line_users').select('*').order('last_seen_at', { ascending: false }).limit(60).then(({ data }) => setUsers((data as LineUser[]) ?? []));
    else setUsers([]);
  }, [lineOn]);

  const lines = useMemo(() => (products ?? []).filter((p) => (qty[p.id] ?? 0) > 0), [products, qty]);
  const sub = lines.reduce((s, p) => s + Number(p.price) * qty[p.id], 0);
  const shipFee = delivery === 'ship' ? Math.max(0, Number(fee) || 0) : 0;
  const shownUsers = (users ?? []).filter((u) => !q.trim() || (u.display_name ?? '').toLowerCase().includes(q.trim().toLowerCase()));
  const picked = users?.find((u) => u.user_id === who);
  const phoneBad = phone.trim() !== '' && !phoneOk(phone);

  async function submit() {
    setTried(true);
    if (!lines.length) return toast('เลือกสินค้าอย่างน้อย 1 ชิ้น', true);
    if (phoneBad) return toast('เบอร์โทรไม่ถูกต้อง', true);
    let o: { id: string; token: string; no: number; total: number };
    try {
      o = await withBusy('กำลังสร้างบิล…', async () => {
        const { data, error } = await supabase.rpc('create_bill', {
          p_items: lines.map((p) => ({ id: p.id, qty: qty[p.id] })), p_line_user: who, p_name: name.trim() || null,
          p_phone: phone.trim() ? digits(phone) : null, p_address: addr.trim() || null, p_delivery: delivery, p_ship_fee: shipFee, p_note: null,
        });
        if (error) throw error;
        return data as { id: string; token: string; no: number; total: number };
      });
    } catch (e) { toast(errText(e), true); return; }
    const linkMsg = `บิลออเดอร์ #${o.no} ยอด ${baht(o.total)}\nกรอกที่อยู่และสแกน QR จ่ายเงินได้ที่ลิงก์นี้ค่ะ 👇\n${orderUrl(o.id, o.token)}`;
    if (who) {
      try {
        await withBusy('กำลังส่งบิลเข้าแชท…', () => callAuthFn('line-notify', { kind: 'bill', order_id: o.id }));
        toast(`ส่งบิล #${o.no} เข้าแชท ${picked?.display_name ?? ''} แล้ว`);
      } catch (e) {
        // the bill exists already: never make the seller create it twice
        await copyText(linkMsg, '');
        toast(`สร้างบิล #${o.no} แล้ว แต่ส่งเข้า LINE ไม่ได้ (${errText(e)}) — คัดลอกลิงก์บิลไว้แล้ว วางในแชทลูกค้าได้เลย`, true);
      }
    } else await copyText(linkMsg, `สร้างบิล #${o.no} แล้ว คัดลอกข้อความแล้ว วางในแชทลูกค้าได้เลย`);
    onDone();
  }

  return (
    <Sheet title="เปิดบิลให้ลูกค้า" onClose={onClose}>
      {!products || !users ? <Spinner /> : (
        <div className="stack">
          <div className="stack-sm">
            <span className="label" style={{ fontSize: 14, fontWeight: 500 }}>1. ส่งบิลให้ใคร</span>
            {lineOn ? (
              <>
                {users.length > 5 && <input className="input" type="search" placeholder="ค้นหาชื่อลูกค้าใน LINE" value={q} onChange={(e) => setQ(e.target.value)} />}
                <div className="list card" style={{ padding: '0 12px', maxHeight: 280, overflowY: 'auto' }}>
                  {shownUsers.map((u) => (
                    <label key={u.user_id} className="li" style={{ cursor: 'pointer' }}>
                      <input type="radio" name="who" checked={who === u.user_id} onChange={() => setWho(u.user_id)} style={{ width: 22, height: 22, accentColor: 'var(--primary)' }} />
                      {u.picture_url ? <img src={u.picture_url} alt="" style={{ width: 40, height: 40, borderRadius: '50%' }} /> : <span className="thumb" style={{ width: 40, height: 40, borderRadius: '50%' }}>👤</span>}
                      <span className="grow"><b>{u.display_name ?? 'ลูกค้า'}</b><br /><span className="caption">{u.last_text ? `“${u.last_text}” · ` : ''}{thDate(u.last_seen_at, true)}</span></span>
                    </label>
                  ))}
                  {shownUsers.length === 0 && <p className="small muted" style={{ padding: '12px 0' }}>{users.length ? 'ไม่พบชื่อที่ค้นหา' : 'ยังไม่มีลูกค้าทักแชทเข้ามา (รายชื่อจะขึ้นเมื่อลูกค้าส่งข้อความหาร้าน)'}</p>}
                  <label className="li" style={{ cursor: 'pointer' }}>
                    <input type="radio" name="who" checked={who === null} onChange={() => setWho(null)} style={{ width: 22, height: 22, accentColor: 'var(--primary)' }} />
                    <span className="grow small">ไม่เลือก — สร้างบิลแล้วคัดลอกลิงก์ไปส่งเอง</span>
                  </label>
                </div>
              </>
            ) : <div className="alert info"><span>ℹ️</span><span>ยังไม่ได้เชื่อม LINE OA — ระบบจะสร้างลิงก์บิลให้คัดลอกไปส่งในแชทเอง (เชื่อม LINE OA ได้ที่เมนู “ร้านค้า” เพื่อส่งบิลเข้าแชทอัตโนมัติ)</span></div>}
          </div>

          <div className="stack-sm">
            <span className="label" style={{ fontSize: 14, fontWeight: 500 }}>2. สินค้า</span>
            {products.length === 0 ? <p className="small muted">ยังไม่มีสินค้า เพิ่มสินค้าที่เมนู “สินค้า” ก่อน</p> : (
              <div className="card list" style={{ padding: '0 12px' }}>
                {products.map((p) => {
                  const n = qty[p.id] ?? 0;
                  return (
                    <div key={p.id} className="li">
                      <span className="grow">{p.name}<br /><span className="small muted">{baht(p.price)}{p.stock != null ? ` · เหลือ ${p.stock}` : ''}</span></span>
                      <div className="stepper" style={{ width: 128 }}>
                        <button aria-label={`ลด ${p.name}`} disabled={n === 0} onClick={() => setQty({ ...qty, [p.id]: n - 1 })}>−</button><span>{n}</span>
                        <button aria-label={`เพิ่ม ${p.name}`} disabled={p.stock != null && n >= p.stock} onClick={() => setQty({ ...qty, [p.id]: n + 1 })}>+</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {tried && !lines.length && <div className="err small" style={{ color: 'var(--danger)' }}>เลือกสินค้าอย่างน้อย 1 ชิ้น</div>}
          </div>

          <div className="stack-sm">
            <span className="label" style={{ fontSize: 14, fontWeight: 500 }}>3. การส่ง</span>
            <div className="row">
              <label className={`check grow ${delivery === 'ship' ? 'on' : ''}`}><input type="radio" name="bd" checked={delivery === 'ship'} onChange={() => setDelivery('ship')} />🚚 ส่งพัสดุ</label>
              <label className={`check grow ${delivery === 'pickup' ? 'on' : ''}`}><input type="radio" name="bd" checked={delivery === 'pickup'} onChange={() => setDelivery('pickup')} />🏪 รับเอง</label>
            </div>
            {delivery === 'ship' && <label className="field"><span className="label">ค่าส่ง</span><div className="input-group"><input className="input" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.]/g, ''))} /><span className="addon">บาท</span></div></label>}
          </div>

          {!more ? <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start', paddingLeft: 0, whiteSpace: 'normal', textAlign: 'left', height: 'auto', padding: '8px 0' }} onClick={() => setMore(true)}>+ ใส่ชื่อ เบอร์ ที่อยู่ลูกค้าเอง (ไม่บังคับ — ลูกค้ากรอกเองในลิงก์ได้)</button> : (
            <div className="stack">
              <label className="field"><span className="label">ชื่อลูกค้า</span><input className="input" value={name} placeholder={picked?.display_name ?? ''} onChange={(e) => setName(e.target.value)} /></label>
              <label className="field"><span className="label">เบอร์โทร</span><input className={`input ${phoneBad ? 'bad' : ''}`} type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
              {delivery === 'ship' && <label className="field"><span className="label">ที่อยู่จัดส่ง</span><textarea className="textarea" value={addr} onChange={(e) => setAddr(e.target.value)} /></label>}
            </div>
          )}

          <div className="card list" style={{ padding: '4px 16px' }}>
            <div className="li"><span className="grow muted">ค่าสินค้า</span><span>{baht(sub)}</span></div>
            {delivery === 'ship' && <div className="li"><span className="grow muted">ค่าส่ง</span><span>{shipFee ? baht(shipFee) : 'ฟรี'}</span></div>}
            <div className="li"><span className="grow" style={{ fontWeight: 600 }}>ยอดบิล</span><span className="price" style={{ fontSize: 22 }}>{baht(sub + shipFee)}</span></div>
          </div>
          <button className={`btn btn-block btn-lg ${who ? '' : 'btn-primary'}`} style={who ? { background: '#06c755', color: '#fff' } : undefined} onClick={submit}>
            <Icon name={who ? 'share' : 'copy'} />{who ? `ส่งบิลเข้าแชท ${picked?.display_name ?? ''}` : 'สร้างบิลแล้วคัดลอกลิงก์'}
          </button>
        </div>
      )}
    </Sheet>
  );
}
