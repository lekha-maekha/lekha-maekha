const nf = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });
export const baht = (n: number | null | undefined) => `฿${nf.format(Number(n ?? 0))}`;
export const num = (n: number) => nf.format(n);

const TH_MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
/** "25 ธ.ค. 69" (+ " 14:30") */
export function thDate(iso: string | Date, time = false) {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const s = `${d.getDate()} ${TH_MON[d.getMonth()]} ${String((d.getFullYear() + 543) % 100).padStart(2, '0')}`;
  return time ? `${s} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : s;
}
export const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** Start of a local day. */
export function dayStart(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
export function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

export const STATUS_LABEL: Record<string, string> = {
  pending: 'รอลูกค้าโอน', slip: 'มีสลิป รอตรวจ', paid: 'รับเงินแล้ว รอส่ง', shipped: 'ส่งแล้ว', cancelled: 'ยกเลิก',
};
export const STATUS_ICON: Record<string, string> = { pending: '⏳', slip: '🧾', paid: '📦', shipped: '✓', cancelled: '✕' };

export const digits = (s: string) => s.replace(/[^0-9]/g, '');
export const phoneOk = (s: string) => /^0[0-9]{8,9}$/.test(digits(s));
export function fmtPhone(s: string | null | undefined) {
  const d = digits(s ?? '');
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 9) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`;
  return d;
}
