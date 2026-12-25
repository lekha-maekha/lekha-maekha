import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Shop } from './types';

interface AuthCtx {
  session: Session | null; shop: Shop | null; loading: boolean;
  /** true while the 3-step setup is being shown (kept open until the seller finishes it) */
  setup: boolean; setSetup: (v: boolean) => void;
  reloadShop: () => Promise<Shop | null>; setShop: (s: Shop | null) => void;
}
const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx);
export const useAuth = () => useContext(Ctx);

const SETUP_KEY = 'lekha-setup';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [loading, setLoading] = useState(true);
  const [setup, setSetupState] = useState(() => sessionStorage.getItem(SETUP_KEY) === '1');
  const setSetup = (v: boolean) => { setSetupState(v); if (v) sessionStorage.setItem(SETUP_KEY, '1'); else sessionStorage.removeItem(SETUP_KEY); };

  const reloadShop = useCallback(async () => {
    const { data } = await supabase.from('shops').select('*').maybeSingle();
    setShop((data as Shop) ?? null);
    return (data as Shop) ?? null;
  }, []);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      setSession(data.session);
      if (data.session) await reloadShop();
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      setSession(s);
      if (ev === 'SIGNED_OUT') { setShop(null); setSetup(false); }
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [reloadShop]);

  return <Ctx.Provider value={{ session, shop, loading, setup, setSetup, reloadShop, setShop }}>{children}</Ctx.Provider>;
}

/** Public link of a shop (customers open it from the LINE OA menu). */
export function shopUrl(slug: string) {
  return `${location.origin}${location.pathname}#/s/${slug}`;
}
export function orderUrl(id: string, token: string) {
  return `${location.origin}${location.pathname}#/o/${id}/${token}`;
}
