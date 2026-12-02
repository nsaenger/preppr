import { Injectable, signal } from '@angular/core';
import {
  KDF,
  deriveKek,
  exportRaw,
  fromB64,
  fromUtf8,
  importDataKey,
  importSigningKey,
  newDataKey,
  newIdentity,
  open,
  random,
  seal,
  signText,
  toB64,
  utf8,
  type IdentityKeys,
  type Sealed,
} from './crypto';
import { idb } from './idb';

/** Stored in `meta`: the random data key, wrapped by the passphrase-derived key (README §3). */
interface Keyring {
  v: 1;
  kdf: { name: string; iterations: number; salt: string };
  wrapped: Sealed;
}

interface AccountRecord extends IdentityKeys {
  displayName: string;
  createdAt: string;
}

interface Envelope extends Sealed {
  v: number; // format version (§2.13)
}

export type SessionState = 'loading' | 'none' | 'locked' | 'unlocked';
export const MIN_PASSPHRASE = 10;

@Injectable({ providedIn: 'root' })
export class Session {
  readonly state = signal<SessionState>('loading');
  readonly displayName = signal<string | null>(null);

  // Held in memory only while unlocked.
  private dataKey: CryptoKey | null = null;
  private signingKey: CryptoKey | null = null;
  private identity: Pick<IdentityKeys, 'signPublic' | 'boxPublic'> | null = null;

  async init() {
    this.state.set((await idb.get<Keyring>('meta', 'keyring')) ? 'locked' : 'none');
  }

  async create(displayName: string, passphrase: string) {
    if (await idb.get('meta', 'keyring')) throw new Error('account_exists');
    const dataKey = await newDataKey();
    const salt = random(16);
    const kek = await deriveKek(passphrase, salt, KDF.iterations);
    const keyring: Keyring = {
      v: 1,
      kdf: { name: KDF.name, iterations: KDF.iterations, salt: toB64(salt) },
      wrapped: await seal(kek, await exportRaw(dataKey), 'keyring'),
    };
    const account: AccountRecord = { displayName, createdAt: new Date().toISOString(), ...(await newIdentity()) };

    this.dataKey = await importDataKey(await exportRaw(dataKey)); // runtime copy is non-extractable
    await this.put('account', account); // write the record first: a keyring without an account is unusable
    await idb.put('meta', 'keyring', keyring);
    await this.activate(account);
  }

  async unlock(passphrase: string) {
    const keyring = await idb.get<Keyring>('meta', 'keyring');
    if (!keyring) throw new Error('no_account');
    const kek = await deriveKek(passphrase, fromB64(keyring.kdf.salt), keyring.kdf.iterations);
    try {
      this.dataKey = await importDataKey(await open(kek, keyring.wrapped, 'keyring'));
    } catch {
      throw new Error('wrong_passphrase'); // GCM auth failure = wrong passphrase
    }
    const account = await this.get<AccountRecord>('account');
    if (!account) throw new Error('corrupt_store');
    await this.activate(account);
  }

  /** Re-checks the passphrase without touching the session, e.g. before showing sensitive categories (§2.18). */
  async verify(passphrase: string): Promise<boolean> {
    const keyring = await idb.get<Keyring>('meta', 'keyring');
    if (!keyring) return false;
    try {
      await open(await deriveKek(passphrase, fromB64(keyring.kdf.salt), keyring.kdf.iterations), keyring.wrapped, 'keyring');
      return true;
    } catch {
      return false;
    }
  }

  lock() {
    this.dataKey = this.signingKey = this.identity = null;
    this.displayName.set(null);
    this.state.set('locked');
  }

  /** Encrypted record read; the key name is bound as AAD. */
  async get<T>(key: string): Promise<T | undefined> {
    const env = await idb.get<Envelope>('records', key);
    return env ? (JSON.parse(fromUtf8(await open(this.key(), env, key))) as T) : undefined;
  }

  /** Decrypts every record under a key prefix. */
  async list<T>(prefix: string): Promise<T[]> {
    const k = this.key();
    const rows = await idb.byPrefix<Envelope>('records', prefix);
    return Promise.all(rows.map(async ([key, env]) => JSON.parse(fromUtf8(await open(k, env, key))) as T));
  }

  async put(key: string, value: unknown) {
    const env: Envelope = { v: 1, ...(await seal(this.key(), utf8(JSON.stringify(value)), key)) };
    await idb.put('records', key, env);
  }

  sign(message: string) {
    if (!this.signingKey) throw new Error('locked');
    return signText(this.signingKey, message);
  }

  publicKeys() {
    if (!this.identity) throw new Error('locked');
    return this.identity;
  }

  private key() {
    if (!this.dataKey) throw new Error('locked');
    return this.dataKey;
  }

  private async activate(a: AccountRecord) {
    this.signingKey = await importSigningKey(a.signPrivate);
    this.identity = { signPublic: a.signPublic, boxPublic: a.boxPublic };
    this.displayName.set(a.displayName);
    this.state.set('unlocked');
  }
}
