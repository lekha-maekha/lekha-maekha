import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Route, Routes, Link, useLocation } from 'react-router-dom';
import { useAuth, shopUrl } from '../lib/auth';
import { callAuthFn, supabase } from '../lib/supabase';
import { addDays, dayStart } from '../lib/format';
import type { MyBilling, Order } from '../lib/types';
import { Icon, toast } from '../components/ui';
import Today from './Today';
import Orders from './Orders';
import Products from './Products';
import ShopSettings from './ShopSettings';
import Billing, { stateText } from './Billing';
import Admin from './Admin';

export interface OrdersState { orders: Order[]; loaded: boolean; reload: () => Promise<void>; patch: (o: Order) => void; lineOn: boolean }

export default function Shell() {
  const { shop } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [lineOn, setLineOn] = useState(false);
  const [noAlert, setNoAlert] = useState(false);
  const [bill, setBill] = useState<MyBilling | null>(null);
  const loc = useLocation();
  useEffect(() => {
    supabase.rpc('my_billing').then(({ data }) => setBill((data as MyBilling) ?? null));
    // re-check on every page change, so the reminder disappears right after the seller registers
    callAuthFn<{ connected: boolean; notify_users?: unknown[] }>('line-connect', { action: 'status' })
      .then((s) => { setLineOn(s.connected); setNoAlert(s.connected && !(s.notify_users?.length)); }).catch(() => {});
  }, [loc.pathname]);

  const seen = useRef<Set<string> | null>(null);
  const reload = useCallback(async () => {
    const since = addDays(dayStart(), -62).toISOString();
    const { data } = await supabase.from('orders').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(2000);
    if (data) {
      const list = data as Order[];
      // tell the seller about new orders / new slips that arrived since the last check
      const keys = new Set(list.map((o) => `${o.id}:${o.status}`));
      if (seen.current) {
        const fresh = list.filter((o) => !seen.current!.has(`${o.id}:${o.status}`) && (o.status === 'pending' || o.status === 'slip'));
        const newO = fresh.filter((o) => o.status === 'pending').length;
        const newS = fresh.filter((o) => o.status === 'slip').length;
        if (newO || newS) toast(`🔔 ${newO ? `ออเดอร์ใหม่ ${newO} รายการ` : ''}${newO && newS ? ' · ' : ''}${newS ? `สลิปใหม่ ${newS} ใบ` : ''}`);
      }
      seen.current = keys;
      setOrders(list);
    }
    setLoaded(true);
  }, []);
  const patch = (o: Order) => { seen.current?.add(`${o.id}:${o.status}`); setOrders((list) => list.map((x) => (x.id === o.id ? o : x))); };

  useEffect(() => {
    reload();
    const t = setInterval(() => { if (!document.hidden) reload(); }, 20000);
    const v = () => { if (!document.hidden) reload(); };
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v); };
  }, [reload]);

  const todo0 = orders.filter((o) => o.status === 'slip' || o.status === 'paid').length;
  useEffect(() => { document.title = todo0 ? `(${todo0}) เลขาแม่ค้า` : 'เลขาแม่ค้า'; }, [todo0]);
  if (!shop) return null;
  const todo = orders.filter((o) => o.status === 'slip' || o.status === 'paid').length;
  const st: OrdersState = { orders, loaded, reload, patch, lineOn };

  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          {shop.logo_url ? <img className="logo" src={shop.logo_url} alt="" /> : <img className="logo" src="./icon.svg" alt="" />}
          <div className="grow">
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 18, lineHeight: '24px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shop.name}</div>
            <div className="caption">{shop.open ? '🟢 เปิดรับออเดอร์' : '⏸ ปิดรับออเดอร์ชั่วคราว'}</div>
          </div>
          <a className="btn btn-outline btn-sm" href={shopUrl(shop.slug)} target="_blank" rel="noreferrer"><Icon name="open" size={18} />หน้าร้าน</a>
        </div>
      </header>
      <main className="page">
        {bill && ['unpaid', 'grace', 'blocked', 'soon'].includes(bill.state) && !['/billing', '/admin'].includes(loc.pathname) && (() => {
          const t = stateText(bill);
          return (
            <Link to="/billing" className={`alert ${t.tone}`} style={{ textDecoration: 'none', color: 'inherit' }}>
              <span>{t.tone === 'bad' ? '⛔' : '💳'}</span><span className="grow"><b>{t.title}</b><br /><span className="small">{t.sub} — แตะเพื่อชำระค่าบริการ</span></span><span aria-hidden>›</span>
            </Link>
          );
        })()}
        {noAlert && loc.pathname !== '/shop' && (
          <Link to="/shop" className="alert warn" style={{ textDecoration: 'none', color: 'inherit' }}>
            <span>🔔</span><span className="grow"><b>ยังไม่มีใครรับแจ้งเตือนออเดอร์ทาง LINE</b><br /><span className="small">ออเดอร์ใหม่และสลิปใหม่จะไม่เด้งเข้า LINE จนกว่าจะเพิ่มคนรับ — แตะเพื่อตั้งค่า (ทำครั้งเดียว)</span></span><span aria-hidden>›</span>
          </Link>
        )}
        <Routes>
          <Route path="/" element={<Today st={st} />} />
          <Route path="/orders" element={<Orders st={st} />} />
          <Route path="/products" element={<Products />} />
          <Route path="/shop" element={<ShopSettings />} />
          <Route path="/billing" element={<Billing />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <nav className="bnav" aria-label="เมนูหลัก">
        <div className="bnav-in">
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="chart" />ยอดขาย</NavLink>
          <NavLink to="/orders" className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="orders" />ออเดอร์{todo > 0 && <span className="badge">{todo}</span>}</NavLink>
          <NavLink to="/products" className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="box" />สินค้า</NavLink>
          <NavLink to="/shop" className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="store" />ร้านค้า</NavLink>
        </div>
      </nav>
    </>
  );
}
