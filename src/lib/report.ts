import type { Order } from './types';

export interface Report {
  total: number; count: number; received: number; waitingSlip: number; unpaid: number;
  products: { name: string; qty: number; amount: number }[];
  byDay: { day: string; total: number }[];
}

/** Sales of the orders given (cancelled ones are left out). */
export function buildReport(orders: Order[], days: string[] = []): Report {
  const live = orders.filter((o) => o.status !== 'cancelled');
  const sum = (f: (o: Order) => boolean) => live.filter(f).reduce((s, o) => s + Number(o.total), 0);
  const map = new Map<string, { name: string; qty: number; amount: number }>();
  for (const o of live) for (const it of o.items) {
    const k = it.product_id || it.name;
    const cur = map.get(k) ?? { name: it.name, qty: 0, amount: 0 };
    cur.qty += Number(it.qty); cur.amount += Number(it.amount);
    map.set(k, cur);
  }
  const byDayMap = new Map(days.map((d) => [d, 0]));
  for (const o of live) {
    const k = localDay(o.created_at);
    if (byDayMap.has(k)) byDayMap.set(k, (byDayMap.get(k) ?? 0) + Number(o.total));
  }
  return {
    total: sum(() => true),
    count: live.length,
    received: sum((o) => o.status === 'paid' || o.status === 'shipped'),
    waitingSlip: sum((o) => o.status === 'slip'),
    unpaid: sum((o) => o.status === 'pending'),
    products: [...map.values()].sort((a, b) => b.amount - a.amount || b.qty - a.qty),
    byDay: [...byDayMap.entries()].map(([day, total]) => ({ day, total })),
  };
}

export function localDay(iso: string | Date) {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
