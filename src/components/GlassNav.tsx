import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Icon } from './ui';

export interface NavItem { to: string; label: string; icon: string; badge?: number }

/** แถบเมนูล่างแบบ Liquid Glass: เลนส์แก้วเลื่อนไปที่เมนูที่เลือก กดค้างแล้วลากนิ้วไปเมนูอื่นได้ ปล่อยนิ้ว = เปิดเมนูนั้น */
export default function GlassNav({ items }: { items: NavItem[] }) {
  const loc = useLocation();
  const nav = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  const cur = Math.max(0, items.findIndex((i) => (i.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(i.to))));
  const [drag, setDrag] = useState<number | null>(null);     // finger x inside the bar (px), null = not dragging
  const [press, setPress] = useState(false);
  const st = useRef<{ x: number; moved: boolean; id: number } | null>(null);
  const skipClick = useRef(false);
  const [w, setW] = useState(0);

  useEffect(() => {
    const fit = () => setW(box.current?.clientWidth ?? 0);
    fit(); window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  // a press that never ended (tab switch, lost capture): reset
  useEffect(() => {
    const reset = () => { st.current = null; setDrag(null); setPress(false); };
    document.addEventListener('visibilitychange', reset);
    return () => document.removeEventListener('visibilitychange', reset);
  }, []);

  const cell = items.length ? w / items.length : 0;
  const idxAt = (x: number) => Math.min(items.length - 1, Math.max(0, Math.floor(x / (cell || 1))));
  const hover = drag != null ? idxAt(drag) : cur;
  const lensX = drag != null ? Math.min(w - cell, Math.max(0, drag - cell / 2)) : cur * cell;

  const xOf = (e: React.PointerEvent) => e.clientX - (box.current?.getBoundingClientRect().left ?? 0);
  function down(e: React.PointerEvent) {
    if (e.button !== 0) return;
    st.current = { x: xOf(e), moved: false, id: e.pointerId };
    setPress(true);
    try { box.current?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  function move(e: React.PointerEvent) {
    const s = st.current; if (!s || s.id !== e.pointerId) return;
    const x = xOf(e);
    if (!s.moved && Math.abs(x - s.x) > 8) s.moved = true;
    if (s.moved) {
      const before = drag != null ? idxAt(drag) : cur;
      if (idxAt(x) !== before && 'vibrate' in navigator) navigator.vibrate?.(8);
      setDrag(x);
    }
  }
  function up(e: React.PointerEvent) {
    const s = st.current; if (!s || s.id !== e.pointerId) return;
    st.current = null; setPress(false);
    // pointer taps and drags are both handled here (pointer capture moves the click off the link)
    skipClick.current = true; setTimeout(() => { skipClick.current = false; }, 400);
    const to = items[idxAt(s.moved ? xOf(e) : s.x)].to;
    setDrag(null);
    if (to !== items[cur].to) nav(to);
  }
  function cancel() { st.current = null; setPress(false); setDrag(null); }

  return (
    <nav className="gnav" aria-label="เมนูหลัก">
      <div ref={box} className="gnav-in" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={() => { if (st.current) cancel(); }}
        onClickCapture={(e) => { if (skipClick.current || e.detail > 0) { e.preventDefault(); e.stopPropagation(); } }}>
        {w > 0 && <span className={`lens ${drag != null ? 'drag' : ''} ${press ? 'press' : ''}`} style={{ width: cell, transform: `translateX(${lensX}px)` }} aria-hidden />}
        {items.map((it, i): ReactNode => (
          <Link key={it.to} to={it.to} className={`${i === hover ? 'on' : ''}`} aria-current={i === cur ? 'page' : undefined} draggable={false}>
            <Icon name={it.icon} />{it.label}{it.badge ? <span className="badge">{it.badge}</span> : null}
          </Link>
        ))}
      </div>
    </nav>
  );
}
