// tests/jwt.test.js
const { sign, verify, base64urlEncode, base64urlDecode } = require('../server/lib/jwt');

const SECRET = 'test-secret-do-not-use-in-prod';

describe('base64url', () => {
  test('round-trips arbitrary bytes', () => {
    const input = Buffer.from([0x00, 0xff, 0x10, 0xfb, 0xef]);
    expect(base64urlDecode(base64urlEncode(input))).toEqual(input);
  });

  test('produces url-safe output with no padding', () => {
    const out = base64urlEncode('any carnal pleasure.');
    expect(out).not.toMatch(/[+/=]/);
  });
});

describe('sign + verify', () => {
  test('happy path', () => {
    const token = sign({ sub: 'user-1' }, SECRET, { expiresIn: 3600 });
    const result = verify(token, SECRET);
    expect(result.valid).toBe(true);
    expect(result.payload.sub).toBe('user-1');
  });

  test('rejects tampered payload', () => {
    const token = sign({ sub: 'user-1' }, SECRET, { expiresIn: 3600 });
    const [h, p, s] = token.split('.');
    const tamperedPayload = base64urlEncode(
      JSON.stringify({ sub: 'admin', exp: 9999999999 })
    );
    const tampered = `${h}.${tamperedPayload}.${s}`;
    expect(verify(tampered, SECRET)).toEqual({
      valid: false,
      reason: 'invalid_signature',
    });
  });

  test('rejects wrong secret', () => {
    const token = sign({ sub: 'user-1' }, SECRET, { expiresIn: 3600 });
    expect(verify(token, 'wrong-secret')).toEqual({
      valid: false,
      reason: 'invalid_signature',
    });
  });

  test('rejects expired token', () => {
    const token = sign({ sub: 'user-1' }, SECRET, { expiresIn: -10 });
    expect(verify(token, SECRET)).toEqual({ valid: false, reason: 'expired' });
  });

  test('rejects alg: none attack', () => {
    const header = base64urlEncode(JSON.stringify({ alg: 'none', typ: 'JWT' }));
    const payload = base64urlEncode(
      JSON.stringify({ sub: 'admin', iat: 1, exp: 9999999999 })
    );
    const forged = `${header}.${payload}.`;
    expect(verify(forged, SECRET)).toEqual({
      valid: false,
      reason: 'unsupported_alg',
    });
  });

  test('rejects malformed tokens', () => {
    expect(verify('not-a-jwt', SECRET).valid).toBe(false);
    expect(verify('a.b', SECRET).valid).toBe(false);
    expect(verify('a.b.c', SECRET).valid).toBe(false);
    expect(verify(null, SECRET).valid).toBe(false);
  });

  test('rejects missing exp', () => {
    const token = sign({ sub: 'user-1' }, SECRET);
    expect(verify(token, SECRET)).toEqual({
      valid: false,
      reason: 'missing_exp',
    });
  });
});