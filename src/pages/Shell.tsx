import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth, shopUrl } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { addDays, dayStart } from '../lib/format';
import type { Order } from '../lib/types';
import { Icon } from '../components/ui';
import Today from './Today';
import Orders from './Orders';
import Products from './Products';
import ShopSettings from './ShopSettings';

export interface OrdersState { orders: Order[]; loaded: boolean; reload: () => Promise<void>; patch: (o: Order) => void }

export default function Shell() {
  const { shop } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    const since = addDays(dayStart(), -62).toISOString();
    const { data } = await supabase.from('orders').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(2000);
    if (data) setOrders(data as Order[]);
    setLoaded(true);
  }, []);
  const patch = (o: Order) => setOrders((list) => list.map((x) => (x.id === o.id ? o : x)));

  useEffect(() => {
    reload();
    const t = setInterval(() => { if (!document.hidden) reload(); }, 20000);
    const v = () => { if (!document.hidden) reload(); };
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v); };
  }, [reload]);

  if (!shop) return null;
  const todo = orders.filter((o) => o.status === 'slip' || o.status === 'paid').length;
  const st: OrdersState = { orders, loaded, reload, patch };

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
        <Routes>
          <Route path="/" element={<Today st={st} />} />
          <Route path="/orders" element={<Orders st={st} />} />
          <Route path="/products" element={<Products />} />
          <Route path="/shop" element={<ShopSettings />} />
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
