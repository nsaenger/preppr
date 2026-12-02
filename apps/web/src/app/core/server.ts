import { Injectable, effect, inject, isDevMode, signal } from '@angular/core';
import {
  signedMessage,
  type ChallengeResponse,
  type LoginResponse,
  type RegisterResponse,
} from '@preppr/core';
import { idb } from './idb';
import { Session } from './session';

export type ServerMode = 'local' | 'prepper' | 'selfhosted';

/** Kept in `meta` so the login screen can preselect it before unlock (§2.7 server selection). */
export interface ServerSettings {
  mode: ServerMode;
  url: string | null; // self-hosted origin, e.g. https://preppr.example.org
  consented: boolean; // opt-in to cloud sync was given for a non-local mode
}

export type ServerStatus =
  | { kind: 'off' }
  | { kind: 'connecting' }
  | { kind: 'online'; accountId: string }
  | { kind: 'error'; code: string };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const PREPPER_ORIGIN = 'https://app.preppr.ninesun.de';
const DEFAULT_SETTINGS: ServerSettings = { mode: 'local', url: null, consented: false };

/** https only; plain http is accepted for localhost so self-hosting can be tried locally. */
export function normalizeServerUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null;
    return u.origin;
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class Server {
  private readonly session = inject(Session);
  readonly settings = signal<ServerSettings>(DEFAULT_SETTINGS);
  readonly status = signal<ServerStatus>({ kind: 'off' });
  private token: string | null = null;

  constructor() {
    // Locking drops the server session as well.
    effect(() => {
      if (this.session.state() !== 'unlocked') {
        this.token = null;
        this.status.set({ kind: 'off' });
      }
    });
  }

  async init() {
    this.settings.set((await idb.get<ServerSettings>('meta', 'server')) ?? DEFAULT_SETTINGS);
  }

  async save(next: ServerSettings) {
    if (next.mode !== 'local' && !next.consented) throw new Error('consent_required');
    if (next.mode === 'selfhosted') {
      const url = next.url && normalizeServerUrl(next.url);
      if (!url) throw new Error('url_invalid');
      if (!(await this.healthy(url))) throw new Error('server_unreachable');
      next = { ...next, url };
    }
    await idb.put('meta', 'server', next);
    this.settings.set(next);
  }

  /** Registers this account on the selected server if needed, then logs in with a signed challenge. */
  async connect() {
    if (this.settings().mode === 'local') return this.status.set({ kind: 'off' });
    this.status.set({ kind: 'connecting' });
    try {
      let accountId = await this.knownAccountId();
      if (!accountId) accountId = await this.register();
      try {
        await this.login(accountId);
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'unknown_account')) throw e;
        accountId = await this.register(); // server was reset or is new to us
        await this.login(accountId);
      }
      this.status.set({ kind: 'online', accountId });
    } catch (e) {
      this.token = null;
      this.status.set({ kind: 'error', code: e instanceof ApiError ? e.code : 'server_unreachable' });
    }
  }

  async logout() {
    if (this.token) await this.call('DELETE', '/auth/session').catch(() => undefined);
    this.token = null;
    this.status.set({ kind: 'off' });
  }

  /** Authenticated JSON request against the selected server. */
  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(this.apiBase() + path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      referrerPolicy: 'no-referrer',
      credentials: 'omit',
    });
    const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
    if (!res.ok) throw new ApiError(res.status, (data as { error?: string } | undefined)?.error ?? 'http_' + res.status);
    return data as T;
  }

  apiBase(): string {
    const s = this.settings();
    if (s.mode === 'selfhosted' && s.url) return s.url + '/api';
    return (isDevMode() ? '' : PREPPER_ORIGIN) + '/api'; // dev: proxied to the local API
  }

  private async healthy(origin: string) {
    try {
      const res = await fetch(origin + '/api/health', { credentials: 'omit', referrerPolicy: 'no-referrer' });
      return res.ok && (await res.json())?.ok === true;
    } catch {
      return false;
    }
  }

  private async knownAccountId() {
    return (await this.session.get<Record<string, string>>('server-accounts'))?.[this.apiBase()];
  }

  private async register() {
    const { signPublic, boxPublic } = this.session.publicKeys();
    const signature = await this.session.sign(signedMessage.register(signPublic, boxPublic));
    const { accountId } = await this.call<RegisterResponse>('POST', '/accounts', { signPublicKey: signPublic, boxPublicKey: boxPublic, signature });
    const map = (await this.session.get<Record<string, string>>('server-accounts')) ?? {};
    await this.session.put('server-accounts', { ...map, [this.apiBase()]: accountId });
    return accountId;
  }

  private async login(accountId: string) {
    const { nonce } = await this.call<ChallengeResponse>('POST', '/auth/challenge', { accountId });
    const signature = await this.session.sign(signedMessage.login(accountId, nonce));
    this.token = (await this.call<LoginResponse>('POST', '/auth/login', { accountId, nonce, signature })).token;
  }
}
