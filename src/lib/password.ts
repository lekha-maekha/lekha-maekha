/** Why a new password is too weak ('' = fine). Same rule as supabase/functions/signup. */
export function pwProblem(pw: string, email = ''): string {
  if (pw.length < 8) return 'รหัสผ่านต้องมี 8 ตัวขึ้นไป';
  if (pw.length > 72) return 'รหัสผ่านยาวเกินไป';
  const p = pw.toLowerCase();
  const user = email.toLowerCase().split('@')[0];
  if (/^(.)\1+$/.test(p) || '01234567890123456789'.includes(p) || '98765432109876543210'.includes(p) || /^(password|qwerty|abcd1234|iloveyou)/.test(p) || (user.length >= 4 && p === user) || p === email.toLowerCase())
    return 'รหัสผ่านเดาง่ายเกินไป ลองผสมตัวอักษรกับตัวเลข';
  return '';
}
