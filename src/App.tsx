import { HashRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { Spinner, UiHost } from './components/ui';
import Login from './pages/Login';
import Setup from './pages/Setup';
import Shell from './pages/Shell';
import Store from './pages/Store';
import OrderPage from './pages/OrderPage';
import Admin from './pages/Admin';
import { supabase } from './lib/supabase';
import AdminGate from './components/AdminGate';
import PasswordCard from './components/PasswordCard';
import { PrivacyText } from './components/Privacy';

function AdminFrame() {
  const { session, shop } = useAuth();
  return (
    <>
      <header className="topbar"><div className="topbar-in">
        <img className="logo" src="./icon.svg" alt="" />
        <div className="grow" style={{ minWidth: 0 }}><b>ผู้ดูแลระบบ</b><div className="caption" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{session?.user.email}</div></div>
        {shop
          ? <Link className="btn btn-outline btn-sm" to="/">ไปหลังร้าน</Link>
          : <button className="btn btn-outline btn-sm" onClick={() => supabase.auth.signOut()}>ออกจากระบบ</button>}
      </div></header>
      <main className="page stack"><AdminGate><Admin /><PasswordCard /></AdminGate></main>
    </>
  );
}

function SellerApp() {
  const { session, shop, loading, setup } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  const isAdmin = loc.pathname === '/admin';
  // ผู้ดูแลระบบไม่ต้องมีร้าน: หน้า #/admin มีหน้าเข้าสู่ระบบของตัวเอง และไม่พาไปตั้งร้าน
  if (!session) return <Login admin={isAdmin} />;
  // หน้าผู้ดูแลแยกจากร้าน ไม่มีเมนูของร้าน (แม้บัญชีนี้มีร้านด้วย)
  if (isAdmin) return <AdminFrame />;
  if (!shop || setup) return <Setup />;
  return <Shell />;
}

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/s/:slug" element={<Store />} />
        <Route path="/o/:id/:token" element={<OrderPage />} />
        <Route path="/privacy" element={<main className="page stack"><h1>การดูแลข้อมูลส่วนตัว</h1><div className="card"><PrivacyText /></div></main>} />
        <Route path="/*" element={<AuthProvider><SellerApp /></AuthProvider>} />
      </Routes>
      <UiHost />
    </HashRouter>
  );
}
