import { expect, test } from 'vitest';
import { pwProblem } from './password';
test('weak passwords are refused', () => {
  for (const p of ['1234567', '12345678', '11111111', 'password1', 'somchai99']) expect(pwProblem(p, 'somchai99@x.com')).not.toBe('');
  expect(pwProblem('mango-7421', 'somchai99@x.com')).toBe('');
});
