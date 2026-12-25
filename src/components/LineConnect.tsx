import { useCallback, useEffect, useState } from 'react';
import { callAuthFn, errText, oaMessageUrl } from '../lib/supabase';
import type { LineStatus } from '../lib/types';
import { Icon, Sheet, Spinner, Switch, ask, copyText, toast, withBusy } from './ui';

/** "ขายผ่าน LINE OA ของร้าน" card: connect the shop's own OA once, choose who gets alerts. */
export default function LineConnect() {
  const [st, setSt] = useState<LineStatus | null>(null);
  const [open, setOpen] = useState<'connect' | 'notify' | null>(null);

  const load = useCallback(async (quiet = true) => {
    try { setSt(await callAuthFn<LineStatus>('line-connect', { action: 'status' })); }
    catch (e) { if (!quiet) toast(errText(e), true); setSt((s) => s ?? { connected: false }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function act(action: string, extra: Record<string, unknown> = {}, busy = 'กำลังบันทึก…', done = '') {
    try {
      const out = await withBusy(busy, () => callAuthFn<LineStatus>('line-connect', { action, ...extra }));
      setSt(out); if (done) toast(done);
      return out;
    } catch (e) { toast(errText(e), true); return null; }
  }

  if (!st) return <div className="card"><Spinner text="กำลังตรวจ LINE OA…" /></div>;

  if (!st.connected) return (
    <div className="card stack" style={{ borderColor: '#06c755', borderWidth: 2 }}>
      <div className="row"><span style={{ fontSize: 28 }}>💬</span><h3>ขายผ่าน LINE OA ของร้าน</h3></div>
      <ul className="small" style={{ margin: 0, paddingLeft: 20, lineHeight: '26px' }}>
        <li>ลูกค้าสั่งแล้วได้ <b>บิล + ปุ่มจ่ายเงิน ในแชท</b></li>
        <li>ลูกค้า <b>ส่งรูปสลิปในแชท</b> ระบบเก็บให้เอง</li>
        <li>ลูกค้าพิมพ์สั่งในแชท → คุณ <b>เปิดบิลส่งเข้าแชท</b> ได้ในคลิกเดียว</li>
        <li>คุณได้ <b>แจ้งเตือนออเดอร์ใหม่ / สลิปใหม่ ใน LINE</b></li>
      </ul>
      <button className="btn btn-block btn-lg" style={{ background: '#06c755', color: '#fff' }} onClick={() => setOpen('connect')}>เชื่อม LINE OA ของร้าน (ทำครั้งเดียว)</button>
      {open === 'connect' && <ConnectSheet onClose={() => setOpen(null)} onDone={(s) => { setSt(s); setOpen('notify'); }} />}
    </div>
  );

  const hookOk = st.hook?.ours && st.hook?.active;
  return (
    <div className="card stack">
      <div className="row">
        {st.picture_url ? <img src={st.picture_url} alt="" style={{ width: 48, height: 48, borderRadius: '50%' }} /> : <span style={{ fontSize: 32 }}>💬</span>}
        <div className="grow"><b>{st.bot_name}</b><div className="small muted">{st.basic_id} · <span style={{ color: 'var(--success)', fontWeight: 600 }}>✓ เชื่อมแล้ว</span></div></div>
      </div>
      {!hookOk && (
        <div className="alert warn stack-sm" style={{ display: 'block' }}>
          <b>⚠️ ยังรับข้อความจากลูกค้าไม่ได้</b>
          <ol className="small" style={{ margin: '6px 0 0', paddingLeft: 20 }}>
            <li>เปิดแอป LINE Official Account → <b>ตั้งค่า → การตอบกลับ</b></li>
            <li>เปิด <b>Webhook</b> ให้เป็นสีเขียว</li>
          </ol>
          <button className="btn btn-outline btn-sm" style={{ marginTop: 8 }} onClick={() => load(false)}>เปิดแล้ว ตรวจอีกครั้ง</button>
        </div>
      )}
      <div className="between">
        <div><b>คนที่ได้รับแจ้งเตือนออเดอร์</b><p className="small muted">{st.notify_users?.length ? `${st.notify_users.length} คน` : 'ยังไม่มี — เพิ่มตัวเองก่อนเลย'}</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen('notify')}><Icon name="plus" size={18} />เพิ่ม</button>
      </div>
      {st.notify_users && st.notify_users.length > 0 && (
        <div className="list">
          {st.notify_users.map((u) => (
            <div key={u.id} className="li"><span className="grow">🔔 {u.name}</span>
              <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={async () => {
                if (await ask({ title: `เลิกแจ้งเตือน ${u.name}?`, ok: 'เลิกแจ้งเตือน', tone: 'danger' })) act('remove_user', { id: u.id }, 'กำลังบันทึก…', 'เลิกแจ้งเตือนแล้ว');
              }}>เอาออก</button></div>
          ))}
          <div className="li"><button className="btn btn-outline btn-sm" onClick={() => act('test', {}, 'กำลังส่งข้อความทดสอบ…', 'ส่งข้อความทดสอบแล้ว ดูใน LINE ได้เลย')}>ส่งข้อความทดสอบ</button></div>
        </div>
      )}
      <div className="between">
        <div><b>แจ้งลูกค้าในแชทอัตโนมัติ</b><p className="small muted">เมื่อร้านยืนยันรับเงิน / ส่งของ / ยกเลิก</p></div>
        <Switch checked={Boolean(st.push_customer)} label="แจ้งลูกค้าในแชทอัตโนมัติ" onChange={(v) => act('push_customer', { on: v }, 'กำลังบันทึก…', v ? 'เปิดแจ้งลูกค้าแล้ว' : 'ปิดแจ้งลูกค้าแล้ว')} />
      </div>
      <p className="small" style={{ background: 'var(--surface-sunken)', borderRadius: 8, padding: '8px 12px' }}>💡 เข้าหลังร้านจาก LINE: คนที่รับแจ้งเตือนแล้ว พิมพ์ <b>“หลังร้าน”</b> ในแชท OA ของร้าน ระบบจะส่งปุ่มเปิดหน้าออเดอร์ให้</p>
      <p className="caption">ข้อความที่ระบบส่งเอง (แจ้งเตือน / บิล / แจ้งลูกค้า) นับรวมในโควต้าข้อความของ LINE OA ร้าน · การตอบกลับในแชทไม่นับ</p>
      <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)', alignSelf: 'flex-start' }} onClick={async () => {
        if (await ask({ title: 'เลิกเชื่อม LINE OA?', text: 'ลูกค้าจะส่งสลิปในแชทไม่ได้ และคุณจะไม่ได้รับแจ้งเตือนใน LINE\nเชื่อมใหม่ได้ทุกเมื่อ', ok: 'เลิกเชื่อม', tone: 'danger' })) act('disconnect', {}, 'กำลังเลิกเชื่อม…', 'เลิกเชื่อม LINE OA แล้ว');
      }}>เลิกเชื่อม LINE OA</button>
      {open === 'notify' && <NotifySheet st={st} onClose={() => { setOpen(null); load(); }} reload={() => load()} newCode={() => act('code', {}, 'กำลังขอรหัส…')} />}
    </div>
  );
}

function ConnectSheet({ onClose, onDone }: { onClose: () => void; onDone: (s: LineStatus) => void }) {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function go() {
    setErr('');
    if (token.trim().length < 40) return setErr('วาง Token ให้ครบก่อน (ยาวประมาณ 170 ตัวอักษร)');
    setBusy(true);
    try {
      const s = await callAuthFn<LineStatus>('line-connect', { action: 'connect', token: token.trim() });
      toast('เชื่อม LINE OA แล้ว');
      onDone(s);
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet title="เชื่อม LINE OA ของร้าน" onClose={onClose}>
      <div className="stack">
        <div className="alert info"><span>ℹ️</span><span>ใช้เวลาประมาณ 3 นาที ทำครั้งเดียว แนะนำทำบนคอมพิวเตอร์หรือแท็บเล็ต</span></div>
        <ol className="guide">
          <li>เปิดแอป <b>LINE Official Account</b> → <b>ตั้งค่า → Messaging API</b> → กด <b>เปิดใช้ Messaging API</b> (ถ้าเปิดแล้วข้ามได้)</li>
          <li>เข้าเว็บ <a href="https://developers.line.biz/console/" target="_blank" rel="noreferrer"><b>LINE Developers</b></a> แล้วเข้าสู่ระบบด้วยบัญชี LINE ที่ดูแลร้าน</li>
          <li>เลือก <b>Provider</b> → เลือก <b>Channel ที่เป็นชื่อร้าน</b></li>
          <li>กดแท็บ <b>Messaging API</b> → เลื่อนลงล่างสุดถึง <b>Channel access token</b> → กด <b>Issue</b> → กด <b>คัดลอก</b></li>
          <li>กลับมาวางที่ช่องด้านล่าง แล้วกด <b>เชื่อมต่อ</b></li>
        </ol>
        <label className="field">
          <span className="label">Channel access token</span>
          <textarea className={`textarea ${err ? 'bad' : ''}`} style={{ minHeight: 88, fontSize: 14 }} placeholder="วาง Token ที่คัดลอกมาที่นี่" value={token} onChange={(e) => setToken(e.target.value)} />
          <div className="hint">รหัสนี้เก็บเป็นความลับ ไม่แสดงให้ใครเห็น ระบบใช้ส่งข้อความในนามร้านเท่านั้น</div>
        </label>
        {err && <div className="alert bad" role="alert">{err}</div>}
        <button className="btn btn-block btn-lg" style={{ background: '#06c755', color: '#fff' }} disabled={busy} onClick={go}>{busy ? <><span className="spin" />กำลังเชื่อมต่อ…</> : 'เชื่อมต่อ'}</button>
      </div>
    </Sheet>
  );
}

function NotifySheet({ st, onClose, reload, newCode }: { st: LineStatus; onClose: () => void; reload: () => void; newCode: () => Promise<LineStatus | null> }) {
  const [code, setCode] = useState(st.reg_code ?? null);
  const startCount = useState(st.notify_users?.length ?? 0)[0];
  useEffect(() => { if (!code) newCode().then((s) => s && setCode(s.reg_code ?? null)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(reload, 4000); return () => clearInterval(t); }, [reload]);
  const joined = (st.notify_users?.length ?? 0) > startCount;
  const msg = code ? `รับแจ้งเตือน ${code}` : '';
  return (
    <Sheet title="เพิ่มคนรับแจ้งเตือน" onClose={onClose}>
      <div className="stack">
        {joined ? (
          <div className="alert ok" role="status"><span>✓</span><span><b>{st.notify_users![st.notify_users!.length - 1].name}</b> รับแจ้งเตือนแล้ว เพิ่มอีกคนได้ด้วยรหัสเดิมภายใน 15 นาที</span></div>
        ) : <p className="muted">ให้คนที่จะรับแจ้งเตือน (เช่น ตัวคุณเอง) ทำตามนี้บนมือถือที่มี LINE</p>}
        {!code ? <Spinner text="กำลังขอรหัส…" /> : (
          <>
            <a className="btn btn-block btn-lg" style={{ background: '#06c755', color: '#fff' }} href={oaMessageUrl(st.basic_id ?? '', msg)} target="_blank" rel="noreferrer">เปิดแชทร้านใน LINE แล้วกดส่ง</a>
            <div className="card flat center stack-sm" style={{ background: 'var(--surface-sunken)', borderColor: 'transparent' }}>
              <p className="small muted">ปุ่มเขียวเปิดไม่ได้ (เช่น LINE บนคอมพิวเตอร์)? คัดลอกข้อความนี้ไปวางในแชทกับ {st.basic_id} แล้วกดส่ง</p>
              <p className="price" style={{ fontSize: 24, marginTop: 4 }}>{msg}</p>
              <button className="btn btn-primary btn-block" onClick={() => copyText(msg, 'คัดลอกแล้ว ไปวางในแชท LINE ร้านแล้วกดส่งได้เลย')}><Icon name="copy" size={20} />คัดลอกข้อความ</button>
              <p className="caption">รหัสใช้ได้ 15 นาที</p>
            </div>
          </>
        )}
        <button className="btn btn-outline btn-block" onClick={onClose}>เสร็จแล้ว</button>
      </div>
    </Sheet>
  );
}
