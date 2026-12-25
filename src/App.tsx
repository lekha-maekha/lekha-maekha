import { HashRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { Spinner, UiHost } from './components/ui';
import Login from './pages/Login';
import Setup from './pages/Setup';
import Shell from './pages/Shell';
import Store from './pages/Store';
import OrderPage from './pages/OrderPage';
import Admin from './pages/Admin';

function SellerApp() {
  const { session, shop, loading, setup } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!session) return <Login />;
  // ผู้ดูแลระบบอาจไม่มีร้านของตัวเอง
  if (!shop && loc.pathname === '/admin') return <main className="page"><Admin /></main>;
  if (!shop || setup) return <Setup />;
  return <Shell />;
}

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/s/:slug" element={<Store />} />
        <Route path="/o/:id/:token" element={<OrderPage />} />
        <Route path="/*" element={<AuthProvider><SellerApp /></AuthProvider>} />
      </Routes>
      <UiHost />
    </HashRouter>
  );
}
