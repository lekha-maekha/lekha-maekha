import { useRef, useState } from 'react';
import { errText, supabase } from '../lib/supabase';
import { shrinkImage } from '../lib/image';
import type { Product } from '../lib/types';
import { Icon, toast } from './ui';

interface Props { shopId: string; product?: Product | null; onSaved: (p: Product) => void; submitLabel?: string }

export default function ProductForm({ shopId, product, onSaved, submitLabel = 'บันทึก' }: Props) {
  const [name, setName] = useState(product?.name ?? '');
  const [price, setPrice] = useState(product ? String(product.price) : '');
  const [useStock, setUseStock] = useState(product?.stock != null);
  const [stock, setStock] = useState(product?.stock != null ? String(product.stock) : '');
  const [detail, setDetail] = useState(product?.detail ?? '');
  const [showMore, setShowMore] = useState(Boolean(product?.detail || product?.stock != null));
  const [img, setImg] = useState<string | null>(product?.image_url ?? null);
  const [file, setFile] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const nameBad = !name.trim();
  const priceBad = price === '' || !(Number(price) >= 0);
  const stockBad = useStock && (stock === '' || !(Number(stock) >= 0));

  async function pick(f: File | undefined) {
    if (!f) return;
    try {
      const b = await shrinkImage(f);
      setFile(b);
      setImg(URL.createObjectURL(b));
    } catch (e) { toast(errText(e), true); }
  }

  async function save() {
    setTried(true);
    if (nameBad || priceBad || stockBad) return;
    setBusy(true);
    try {
      let image_url = product?.image_url ?? null;
      if (file) {
        const path = `${shopId}/${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from('products').upload(path, file, { contentType: 'image/jpeg' });
        if (up.error) throw new Error('อัปโหลดรูปไม่สำเร็จ ลองใหม่อีกครั้ง');
        image_url = supabase.storage.from('products').getPublicUrl(path).data.publicUrl;
      } else if (!img) image_url = null;
      const row = {
        shop_id: shopId, name: name.trim(), price: Number(price), image_url,
        stock: useStock ? Math.floor(Number(stock)) : null, detail: detail.trim() || null,
      };
      const q = product
        ? supabase.from('products').update(row).eq('id', product.id).select().single()
        : supabase.from('products').insert(row).select().single();
      const { data, error } = await q;
      if (error) throw error;
      toast('บันทึกสินค้าแล้ว');
      onSaved(data as Product);
    } catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  }

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <button type="button" onClick={() => fileRef.current?.click()} aria-label="เลือกรูปสินค้า"
          style={{ width: 104, height: 104, borderRadius: 16, border: '2px dashed var(--line-strong)', background: 'var(--surface-sunken)', padding: 0, overflow: 'hidden', cursor: 'pointer', flex: 'none' }}>
          {img ? <img src={img} alt="รูปสินค้า" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : <span className="stack-sm" style={{ display: 'block', color: 'var(--ink-muted)', fontSize: 13 }}><Icon name="camera" size={28} /><span style={{ display: 'block' }}>เพิ่มรูป</span></span>}
        </button>
        <div className="grow stack-sm">
          <p className="small muted">ถ่ายรูปหรือเลือกจากเครื่อง (ไม่ใส่ก็ได้)</p>
          {img && <button type="button" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0 }} onClick={() => { setImg(null); setFile(null); }}>ลบรูป</button>}
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <label className="field">
        <span className="label">ชื่อสินค้า</span>
        <input className={`input ${tried && nameBad ? 'bad' : ''}`} placeholder="เช่น น้ำพริกตาแดง 100 กรัม" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        {tried && nameBad && <div className="err">กรอกชื่อสินค้า</div>}
      </label>
      <label className="field">
        <span className="label">ราคา</span>
        <div className="input-group"><input className={`input ${tried && priceBad ? 'bad' : ''}`} inputMode="decimal" placeholder="เช่น 59" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ''))} /><span className="addon">บาท</span></div>
        {tried && priceBad && <div className="err">กรอกราคาเป็นตัวเลข</div>}
      </label>
      {!showMore ? (
        <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => setShowMore(true)}>+ ใส่จำนวนสต๊อก / รายละเอียด (ไม่บังคับ)</button>
      ) : (
        <>
          <div className="stack-sm">
            <label className={`check ${useStock ? 'on' : ''}`}><input type="checkbox" checked={useStock} onChange={(e) => setUseStock(e.target.checked)} />นับสต๊อก (ของหมดแล้วลูกค้าสั่งไม่ได้)</label>
            {useStock && (
              <label className="field">
                <span className="label">มีของอยู่กี่ชิ้น</span>
                <div className="input-group"><input className={`input ${tried && stockBad ? 'bad' : ''}`} inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value.replace(/[^0-9]/g, ''))} /><span className="addon">ชิ้น</span></div>
              </label>
            )}
          </div>
          <label className="field">
            <span className="label">รายละเอียด</span>
            <textarea className="textarea" maxLength={1000} placeholder="เช่น เผ็ดกลาง เก็บได้ 3 เดือน" value={detail} onChange={(e) => setDetail(e.target.value)} />
          </label>
        </>
      )}
      <button className="btn btn-primary btn-block btn-lg" disabled={busy} onClick={save}>{busy ? <><span className="spin" />กำลังบันทึก…</> : submitLabel}</button>
    </div>
  );
}
