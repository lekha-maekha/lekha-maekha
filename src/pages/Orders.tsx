import { useEffect, useMemo, useState } from 'react';
import { orderUrl } from '../lib/auth';
import { callAuthFn, errText, supabase } from '../lib/supabase';
import { STATUS_ICON, STATUS_LABEL, baht, fmtPhone, thDate } from '../lib/format';
import type { Order, OrderStatus } from '../lib/types';
import type { OrdersState } from './Shell';
import { Icon, Sheet, Spinner, ask, copyText, toast, withBusy } from '../components/ui';
import BillForm from '../components/BillForm';

type Tab = 'todo' | 'pending' | 'shipped' | 'cancelled' | 'all';
const TABS: [Tab, string][] = [['todo', 'ต้องทำ'], ['pending', 'รอโอน'], ['shipped', 'ส่งแล้ว'], ['cancelled', 'ยกเลิก'], ['all', 'ทั้งหมด']];
const inTab = (o: Order, t: Tab) => t === 'all' || (t === 'todo' ? o.status === 'slip' || o.status === 'paid' : o.status === t);

export default function Orders({ st }: { st: OrdersState }) {
  const [tab, setTab] = useState<Tab>('todo');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Order | null>(null);
  const [bill, setBill] = useState(false);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/[-\s]/g, '');
    return st.orders.filter((o) => inTab(o, tab)).filter((o) => !s || o.customer_name.toLowerCase().includes(s) || (o.phone ?? '').includes(s) || String(o.no) === s.replace('#', ''));
  }, [st.orders, tab, q]);

  useEffect(() => { if (open) { const fresh = st.orders.find((o) => o.id === open.id); if (fresh && fresh !== open) setOpen(fresh); } }, [st.orders]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st.loaded) return <Spinner text="กำลังโหลดออเดอร์…" />;

  return (
    <div className="stack">
      <div className="between"><h1>ออเดอร์</h1><button className="btn btn-primary btn-sm" onClick={() => setBill(true)}><Icon name="plus" size={20} />เปิดบิล</button></div>
      <div className="chips" role="tablist">
        {TABS.map(([k, l]) => {
          const n = st.orders.filter((o) => inTab(o, k)).length;
          return <button key={k} role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}{k !== 'all' && n > 0 && <span className="n">{n}</span>}</button>;
        })}
      </div>
      <input className="input" type="search" placeholder="ค้นหาชื่อลูกค้า เบอร์โทร หรือเลขออเดอร์" value={q} onChange={(e) => setQ(e.target.value)} />
      {list.length === 0 ? (
        <div className="empty"><div className="ico">{tab === 'todo' ? '🎉' : '📭'}</div>
          <p>{tab === 'todo' ? 'ไม่มีงานค้าง ตรวจสลิปและส่งของครบแล้ว' : q ? 'ไม่พบออเดอร์ที่ค้นหา' : 'ยังไม่มีออเดอร์ในหมวดนี้'}</p></div>
      ) : list.map((o) => (
        <button key={o.id} className="card card-tap" style={{ textAlign: 'left', width: '100%' }} onClick={() => setOpen(o)}>
          <div className="between">
            <span style={{ fontWeight: 600 }}>#{o.no} · {o.customer_name}{o.line_user_id && <span title="ลูกค้าใน LINE" style={{ color: '#06c755' }}> 💬</span>}</span>
            <span className="price">{baht(o.total)}</span>
          </div>
          <div className="small muted" style={{ marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {o.items.map((i) => `${i.name} ×${i.qty}`).join(', ')}
          </div>
          <div className="between" style={{ marginTop: 8 }}>
            <span className={`pill ${o.status}`}>{STATUS_ICON[o.status]} {STATUS_LABEL[o.status]}</span>
            <span className="caption">{thDate(o.created_at, true)}</span>
          </div>
        </button>
      ))}
      {open && <OrderDetail o={open} lineOn={st.lineOn} onClose={() => setOpen(null)} onChanged={(x) => { st.patch(x); setOpen(x); }} />}
      {bill && <BillForm lineOn={st.lineOn} onClose={() => setBill(false)} onDone={() => { setBill(false); setTab('pending'); st.reload(); }} />}
    </div>
  );
}

function OrderDetail({ o, lineOn, onClose, onChanged }: { o: Order; lineOn: boolean; onClose: () => void; onChanged: (o: Order) => void }) {
  const [slipUrl, setSlipUrl] = useState<string | null>(null);
  const [tracking, setTracking] = useState(o.tracking ?? '');

  useEffect(() => {
    setSlipUrl(null);
    if (o.slip_path) supabase.storage.from('slips').createSignedUrl(o.slip_path, 3600).then(({ data }) => setSlipUrl(data?.signedUrl ?? null));
  }, [o.slip_path]);

  async function setStatus(status: OrderStatus, extra: Partial<Order> = {}, done = 'บันทึกแล้ว') {
    try {
      const out = await withBusy('กำลังบันทึก…', async () => {
        const { data, error } = await supabase.from('orders').update({ status, ...extra }).eq('id', o.id).select().single();
        if (error) throw error;
        return { ...(data as Order), phone: o.phone, address: o.address }; // เบอร์/ที่อยู่เข้ารหัสอยู่ในฐานข้อมูล ใช้ที่ถอดไว้แล้ว
      });
      onChanged(out);
      toast(done);
      // tell the customer in the shop's LINE chat (only when the order came from LINE)
      if (out.line_user_id && status !== 'pending') callAuthFn('line-notify', { kind: 'status', order_id: out.id }).catch((e) => toast(errText(e), true));
    } catch (e) { toast(errText(e), true); }
  }
  async function resendBill() {
    try { await withBusy('กำลังส่งบิลเข้าแชท…', () => callAuthFn('line-notify', { kind: 'bill', order_id: o.id })); toast('ส่งบิลเข้าแชทลูกค้าแล้ว'); }
    catch (e) { toast(errText(e), true); }
  }

  async function forget() {
    if (!await ask({ title: 'ลบเบอร์และที่อยู่ลูกค้าคนนี้?', text: 'ใช้เมื่อลูกค้าขอให้ลบข้อมูล เบอร์และที่อยู่จะหายทันที รูปสลิปจะถูกลบภายในคืนนี้ กู้คืนไม่ได้\nชื่อและยอดขายยังอยู่', ok: 'ลบข้อมูล', tone: 'danger' })) return;
    try {
      await withBusy('กำลังลบข้อมูล…', async () => { const { error } = await supabase.rpc('forget_customer', { p_id: o.id }); if (error) throw error; });
      onChanged({ ...o, phone: null, address: null, purged_at: new Date().toISOString() });
      toast('ลบเบอร์และที่อยู่แล้ว');
    } catch (e) { toast(errText(e), true); }
  }

  const link = orderUrl(o.id, o.token);
  const msg = o.status === 'shipped'
    ? `ร้านส่งของออเดอร์ #${o.no} แล้วค่ะ${o.tracking ? `\nเลขพัสดุ: ${o.tracking}` : ''}\nดูรายละเอียด: ${link}`
    : o.status === 'pending'
      ? `ออเดอร์ #${o.no} ยอดชำระ ${baht(o.total)}\nสแกน QR จ่ายและแนบสลิปได้ที่ลิงก์นี้ค่ะ 👇\n${link}`
      : `ได้รับออเดอร์ #${o.no} แล้วค่ะ ขอบคุณที่อุดหนุนนะคะ\nดูสถานะ: ${link}`;

  return (
    <Sheet title={`ออเดอร์ #${o.no}`} onClose={onClose}>
      <div className="stack">
        <div className="between"><span className={`pill ${o.status}`}>{STATUS_ICON[o.status]} {STATUS_LABEL[o.status]}</span><span className="caption">{thDate(o.created_at, true)}</span></div>

        {o.status === 'slip' && (
          <div className="card flat stack" style={{ background: 'var(--secondary-soft)', borderColor: 'transparent' }}>
            <h3>ตรวจสลิป — ยอดที่ต้องได้ {baht(o.total)}</h3>
            {slipUrl ? <a href={slipUrl} target="_blank" rel="noreferrer"><img src={slipUrl} alt="สลิปโอนเงิน" style={{ maxHeight: 420, margin: '0 auto', borderRadius: 12 }} /></a> : <Spinner text="กำลังโหลดสลิป…" />}
            <p className="small">ดูยอดเงินในสลิป และเช็คว่าเงินเข้าบัญชีจริงในแอปธนาคาร</p>
            <button className="btn btn-success btn-block btn-lg" onClick={() => setStatus('paid', {}, 'ยืนยันรับเงินแล้ว')}><Icon name="check" />เงินเข้าแล้ว ยืนยันออเดอร์</button>
            <button className="btn btn-outline btn-block" onClick={async () => {
              if (await ask({ title: 'สลิปไม่ถูกต้อง?', text: 'ออเดอร์จะกลับไปเป็น “รอลูกค้าโอน” ให้ลูกค้าแนบสลิปใหม่ได้\nอย่าลืมแจ้งลูกค้าในแชทด้วย', ok: 'ใช่ สลิปไม่ถูกต้อง' })) setStatus('pending', {}, 'เปลี่ยนเป็นรอลูกค้าโอนแล้ว');
            }}>สลิปไม่ถูกต้อง</button>
          </div>
        )}

        {o.status === 'paid' && (
          <div className="card flat stack" style={{ background: 'var(--primary-soft)', borderColor: 'transparent' }}>
            <h3>📦 แพ็กของแล้วส่งได้เลย</h3>
            {o.delivery === 'ship' && (
              <label className="field">
                <span className="label">เลขพัสดุ (ไม่ใส่ก็ได้)</span>
                <input className="input" placeholder="เช่น TH0123456789" value={tracking} onChange={(e) => setTracking(e.target.value)} />
              </label>
            )}
            <button className="btn btn-primary btn-block btn-lg" onClick={() => setStatus('shipped', { tracking: tracking.trim() || null }, 'บันทึกว่าส่งแล้ว')}>
              <Icon name="check" />{o.delivery === 'ship' ? 'ส่งของแล้ว' : 'ลูกค้ารับของแล้ว'}
            </button>
          </div>
        )}

        <div className="card">
          <h3 style={{ marginBottom: 8 }}>สินค้า</h3>
          <div className="list">
            {o.items.map((i, k) => (
              <div key={k} className="li"><span className="grow">{i.name}<span className="muted"> ×{i.qty}</span></span><span className="price">{baht(i.amount)}</span></div>
            ))}
            {Number(o.ship_fee) > 0 && <div className="li"><span className="grow muted">ค่าส่ง</span><span>{baht(o.ship_fee)}</span></div>}
            <div className="li"><span className="grow" style={{ fontWeight: 600 }}>รวมทั้งหมด</span><span className="price" style={{ fontSize: 20 }}>{baht(o.total)}</span></div>
          </div>
        </div>

        <div className="card stack-sm">
          <h3>ลูกค้า</h3>
          <p><b>{o.customer_name}</b>{o.phone ? <> · <a href={`tel:${o.phone}`}>{fmtPhone(o.phone)}</a></> : <span className="muted"> · {o.purged_at ? 'ลบเบอร์และที่อยู่แล้ว' : 'ยังไม่มีเบอร์ (ลูกค้ากรอกเองในลิงก์บิล)'}</span>}</p>
          {o.line_user_id && <p className="small" style={{ color: '#06a347', fontWeight: 600 }}>💬 ลูกค้าคุยกับร้านทาง LINE{o.source === 'bill' ? ' · ร้านเปิดบิลให้' : ''}</p>}
          <p className="small">{o.delivery === 'ship' ? '🚚 ส่งพัสดุ' : '🏪 มารับเองที่ร้าน'}</p>
          {o.address && <p className="small" style={{ whiteSpace: 'pre-line' }}>{o.address}</p>}
          {o.note && <p className="small muted">หมายเหตุ: {o.note}</p>}
          {o.tracking && <p className="small">เลขพัสดุ: <b>{o.tracking}</b></p>}
          {o.address && <button className="btn btn-outline btn-sm" onClick={() => copyText(`${o.customer_name} ${fmtPhone(o.phone)}\n${o.address}`, 'คัดลอกชื่อ-ที่อยู่แล้ว')}><Icon name="copy" size={18} />คัดลอกชื่อ-ที่อยู่ (ไว้เขียนหน้ากล่อง)</button>}
          {(o.status === 'shipped' || o.status === 'cancelled') && !o.purged_at && <>
            <p className="caption">🔒 เบอร์ ที่อยู่ และสลิป ลบอัตโนมัติเมื่อครบ 90 วันหลัง{o.status === 'shipped' ? 'ส่งของ' : 'ยกเลิก'}</p>
            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={forget}>ลูกค้าขอลบข้อมูล? ลบเบอร์และที่อยู่ตอนนี้</button>
          </>}
        </div>

        {lineOn && o.line_user_id && (o.status === 'pending' || o.status === 'slip') && (
          <button className="btn btn-block" style={{ background: '#06c755', color: '#fff' }} onClick={resendBill}><Icon name="share" size={20} />ส่งบิลเข้าแชทลูกค้าอีกครั้ง</button>
        )}
        {o.status !== 'cancelled' && (
          <button className="btn btn-outline btn-block" onClick={() => copyText(msg, 'คัดลอกข้อความแล้ว วางในแชทลูกค้าได้เลย')}><Icon name="copy" size={20} />คัดลอกข้อความส่งให้ลูกค้า</button>
        )}
        {o.status === 'pending' && (
          <button className="btn btn-ghost btn-block" onClick={async () => {
            if (await ask({ title: 'ได้รับเงินแล้ว?', text: `ยืนยันว่าลูกค้าโอน ${baht(o.total)} มาแล้ว (เช่น ส่งสลิปในแชท)`, ok: 'ยืนยันรับเงิน' })) setStatus('paid', {}, 'ยืนยันรับเงินแล้ว');
          }}>ลูกค้าส่งสลิปในแชท? กดยืนยันรับเงินที่นี่</button>
        )}
        {(o.status === 'pending' || o.status === 'slip' || o.status === 'paid') && (
          <button className="btn btn-ghost btn-block" style={{ color: 'var(--danger)' }} onClick={async () => {
            if (await ask({ title: `ยกเลิกออเดอร์ #${o.no}?`, text: 'สต๊อกสินค้าจะถูกคืนให้อัตโนมัติ ยกเลิกแล้วเปิดกลับไม่ได้', ok: 'ยกเลิกออเดอร์', cancel: 'ไม่ยกเลิก', tone: 'danger' })) setStatus('cancelled', {}, 'ยกเลิกออเดอร์แล้ว');
          }}>ยกเลิกออเดอร์</button>
        )}
      </div>
    </Sheet>
  );
}
