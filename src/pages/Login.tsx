import { useState, type FormEvent } from 'react';
import { callFn, errText, supabase } from '../lib/supabase';
import { pwProblem } from '../lib/password';
import { Icon } from '../components/ui';

export default function Login({ admin = false }: { admin?: boolean }) {
  const [mode, setMode] = useState<'signup' | 'login'>(admin ? 'login' : 'signup');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    const em = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return setErr('กรอกอีเมลให้ถูกต้อง เช่น somchai@gmail.com');
    if (mode === 'signup') { const p = pwProblem(pw, em); if (p) return setErr(p); } else if (!pw) return setErr('กรอกรหัสผ่าน');
    setBusy(true);
    try {
      if (mode === 'signup') await callFn('signup', { email: em, password: pw });
      const { error } = await supabase.auth.signInWithPassword({ email: em, password: pw });
      if (error) throw error;
          } catch (e2) {
      setErr(errText(e2));
    } finally { setBusy(false); }
  }

  return (
    <div className="page stack" style={{ paddingTop: 32 }}>
      {admin ? (
        <div className="hero stack-sm">
          <div className="row"><img src="./icon.svg" alt="" width={44} height={44} style={{ borderRadius: 12 }} /><h1 style={{ color: 'var(--aqua-ink)' }}>ผู้ดูแลระบบ</h1></div>
          <p>เลขาแม่ค้า · ตั้งราคา โปรโมชัน ตรวจสลิปค่าบริการ</p>
        </div>
      ) : (
        <div className="hero stack-sm">
        <div className="row"><img src="./icon.svg" alt="" width={44} height={44} style={{ borderRadius: 12 }} /><h1 style={{ color: 'var(--aqua-ink)' }}>เลขาแม่ค้า</h1></div>
        <p style={{ fontSize: 18, lineHeight: '28px' }}>ผู้ช่วยแม่ค้าออนไลน์ จดออเดอร์ เช็คสลิป สรุปยอดให้ทุกวัน</p>
        <ul className="small" style={{ margin: '8px 0 0', paddingLeft: 20, lineHeight: '26px' }}>
          <li>ได้ลิงก์หน้าร้าน ใส่ในเมนู LINE OA ได้ทันที</li>
          <li>ลูกค้าสั่งเอง จ่ายด้วย QR พร้อมเพย์ แนบสลิปเอง</li>
          <li>รู้ยอดขายวันนี้ สินค้าไหนขายดี ในหน้าเดียว</li>
        </ul>
      </div>
      )}

      <div className="card stack">
        <div className="chips" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'signup'} className={`chip ${mode === 'signup' ? 'on' : ''}`} style={{ justifyContent: 'center', flex: 1 }} onClick={() => { setMode('signup'); setErr(''); }}>{admin ? 'สร้างบัญชีผู้ดูแล' : 'สมัครใช้ฟรี'}</button>
          <button type="button" role="tab" aria-selected={mode === 'login'} className={`chip ${mode === 'login' ? 'on' : ''}`} style={{ justifyContent: 'center', flex: 1 }} onClick={() => { setMode('login'); setErr(''); }}>เข้าสู่ระบบ</button>
        </div>
        <form className="stack" onSubmit={submit} noValidate>
          <label className="field">
            <span className="label">อีเมล</span>
            <input className="input" type="email" inputMode="email" autoComplete="email" placeholder="เช่น somchai@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span className="label">รหัสผ่าน {mode === 'signup' && <span className="muted">(ตั้งเอง อย่างน้อย 8 ตัว)</span>}</span>
            <div className="input-group">
              <input className="input" type={show ? 'text' : 'password'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={pw} onChange={(e) => setPw(e.target.value)} />
              <button type="button" className="addon" style={{ cursor: 'pointer', minWidth: 64 }} onClick={() => setShow(!show)}>{show ? 'ซ่อน' : 'ดู'}</button>
            </div>
          </label>
          {err && <div className="alert bad" role="alert">{err}</div>}
          <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
            {busy ? <><span className="spin" />{mode === 'signup' ? 'กำลังสมัคร…' : 'กำลังเข้าสู่ระบบ…'}</> : mode === 'signup' ? (admin ? 'สร้างบัญชีผู้ดูแล' : 'สมัครและเริ่มตั้งร้าน') : 'เข้าสู่ระบบ'}
          </button>
        </form>
        {mode === 'login' && <p className="caption center">ลืมรหัสผ่าน? ติดต่อทีมงานเลขาแม่ค้า</p>}
      </div>
      {!admin && <p className="caption center row" style={{ justifyContent: 'center' }}><Icon name="check" size={16} /> สมัครฟรี ไม่ต้องผูกบัตร</p>}
    </div>
  );
}
