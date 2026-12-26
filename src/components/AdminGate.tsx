import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { errText, supabase } from '../lib/supabase';
import { Icon, QrImg, Spinner, copyText, toast } from './ui';

type S = { step: 'load' } | { step: 'ok' } | { step: 'error'; msg: string } | { step: 'code'; factor: string } | { step: 'enroll'; factor: string; uri: string; secret: string };

/** หน้าผู้ดูแลระบบเปิดได้เมื่อใส่รหัส 6 หลักจากแอปยืนยันตัวตนแล้ว (ฐานข้อมูลตรวจซ้ำอีกชั้น) */
export default function AdminGate({ children }: { children: ReactNode }) {
  const [s, setS] = useState<S>({ step: 'load' });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const start = useCallback(async () => {
    setS({ step: 'load' });
    try {
      const g = await supabase.rpc('admin_gate');
      if (g.error) throw g.error;
      const { admin, verified } = g.data as { admin: boolean; verified: boolean };
      if (!admin || verified) return setS({ step: 'ok' }); // ไม่ใช่ผู้ดูแล: หน้า Admin แจ้งเองว่าไม่มีสิทธิ์
      const f = await supabase.auth.mfa.listFactors();
      if (f.error) throw f.error;
      const have = f.data.totp[0];
      if (have) return setS({ step: 'code', factor: have.id });
      // ตั้งค่าค้างไว้จากครั้งก่อน: ลบแล้วเริ่มใหม่
      for (const x of f.data.all.filter((x) => x.status === 'unverified')) await supabase.auth.mfa.unenroll({ factorId: x.id });
      const e = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'เลขาแม่ค้า', friendlyName: 'ผู้ดูแลระบบ' });
      if (e.error) throw e.error;
      setS({ step: 'enroll', factor: e.data.id, uri: e.data.totp.uri, secret: e.data.totp.secret });
    } catch (e) { setS({ step: 'error', msg: errText(e) }); }
  }, []);
  useEffect(() => { start(); }, [start]);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (s.step !== 'code' && s.step !== 'enroll') return;
    if (!/^[0-9]{6}$/.test(code)) return setErr('กรอกตัวเลขให้ครบ 6 หลัก');
    setErr(''); setBusy(true);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: s.factor, code });
    setBusy(false);
    if (error) { setCode(''); return setErr(/invalid|expired/i.test(error.message) ? 'รหัสไม่ถูกต้องหรือหมดเวลา ดูรหัสใหม่ในแอปแล้วลองอีกครั้ง' : errText(error)); }
    if (s.step === 'enroll') toast('เปิดการยืนยัน 2 ชั้นแล้ว');
    setS({ step: 'ok' });
  }

  if (s.step === 'load') return <Spinner text="กำลังตรวจสิทธิ์ผู้ดูแล…" />;
  if (s.step === 'ok') return <>{children}</>;
  if (s.step === 'error') return <div className="empty"><div className="ico">⚠️</div><h2>เปิดหน้าผู้ดูแลไม่สำเร็จ</h2><p style={{ marginTop: 8 }}>{s.msg}</p><button className="btn btn-outline" style={{ marginTop: 16 }} onClick={start}>ลองใหม่</button></div>;
  return (
    <form className="card stack" onSubmit={submit} noValidate>
      <h2>🔐 {s.step === 'enroll' ? 'ตั้งค่ายืนยันตัวตน 2 ชั้น' : 'ใส่รหัสจากแอปยืนยันตัวตน'}</h2>
      {s.step === 'enroll' ? (
        <>
          <p className="small">ทำครั้งเดียว เพื่อไม่ให้คนที่รู้รหัสผ่านเข้าหน้าผู้ดูแลได้</p>
          <p><b>1.</b> ติดตั้งแอป Google Authenticator ในมือถือ</p>
          <p><b>2.</b> เปิดแอป กดเครื่องหมาย + แล้วสแกน QR นี้</p>
          <QrImg text={s.uri} alt="QR สำหรับแอปยืนยันตัวตน" />
          <a className="btn btn-outline btn-block" href={s.uri}><Icon name="phone" size={20} />ใช้มือถือเครื่องเดียวกัน? กดเปิดแอป</a>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => copyText(s.secret, 'คัดลอกรหัสตั้งค่าแล้ว วางในแอปได้เลย')}><Icon name="copy" size={20} />สแกนไม่ได้? คัดลอกรหัสตั้งค่า</button>
          <div className="alert warn"><span>⚠️</span><span>อย่าลบบัญชีนี้ออกจากแอป ถ้ามือถือหายต้องให้ทีมงานรีเซ็ตให้</span></div>
        </>
      ) : <p className="small muted">เปิดแอป Google Authenticator แล้วดูรหัสของ “เลขาแม่ค้า”</p>}
      <label className="field"><span className="label">{s.step === 'enroll' ? '3. ใส่รหัส 6 หลักที่ขึ้นในแอป' : 'รหัส 6 หลัก'}</span>
        <input className={`input ${err ? 'bad' : ''}`} autoFocus={s.step === 'code'} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" style={{ fontSize: 24, letterSpacing: 8, textAlign: 'center' }} value={code} onChange={(e) => { setCode(e.target.value.replace(/[^0-9]/g, '')); setErr(''); }} />
        {err && <div className="err" role="alert">{err}</div>}</label>
      <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? <><span className="spin" />กำลังตรวจรหัส…</> : 'ยืนยัน'}</button>
    </form>
  );
}
