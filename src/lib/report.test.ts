import { describe, expect, it } from 'vitest';
import { buildReport } from './report';
import { promptPayPayload } from './promptpay';
import type { Order } from './types';

const o = (status: Order['status'], total: number, items: [string, number, number][], created = '2026-12-25T03:00:00Z') =>
  ({ status, total, created_at: created, items: items.map(([name, qty, amount]) => ({ product_id: name, name, price: amount / qty, qty, amount })) }) as Order;

describe('buildReport', () => {
  it('sums sales without cancelled orders and ranks products', () => {
    const r = buildReport([
      o('paid', 118, [['น้ำพริก', 2, 118]]),
      o('pending', 59, [['น้ำพริก', 1, 59]]),
      o('slip', 100, [['หมูแผ่น', 1, 100]]),
      o('cancelled', 500, [['หมูแผ่น', 5, 500]]),
    ]);
    expect(r.total).toBe(277);
    expect(r.count).toBe(3);
    expect(r.received).toBe(118);
    expect(r.waitingSlip).toBe(100);
    expect(r.unpaid).toBe(59);
    expect(r.products[0]).toEqual({ name: 'น้ำพริก', qty: 3, amount: 177 });
  });
});

describe('promptPayPayload', () => {
  it('builds a valid payload with amount', () => {
    const p = promptPayPayload('0812345678', 59);
    expect(p).toContain('0066812345678');
    expect(p).toContain('540559.00');
    expect(p).toMatch(/6304[0-9A-F]{4}$/);
  });
});
