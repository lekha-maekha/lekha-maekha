import { useEffect, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';

/* ---------- icons (line, 24px) ---------- */
const PATHS: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  orders: 'M9 5h10M9 12h10M9 19h10M4 5h.01M4 12h.01M4 19h.01',
  box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  store: 'M4 9h16l-1-5H5zM4 9v11h16V9M9 20v-6h6v6',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  share: 'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v14',
  open: 'M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5',
  plus: 'M12 5v14M5 12h14',
  camera: 'M4 8h3l2-3h6l2 3h3v12H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1',
  check: 'M5 12.5 10 17 19 7',
  back: 'M15 5l-7 7 7 7',
  cart: 'M3 4h2l2.5 11h11L21 7H6.2M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2M18 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2',
  download: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h11',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
};
export function Icon({ name, size = 22, color = 'currentColor' }: { name: string; size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name] ?? ''} /></svg>
  );
}

/* ---------- toast ---------- */
type ToastMsg = { text: string; bad?: boolean; id: number };
let pushToast: (m: ToastMsg) => void = () => {};
export const toast = (text: string, bad = false) => pushToast({ text, bad, id: Date.now() });

/* ---------- ask (in-page confirm dialog) ---------- */
type AskOpts = { title: string; text?: string; ok?: string; cancel?: string; tone?: 'danger' | 'primary' };
let pushAsk: (o: AskOpts & { resolve: (v: boolean) => void }) => void = () => {};
export const ask = (o: AskOpts) => new Promise<boolean>((resolve) => pushAsk({ ...o, resolve }));

/* ---------- busy popup ---------- */
let setBusyText: (t: string | null) => void = () => {};
export async function withBusy<T>(text: string, fn: () => Promise<T>): Promise<T> {
  const timer = setTimeout(() => setBusyText(text), 300);
  try { return await fn(); } finally { clearTimeout(timer); setBusyText(null); }
}

export function UiHost() {
  const [t, setT] = useState<ToastMsg | null>(null);
  const [a, setA] = useState<(AskOpts & { resolve: (v: boolean) => void }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    pushToast = (m) => setT(m);
    pushAsk = (o) => setA(o);
    setBusyText = setBusy;
  }, []);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => setT(null), t.bad ? 4500 : 2600);
    return () => clearTimeout(h);
  }, [t]);
  const close = (v: boolean) => { a?.resolve(v); setA(null); };
  useEffect(() => {
    if (!a) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  return (
    <>
      {t && <div className={`toast ${t.bad ? 'bad' : ''}`} role="status">{t.text}</div>}
      {busy && <div className="busy" role="alert"><div className="busy-box"><span className="spin" />{busy}</div></div>}
      {a && (
        <div className="overlay" onClick={() => close(false)}>
          <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h2>{a.title}</h2>
            {a.text && <p className="muted" style={{ marginTop: 8, whiteSpace: 'pre-line' }}>{a.text}</p>}
            <div className="row" style={{ marginTop: 24 }}>
              <button className="btn btn-outline grow" autoFocus={a.tone === 'danger'} onClick={() => close(false)}>{a.cancel ?? 'ยกเลิก'}</button>
              <button className={`btn grow ${a.tone === 'danger' ? 'btn-danger' : 'btn-primary'}`} autoFocus={a.tone !== 'danger'} onClick={() => close(true)}>{a.ok ?? 'ตกลง'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- sheet ---------- */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>{title}</h2><button className="xbtn" aria-label="ปิด" onClick={onClose}>×</button></div>
        {children}
      </div>
    </div>
  );
}

/* ---------- QR ---------- */
export function QrImg({ text, alt, className = 'qr' }: { text: string; alt: string; className?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { QRCode.toDataURL(text, { margin: 1, width: 600 }).then(setSrc).catch(() => setSrc('')); }, [text]);
  return src ? <img className={className} src={src} alt={alt} /> : <div className={className} />;
}
export async function qrDataUrl(text: string) { return QRCode.toDataURL(text, { margin: 2, width: 800 }); }

/* ---------- copy ---------- */
export async function copyText(text: string, done = 'คัดลอกแล้ว') {
  try { await navigator.clipboard.writeText(text); if (done) toast(done); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); if (done) toast(done); } catch { toast('คัดลอกไม่ได้ กดค้างที่ข้อความเพื่อคัดลอกเอง', true); }
    ta.remove();
  }
}

export function Spinner({ text = 'กำลังโหลด…' }: { text?: string }) {
  return <div className="empty"><span className="spin" style={{ display: 'inline-block', color: 'var(--primary)' }} /><p style={{ marginTop: 8 }}>{text}</p></div>;
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="switch" aria-label={label}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}
