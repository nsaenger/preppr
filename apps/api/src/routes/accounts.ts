import {
  API_LIMITS,
  signedMessage,
  type AccountResponse,
  type ChallengeRequest,
  type KeyBackup,
  type LoginRequest,
  type RegisterRequest,
  type WipeRequestOut,
} from '@preppr/core';
import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../auth.js';
import type { Db, Sql } from '../db.js';
import { limits } from '../rate-limit.js';
import { b64, key32, obj, sig64, uuid } from '../schemas.js';
import { b64 as enc, fail, random, secondsFromNow, sha256, unb64, verifyEd25519 } from '../util.js';

export function accountRoutes(app: FastifyInstance, sql: Sql) {
  const auth = requireAuth(sql);

  // Registration needs proof of possession of the signing key (§2.7).
  app.post<{ Body: RegisterRequest }>(
    '/accounts',
    { preHandler: limits.auth, schema: { body: obj({ signPublicKey: key32, boxPublicKey: key32, signature: sig64 }) } },
    async ({ body }, reply) => {
      const msg = signedMessage.register(body.signPublicKey, body.boxPublicKey);
      if (!verifyEd25519(unb64(body.signPublicKey), msg, unb64(body.signature))) fail(400, 'bad_signature');
      const [row] = await sql<{ id: string }[]>`
        insert into account (sign_public_key, box_public_key)
        values (${unb64(body.signPublicKey)}, ${unb64(body.boxPublicKey)})
        on conflict (sign_public_key) do nothing
        returning id`;
      if (!row) fail(409, 'already_registered');
      return reply.code(201).send({ accountId: row!.id });
    },
  );

  app.post<{ Body: ChallengeRequest }>(
    '/auth/challenge',
    { preHandler: limits.auth, schema: { body: obj({ accountId: uuid }) } },
    async ({ body }) => {
      const nonce = random();
      const expiresAt = secondsFromNow(API_LIMITS.challengeTtlSeconds);
      const rows = await sql`
        insert into auth_challenge (nonce, account_id, expires_at)
        select ${nonce}, id, ${expiresAt} from account where id = ${body.accountId}
        returning nonce`;
      if (!rows.length) fail(404, 'unknown_account');
      return { nonce: enc(nonce), expiresAt: expiresAt.toISOString() };
    },
  );

  app.post<{ Body: LoginRequest }>(
    '/auth/login',
    { preHandler: limits.auth, schema: { body: obj({ accountId: uuid, nonce: key32, signature: sig64 }) } },
    async ({ body }) => {
      // Single use: the challenge is consumed whether or not the signature is valid.
      const [row] = await sql<{ sign_public_key: Buffer }[]>`
        with used as (
          delete from auth_challenge
          where nonce = ${unb64(body.nonce)} and account_id = ${body.accountId} and expires_at > now()
          returning account_id)
        select a.sign_public_key from account a join used u on u.account_id = a.id`;
      if (!row) fail(401, 'bad_challenge');
      const msg = signedMessage.login(body.accountId, body.nonce);
      if (!verifyEd25519(row!.sign_public_key, msg, unb64(body.signature))) fail(401, 'bad_signature');

      const token = enc(random());
      const expiresAt = secondsFromNow(API_LIMITS.sessionTtlSeconds);
      await sql`insert into session (token_hash, account_id, expires_at) values (${sha256(token)}, ${body.accountId}, ${expiresAt})`;
      await sql`update account set last_seen_at = now() where id = ${body.accountId}`;
      return { token, expiresAt: expiresAt.toISOString() };
    },
  );

  app.delete('/auth/session', { preHandler: auth }, async (req, reply) => {
    await sql`delete from session where token_hash = ${sha256(req.headers.authorization!.slice(7))}`;
    return reply.code(204).send();
  });

  app.get('/accounts/me', { preHandler: auth }, async (req): Promise<AccountResponse> => {
    const [a] = await sql<{ id: string; box_public_key: Buffer; has_backup: boolean; created_at: Date }[]>`
      select id, box_public_key, key_backup is not null as has_backup, created_at from account where id = ${req.accountId}`;
    return { accountId: a!.id, boxPublicKey: enc(a!.box_public_key), hasKeyBackup: a!.has_backup, createdAt: a!.created_at.toISOString() };
  });

  // Optional encrypted key backup for moving to a new device (§2.7). Opaque to the server.
  app.put<{ Body: KeyBackup }>(
    '/accounts/me/key-backup',
    { preHandler: [auth, limits.write], schema: { body: obj({ ciphertext: b64(API_LIMITS.maxKeyBackupBytes) }) } },
    async (req, reply) => {
      await sql`update account set key_backup = ${unb64(req.body.ciphertext)} where id = ${req.accountId}`;
      return reply.code(204).send();
    },
  );

  app.get('/accounts/me/key-backup', { preHandler: auth }, async (req): Promise<KeyBackup> => {
    const [a] = await sql<{ key_backup: Buffer | null }[]>`select key_backup from account where id = ${req.accountId}`;
    if (!a?.key_backup) fail(404, 'no_backup');
    return { ciphertext: enc(a!.key_backup!) };
  });

  app.delete('/accounts/me/key-backup', { preHandler: auth }, async (req, reply) => {
    await sql`update account set key_backup = null where id = ${req.accountId}`;
    return reply.code(204).send();
  });

  // Account deletion (§2.7). Shared vaults must be handed over or deleted first, so nobody is orphaned.
  app.delete('/accounts/me', { preHandler: auth }, async (req, reply) => {
    await sql.begin(async (tx) => {
      const shared = await tx`
        select v.id from vault v
        where v.owner_id = ${req.accountId}
          and exists (select 1 from member m where m.vault_id = v.id and m.account_id <> ${req.accountId})`;
      if (shared.length) fail(409, 'owns_shared_vaults');
      await tx`delete from vault where owner_id = ${req.accountId}`;
      await tx`delete from account where id = ${req.accountId}`;
    });
    return reply.code(204).send();
  });

  // Pending wipe requests for this account (§2.8, §2.12). The client wipes, then confirms.
  app.get('/wipe-requests', { preHandler: auth }, async (req): Promise<WipeRequestOut[]> => {
    const rows = await sql<{ vault_id: string; reason: WipeRequestOut['reason']; created_at: Date }[]>`
      select vault_id, reason, created_at from wipe_request
      where account_id = ${req.accountId} and expires_at > now()`;
    return rows.map((r) => ({ vaultId: r.vault_id, reason: r.reason, createdAt: r.created_at.toISOString() }));
  });

  app.delete<{ Params: { vaultId: string } }>(
    '/wipe-requests/:vaultId',
    { preHandler: auth, schema: { params: obj({ vaultId: uuid }) } },
    async (req, reply) => {
      await sql`delete from wipe_request where vault_id = ${req.params.vaultId} and account_id = ${req.accountId}`;
      return reply.code(204).send();
    },
  );
}

/** Queues best-effort wipe requests (§2.8). */
export async function requestWipe(sql: Db, vaultId: string, accountIds: string[], reason: WipeRequestOut['reason']) {
  if (!accountIds.length) return;
  const expiresAt = secondsFromNow(API_LIMITS.wipeRetentionDays * 86400);
  const rows = accountIds.map((account_id) => ({ vault_id: vaultId, account_id, reason, expires_at: expiresAt }));
  await sql`insert into wipe_request ${sql(rows)}
            on conflict (vault_id, account_id) do update set reason = excluded.reason, expires_at = excluded.expires_at`;
}
