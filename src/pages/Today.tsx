import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays, baht, dayStart, num, thDate } from '../lib/format';
import { buildReport, localDay } from '../lib/report';
import type { OrdersState } from './Shell';
import { Spinner } from '../components/ui';

type Range = 'today' | 'yesterday' | '7d' | 'month';
const RANGES: [Range, string][] = [['today', 'วันนี้'], ['yesterday', 'เมื่อวาน'], ['7d', '7 วัน'], ['month', 'เดือนนี้']];

function bounds(r: Range): { from: Date; to: Date; prevFrom: Date; prevTo: Date; label: string; prevLabel: string } {
  const t = dayStart();
  if (r === 'today') return { from: t, to: addDays(t, 1), prevFrom: addDays(t, -1), prevTo: t, label: 'วันนี้', prevLabel: 'เมื่อวาน' };
  if (r === 'yesterday') return { from: addDays(t, -1), to: t, prevFrom: addDays(t, -2), prevTo: addDays(t, -1), label: 'เมื่อวาน', prevLabel: 'วันก่อนหน้า' };
  if (r === '7d') return { from: addDays(t, -6), to: addDays(t, 1), prevFrom: addDays(t, -13), prevTo: addDays(t, -6), label: '7 วันล่าสุด', prevLabel: '7 วันก่อนหน้า' };
  const m = new Date(t.getFullYear(), t.getMonth(), 1);
  const pm = new Date(t.getFullYear(), t.getMonth() - 1, 1);
  const pmTo = new Date(pm.getFullYear(), pm.getMonth(), Math.min(t.getDate(), new Date(pm.getFullYear(), pm.getMonth() + 1, 0).getDate()) + 1);
  return { from: m, to: addDays(t, 1), prevFrom: pm, prevTo: pmTo, label: 'เดือนนี้', prevLabel: 'ช่วงเดียวกันเดือนก่อน' };
}

export default function Today({ st }: { st: OrdersState }) {
  const [range, setRange] = useState<Range>('today');
  const b = bounds(range);
  const { rep, prev, days } = useMemo(() => {
    const inR = (o: { created_at: string }, f: Date, t: Date) => { const d = new Date(o.created_at); return d >= f && d < t; };
    const ds: string[] = [];
    if (range === '7d' || range === 'month') for (let d = new Date(b.from); d < b.to; d = addDays(d, 1)) ds.push(localDay(d));
    return {
      rep: buildReport(st.orders.filter((o) => inR(o, b.from, b.to)), ds),
      prev: buildReport(st.orders.filter((o) => inR(o, b.prevFrom, b.prevTo))),
      days: ds,
    };
  }, [st.orders, range]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!st.loaded) return <Spinner text="กำลังโหลดยอดขาย…" />;
  const slipN = st.orders.filter((o) => o.status === 'slip').length;
  const shipN = st.orders.filter((o) => o.status === 'paid').length;
  const diff = rep.total - prev.total;
  const max = Math.max(1, ...rep.byDay.map((d) => d.total));

  return (
    <div className="stack">
      {(slipN > 0 || shipN > 0) && (
        <Link to="/orders" className="alert promo" style={{ textDecoration: 'none' }}>
          <span>🔔</span>
          <span className="grow"><b>ต้องทำตอนนี้:</b> {slipN > 0 && `ตรวจสลิป ${slipN} ออเดอร์`}{slipN > 0 && shipN > 0 && ' · '}{shipN > 0 && `รอส่งของ ${shipN} ออเดอร์`}</span>
          <span>›</span>
        </Link>
      )}
      <div className="chips" role="tablist" aria-label="ช่วงเวลา">
        {RANGES.map(([k, l]) => <button key={k} role="tab" aria-selected={range === k} className={`chip ${range === k ? 'on' : ''}`} onClick={() => setRange(k)}>{l}</button>)}
      </div>
      <div className="kpis">
        <div className="kpi big">
          <div className="k">ยอดขาย{b.label} · {thDate(b.from)}{range !== 'today' && range !== 'yesterday' ? ` – ${thDate(addDays(b.to, -1))}` : ''}</div>
          <div className="v">{baht(rep.total)}</div>
          <div className="small" style={{ opacity: 0.95 }}>
            {prev.total === 0 && rep.total === 0 ? 'ยังไม่มียอดขาย' :
              prev.total === 0 ? `${b.prevLabel}ยังไม่มียอดขาย` :
              `${diff >= 0 ? '▲' : '▼'} ${baht(Math.abs(diff))} (${diff >= 0 ? '+' : '−'}${Math.round(Math.abs(diff) / prev.total * 100)}%) จาก${b.prevLabel}`}
          </div>
        </div>
        <div className="kpi"><div className="k">ออเดอร์</div><div className="v">{num(rep.count)}</div></div>
        <div className="kpi"><div className="k">✓ ได้รับเงินแล้ว</div><div className="v" style={{ color: 'var(--success)' }}>{baht(rep.received)}</div></div>
        <div className="kpi"><div className="k">🧾 สลิปรอตรวจ</div><div className="v">{baht(rep.waitingSlip)}</div></div>
        <div className="kpi"><div className="k">⏳ ลูกค้ายังไม่โอน</div><div className="v" style={{ color: 'var(--warning)' }}>{baht(rep.unpaid)}</div></div>
      </div>

      {days.length > 0 && (
        <div className="card stack-sm">
          <h3>ยอดขายรายวัน</h3>
          <div className="bars" role="img" aria-label="กราฟยอดขายรายวัน">
            {rep.byDay.map((d) => (
              <div key={d.day} className="b" title={`${thDate(d.day + 'T00:00:00')} ${baht(d.total)}`}>
                <i style={{ height: `${(d.total / max) * 100}%` }} />
                <span>{Number(d.day.slice(8))}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="between" style={{ marginBottom: 8 }}><h3>สินค้าที่ขายได้</h3><span className="caption">{b.label}</span></div>
        {rep.products.length === 0 ? (
          <div className="empty" style={{ padding: '24px 0' }}><div className="ico">🛍️</div><p>ยังไม่มีสินค้าขายออกในช่วงนี้</p><p className="small" style={{ marginTop: 4 }}>ส่งลิงก์หน้าร้านให้ลูกค้าได้ที่เมนู “ร้านค้า”</p></div>
        ) : (
          <div className="list">
            <div className="li caption" style={{ paddingTop: 0 }}><span className="grow">สินค้า</span><span style={{ width: 64, textAlign: 'right' }}>จำนวน</span><span style={{ width: 96, textAlign: 'right' }}>ยอดเงิน</span></div>
            {rep.products.map((p, i) => (
              <div key={p.name + i} className="li">
                <span className="grow" style={{ fontWeight: i === 0 ? 600 : 400 }}>{i === 0 && '🏆 '}{p.name}</span>
                <span style={{ width: 64, textAlign: 'right' }} className="nowrap">{num(p.qty)} ชิ้น</span>
                <span style={{ width: 96, textAlign: 'right' }} className="price nowrap">{baht(p.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="caption center">ยอดขายรวมค่าส่ง · ไม่นับออเดอร์ที่ยกเลิก · อัปเดตเองทุก 20 วินาที</p>
    </div>
  );
}
