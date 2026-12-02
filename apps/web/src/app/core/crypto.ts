// WebCrypto only (README §3: no home-made primitives). Binary values are base64url on the wire and at rest.
export type Bytes = Uint8Array<ArrayBuffer>;

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

export const utf8 = (s: string): Bytes => enc.encode(s);
export const fromUtf8 = (b: Bytes) => dec.decode(b);
export const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

export function toB64(b: ArrayBuffer | Bytes): string {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64(s: string): Bytes {
  const p = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(p + '==='.slice((p.length + 3) % 4)), (c) => c.charCodeAt(0));
}

export const sha256 = async (b: Bytes): Promise<Bytes> => new Uint8Array(await subtle().digest('SHA-256', b));

// --- passphrase → key-encryption key. PBKDF2 is the README's fallback until Argon2id (libsodium) lands. ---
export const KDF = { name: 'PBKDF2-SHA256', iterations: 600_000 } as const;

export async function deriveKek(passphrase: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', utf8(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// --- AES-256-GCM. `aad` binds a ciphertext to its storage slot so records can't be swapped. ---
export interface Sealed { iv: string; ct: string }

export async function seal(key: CryptoKey, data: Bytes, aad: string): Promise<Sealed> {
  const iv = random(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: utf8(aad) }, key, data);
  return { iv: toB64(iv), ct: toB64(ct) };
}

export async function open(key: CryptoKey, s: Sealed, aad: string): Promise<Bytes> {
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(s.iv), additionalData: utf8(aad) }, key, fromB64(s.ct)));
}

export const newDataKey = () => subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
export const exportRaw = async (k: CryptoKey): Promise<Bytes> => new Uint8Array(await subtle().exportKey('raw', k));
export const importDataKey = (raw: Bytes) => subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);

// --- account identity: Ed25519 for login signatures, X25519 for receiving vault keys (§2.7) ---
export interface IdentityKeys {
  signPublic: string;
  signPrivate: string; // pkcs8
  boxPublic: string;
  boxPrivate: string; // pkcs8
}

export async function newIdentity(): Promise<IdentityKeys> {
  const sign = (await subtle().generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const box = (await subtle().generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    signPublic: toB64(await subtle().exportKey('raw', sign.publicKey)),
    signPrivate: toB64(await subtle().exportKey('pkcs8', sign.privateKey)),
    boxPublic: toB64(await subtle().exportKey('raw', box.publicKey)),
    boxPrivate: toB64(await subtle().exportKey('pkcs8', box.privateKey)),
  };
}

export const importSigningKey = (pkcs8: string) => subtle().importKey('pkcs8', fromB64(pkcs8), { name: 'Ed25519' }, false, ['sign']);

export async function signText(key: CryptoKey, message: string): Promise<string> {
  return toB64(await subtle().sign({ name: 'Ed25519' }, key, utf8(message)));
}

/** True when the browser has everything Preppr needs (Ed25519/X25519 landed in all major engines in 2024–25). */
export async function cryptoSupported(): Promise<boolean> {
  try {
    if (!globalThis.crypto?.subtle || !globalThis.indexedDB) return false;
    await subtle().generateKey({ name: 'Ed25519' }, false, ['sign']);
    await subtle().generateKey({ name: 'X25519' }, false, ['deriveBits']);
    return true;
  } catch {
    return false;
  }
}
