import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { errText, supabase } from '../lib/supabase';
import { baht } from '../lib/format';
import type { Product } from '../lib/types';
import ProductForm from '../components/ProductForm';
import { Icon, Sheet, Spinner, Switch, ask, toast } from '../components/ui';

export default function Products() {
  const { shop } = useAuth();
  const [list, setList] = useState<Product[] | null>(null);
  const [edit, setEdit] = useState<Product | 'new' | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('products').select('*').order('sort').order('created_at');
    if (error) toast(errText(error), true);
    setList((data as Product[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggle(p: Product, active: boolean) {
    setList((l) => l?.map((x) => (x.id === p.id ? { ...x, active } : x)) ?? null);
    const { error } = await supabase.from('products').update({ active }).eq('id', p.id);
    if (error) { toast(errText(error), true); load(); } else toast(active ? `เปิดขาย ${p.name} แล้ว` : `ซ่อน ${p.name} จากหน้าร้านแล้ว`);
  }
  async function remove(p: Product) {
    if (!(await ask({ title: `ลบ “${p.name}”?`, text: 'ลบแล้วกู้คืนไม่ได้ (ออเดอร์เก่ายังเห็นชื่อสินค้าเหมือนเดิม)\nถ้าแค่ของหมดชั่วคราว ให้ปิดสวิตช์ “ขายอยู่” แทน', ok: 'ลบสินค้า', tone: 'danger' }))) return;
    const { error } = await supabase.from('products').delete().eq('id', p.id);
    if (error) return toast(errText(error), true);
    toast('ลบสินค้าแล้ว'); setEdit(null); load();
  }

  if (!shop) return null;
  return (
    <div className="stack">
      <div className="between"><h1>สินค้า</h1><button className="btn btn-primary btn-sm" onClick={() => setEdit('new')}><Icon name="plus" size={20} />เพิ่มสินค้า</button></div>
      {list === null ? <Spinner text="กำลังโหลดสินค้า…" /> : list.length === 0 ? (
        <div className="empty"><div className="ico">📦</div><p>ยังไม่มีสินค้า</p><button className="btn btn-primary" style={{ marginTop: 16 }} onClick={() => setEdit('new')}><Icon name="plus" size={20} />เพิ่มสินค้าชิ้นแรก</button></div>
      ) : (
        <div className="card list" style={{ padding: '4px 16px' }}>
          {list.map((p) => (
            <div key={p.id} className="li" style={{ opacity: p.active ? 1 : 0.6 }}>
              <button onClick={() => setEdit(p)} style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'none', border: 0, padding: 0, flex: 1, minWidth: 0, textAlign: 'left', cursor: 'pointer' }}>
                {p.image_url ? <img className="thumb" src={p.image_url} alt="" /> : <span className="thumb"><Icon name="box" /></span>}
                <span className="grow">
                  <span style={{ display: 'block', fontWeight: 500 }}>{p.name}</span>
                  <span className="small"><span className="price" style={{ color: 'var(--primary-text)' }}>{baht(p.price)}</span>
                    {p.stock != null && <span className={p.stock <= 3 ? '' : 'muted'} style={p.stock <= 3 ? { color: 'var(--danger)', fontWeight: 600 } : undefined}> · {p.stock === 0 ? 'ของหมด' : `เหลือ ${p.stock} ชิ้น`}</span>}
                  </span>
                </span>
              </button>
              <span className="stack-sm center" style={{ flex: 'none' }}>
                <Switch checked={Boolean(p.active)} onChange={(v) => toggle(p, v)} label={`ขาย ${p.name}`} />
                <span className="caption" style={{ display: 'block' }}>{p.active ? 'ขายอยู่' : 'ซ่อนไว้'}</span>
              </span>
            </div>
          ))}
        </div>
      )}
      {edit && (
        <Sheet title={edit === 'new' ? 'เพิ่มสินค้า' : 'แก้ไขสินค้า'} onClose={() => setEdit(null)}>
          <ProductForm shopId={shop.id} product={edit === 'new' ? null : edit} onSaved={() => { setEdit(null); load(); }} />
          {edit !== 'new' && <button className="btn btn-ghost btn-block" style={{ color: 'var(--danger)', marginTop: 8 }} onClick={() => remove(edit)}><Icon name="trash" size={20} />ลบสินค้านี้</button>}
        </Sheet>
      )}
    </div>
  );
}
