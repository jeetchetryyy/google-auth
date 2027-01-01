// server/lib/jwt.js
const crypto = require('crypto');

function base64urlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buf.toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64urlDecode(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64');
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sign(payload, secret, options = {}) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iat: now,
    ...payload,
    ...(options.expiresIn ? { exp: now + options.expiresIn } : {}),
  };

  const encodedHeader = base64urlEncode(JSON.stringify(header));
  const encodedPayload = base64urlEncode(JSON.stringify(claims));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest();

  return `${signingInput}.${base64urlEncode(signature)}`;
}

function verify(token, secret, options = {}) {
  if (typeof token !== 'string') {
    return { valid: false, reason: 'token_not_string' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'malformed_token' };
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;

  let header;
  try {
    header = JSON.parse(base64urlDecode(encodedHeader).toString('utf8'));
  } catch {
    return { valid: false, reason: 'invalid_header' };
  }

  if (header.alg !== 'HS256') {
    return { valid: false, reason: 'unsupported_alg' };
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest();

  let providedSig;
  try {
    providedSig = base64urlDecode(encodedSignature);
  } catch {
    return { valid: false, reason: 'invalid_signature_encoding' };
  }

  if (!timingSafeEqual(expectedSig, providedSig)) {
    return { valid: false, reason: 'invalid_signature' };
  }

  let payload;
  try {
    payload = JSON.parse(base64urlDecode(encodedPayload).toString('utf8'));
  } catch {
    return { valid: false, reason: 'invalid_payload' };
  }

  const now = Math.floor(Date.now() / 1000);

  if (typeof payload.exp !== 'number') {
    return { valid: false, reason: 'missing_exp' };
  }
  if (now >= payload.exp) {
    return { valid: false, reason: 'expired' };
  }

  const clockSkew = options.clockSkewSeconds ?? 60;
  if (typeof payload.iat === 'number' && payload.iat > now + clockSkew) {
    return { valid: false, reason: 'iat_in_future' };
  }

  return { valid: true, payload };
}

module.exports = { sign, verify, base64urlEncode, base64urlDecode };