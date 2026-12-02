import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export const fail = (status: number, code: string): never => {
  throw new HttpError(status, code);
};

export const b64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64url');
export const unb64 = (s: string) => Buffer.from(s, 'base64url');
export const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();
export const random = (n = 32) => randomBytes(n);

export const safeEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && timingSafeEqual(a, b);

/** Verifies an Ed25519 signature over a UTF-8 message; raw 32-byte public key. */
export function verifyEd25519(publicKey: Uint8Array, message: string, signature: Uint8Array): boolean {
  if (publicKey.length !== 32 || signature.length !== 64) return false;
  try {
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: b64(publicKey) }, format: 'jwk' });
    return verify(null, Buffer.from(message, 'utf8'), key, signature);
  } catch {
    return false;
  }
}

export const secondsFromNow = (s: number) => new Date(Date.now() + s * 1000);
