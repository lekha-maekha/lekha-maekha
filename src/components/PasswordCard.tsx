import { useState, type FormEvent } from 'react';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, errText, supabase } from '../lib/supabase';
import { pwProblem } from '../lib/password';
import { toast } from './ui';

/** เปลี่ยนรหัสผ่าน: ต้องใส่รหัสเดิม แล้วเครื่องอื่นที่ล็อกอินค้างไว้จะหลุดทั้งหมด */
export default function PasswordCard() {
  const [old, setOld] = useState(''); const [pw, setPw] = useState('');
  const [show, setShow] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('');
    const email = (await supabase.auth.getSession()).data.session?.user.email ?? '';
    if (!old) return setErr('กรอกรหัสผ่านปัจจุบัน');
    const p = pwProblem(pw, email); if (p) return setErr(p);
    if (pw === old) return setErr('รหัสใหม่ต้องไม่เหมือนรหัสเดิม');
    setBusy(true);
    try {
      // ตรวจรหัสเดิมด้วย client แยก เพื่อไม่ให้กระทบการล็อกอินปัจจุบัน
      const probe = createClient(SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY as string, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'lekha-probe' } });
      const chk = await probe.auth.signInWithPassword({ email, password: old });
      if (chk.error) throw /Invalid login/i.test(chk.error.message) ? new Error('รหัสผ่านปัจจุบันไม่ถูกต้อง') : chk.error;
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) throw /aal2/i.test(error.message) ? new Error('บัญชีผู้ดูแลต้องใส่รหัส 6 หลักในหน้าผู้ดูแลระบบก่อน แล้วกลับมาเปลี่ยนรหัสผ่าน') : error;
      const out = await supabase.auth.signOut({ scope: 'others' });
      setOld(''); setPw('');
      toast(out.error ? 'เปลี่ยนรหัสผ่านแล้ว แต่ออกจากระบบเครื่องอื่นไม่สำเร็จ' : 'เปลี่ยนรหัสผ่านแล้ว เครื่องอื่นต้องเข้าสู่ระบบใหม่', Boolean(out.error));
    } catch (e2) { setErr(errText(e2)); } finally { setBusy(false); }
  }
  const type = show ? 'text' : 'password';
  return (
    <details className="card">
      <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 600 }}>🔑 เปลี่ยนรหัสผ่าน</summary>
      <form className="stack" style={{ marginTop: 8 }} onSubmit={submit} noValidate>
        <label className="field"><span className="label">รหัสผ่านปัจจุบัน</span><input className="input" type={type} autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} /></label>
        <label className="field"><span className="label">รหัสผ่านใหม่ (8 ตัวขึ้นไป)</span>
          <div className="input-group"><input className="input" type={type} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button type="button" className="addon" style={{ cursor: 'pointer', minWidth: 64 }} onClick={() => setShow(!show)}>{show ? 'ซ่อน' : 'ดู'}</button></div></label>
        {err && <div className="alert bad" role="alert">{err}</div>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? <><span className="spin" />กำลังเปลี่ยน…</> : 'เปลี่ยนรหัสผ่าน'}</button>
      </form>
    </details>
  );
}
