import {
  API_LIMITS,
  signedMessage,
  type CreateShareRequest,
  type CreateVaultRequest,
  type MemberInfo,
  type Permissions,
  type RedeemShareRequest,
  type ShareInfo,
  type TransferRequest,
  type UpdateMemberRequest,
  type VaultSummary,
  type WrappedKey,
} from '@preppr/core';
import type { FastifyInstance } from 'fastify';
import { isAdmin, isOwner, membership, requireAdmin } from '../access.js';
import { requireAuth } from '../auth.js';
import type { Db, Sql } from '../db.js';
import { limits } from '../rate-limit.js';
import { b64, id, key32, obj, permissionProps, permissionsRequired, sig64, uuid, vaultParams } from '../schemas.js';
import { b64 as enc, fail, safeEqual, secondsFromNow, sha256, unb64, verifyEd25519 } from '../util.js';
import { requestWipe } from './accounts.js';

type VaultParams = { vaultId: string };
type MemberParams = VaultParams & { accountId: string };
const memberParams = obj({ vaultId: uuid, accountId: uuid });
const wipeQuery = { type: 'object', properties: { wipe: { type: 'boolean', default: false } } };

async function setGrants(sql: Db, vaultId: string, accountId: string, categories: string[], inventories: string[]) {
  await sql`delete from member_grant where vault_id = ${vaultId} and account_id = ${accountId}`;
  const rows = [
    ...categories.map((target_id) => ({ vault_id: vaultId, account_id: accountId, kind: 'category', target_id })),
    ...inventories.map((target_id) => ({ vault_id: vaultId, account_id: accountId, kind: 'inventory', target_id })),
  ];
  if (rows.length) await sql`insert into member_grant ${sql(rows)}`;
}

export function vaultRoutes(app: FastifyInstance, sql: Sql) {
  const auth = requireAuth(sql);

  // Enabling cloud sync creates the user's vault; they become owner and admin (§2.8).
  app.post<{ Body: CreateVaultRequest }>(
    '/vaults',
    { preHandler: [auth, limits.write], schema: { body: obj({ baseKeyId: id }) } },
    async (req, reply) => {
      const vaultId = await sql.begin(async (tx) => {
        const [v] = await tx<{ id: string }[]>`
          insert into vault (owner_id, base_key_id) values (${req.accountId}, ${req.body.baseKeyId}) returning id`;
        await tx`insert into member (vault_id, account_id, role, access, local_copy)
                 values (${v!.id}, ${req.accountId}, 'admin', 'readwrite', true)`;
        return v!.id;
      });
      return reply.code(201).send({ vaultId });
    },
  );

  app.get('/vaults', { preHandler: auth }, async (req): Promise<VaultSummary[]> => {
    const ids = await sql<{ vault_id: string }[]>`select vault_id from member where account_id = ${req.accountId}`;
    return Promise.all(ids.map((r) => summary(r.vault_id, req.accountId)));
  });

  app.get<{ Params: VaultParams }>('/vaults/:vaultId', { preHandler: auth, schema: { params: vaultParams } }, (req) =>
    summary(req.params.vaultId, req.accountId),
  );

  async function summary(vaultId: string, accountId: string): Promise<VaultSummary> {
    const m = await membership(sql, vaultId, accountId);
    const [v] = await sql<{ base_key_id: string; seq: string }[]>`select base_key_id, seq from vault where id = ${vaultId}`;
    return {
      vaultId,
      ownerId: m.ownerId,
      state: m.state,
      baseKeyId: v!.base_key_id,
      seq: Number(v!.seq),
      role: m.role,
      access: m.access,
      localCopy: m.localCopy,
      categories: m.categories,
      inventories: m.inventories,
    };
  }

  // Owner deletes the vault, optionally asking members' devices to wipe their copies (§2.8).
  app.delete<{ Params: VaultParams; Querystring: { wipe: boolean } }>(
    '/vaults/:vaultId',
    { preHandler: auth, schema: { params: vaultParams, querystring: wipeQuery } },
    async (req, reply) => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      if (!isOwner(m)) fail(403, 'owner_only');
      await sql.begin(async (tx) => {
        if (req.query.wipe) {
          const others = await tx<{ account_id: string }[]>`
            select account_id from member where vault_id = ${m.vaultId} and account_id <> ${req.accountId}`;
          await requestWipe(tx, m.vaultId, others.map((o) => o.account_id), 'vault_deleted');
        }
        await tx`delete from vault where id = ${m.vaultId}`;
      });
      return reply.code(204).send();
    },
  );

  // --- members ---

  app.get<{ Params: VaultParams }>(
    '/vaults/:vaultId/members',
    { preHandler: auth, schema: { params: vaultParams } },
    async (req): Promise<MemberInfo[]> => {
      requireAdmin(await membership(sql, req.params.vaultId, req.accountId));
      const rows = await sql<
        { account_id: string; role: MemberInfo['role']; access: MemberInfo['access']; local_copy: boolean; key_proof: Buffer | null; joined_at: Date; box_public_key: Buffer; categories: string[]; inventories: string[] }[]
      >`
        select m.account_id, m.role, m.access, m.local_copy, m.key_proof, m.joined_at, a.box_public_key,
          coalesce(array_agg(g.target_id) filter (where g.kind = 'category'), '{}') as categories,
          coalesce(array_agg(g.target_id) filter (where g.kind = 'inventory'), '{}') as inventories
        from member m
        join account a on a.id = m.account_id
        left join member_grant g on g.vault_id = m.vault_id and g.account_id = m.account_id
        where m.vault_id = ${req.params.vaultId}
        group by m.account_id, m.role, m.access, m.local_copy, m.key_proof, m.joined_at, a.box_public_key
        order by m.joined_at`;
      return rows.map((r) => ({
        accountId: r.account_id,
        role: r.role,
        access: r.access,
        localCopy: r.local_copy,
        categories: r.categories,
        inventories: r.inventories,
        boxPublicKey: enc(r.box_public_key),
        keyProof: r.key_proof ? enc(r.key_proof) : null,
        joinedAt: r.joined_at.toISOString(),
      }));
    },
  );

  // Change permissions (§2.10). Removing categories requires the client to rotate keys (§2.11).
  app.patch<{ Params: MemberParams; Body: UpdateMemberRequest }>(
    '/vaults/:vaultId/members/:accountId',
    { preHandler: [auth, limits.write], schema: { params: memberParams, body: obj(permissionProps, []) } },
    async (req) => {
      const me = await membership(sql, req.params.vaultId, req.accountId);
      requireAdmin(me);
      const target = await membership(sql, req.params.vaultId, req.params.accountId);
      if (isOwner(target)) fail(403, 'cannot_modify_owner');
      if ((target.role === 'admin' || req.body.role === 'admin') && !isOwner(me)) fail(403, 'owner_only');
      if (req.body.localCopy === true && !target.localCopy) fail(409, 'local_copy_requires_reshare');

      const next: Permissions = { ...target, ...req.body };
      const lostCategory = target.categories.some((c) => !next.categories.includes(c));
      await sql.begin(async (tx) => {
        await tx`update member set role = ${next.role}, access = ${next.access}, local_copy = ${next.localCopy}
                 where vault_id = ${me.vaultId} and account_id = ${target.accountId}`;
        await setGrants(tx, me.vaultId, target.accountId, next.categories, next.inventories);
        if (target.localCopy && !next.localCopy) await requestWipe(tx, me.vaultId, [target.accountId], 'local_copy_disabled');
      });
      return { rotationRequired: lostCategory || (target.role === 'admin' && next.role !== 'admin') };
    },
  );

  app.delete<{ Params: MemberParams; Querystring: { wipe: boolean } }>(
    '/vaults/:vaultId/members/:accountId',
    { preHandler: auth, schema: { params: memberParams, querystring: wipeQuery } },
    async (req) => {
      const me = await membership(sql, req.params.vaultId, req.accountId);
      requireAdmin(me);
      const target = await membership(sql, req.params.vaultId, req.params.accountId);
      if (isOwner(target)) fail(403, 'cannot_remove_owner');
      if (target.role === 'admin' && !isOwner(me)) fail(403, 'owner_only');
      await sql.begin(async (tx) => {
        await tx`delete from member where vault_id = ${me.vaultId} and account_id = ${target.accountId}`;
        if (req.query.wipe) await requestWipe(tx, me.vaultId, [target.accountId], 'removed');
      });
      return { rotationRequired: true };
    },
  );

  // Leaving (§2.9). The owner must hand over ownership first.
  app.delete<{ Params: VaultParams }>(
    '/vaults/:vaultId/membership',
    { preHandler: auth, schema: { params: vaultParams } },
    async (req, reply) => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      if (isOwner(m)) fail(409, 'owner_must_transfer');
      await sql`delete from member where vault_id = ${m.vaultId} and account_id = ${req.accountId}`;
      return reply.code(204).send();
    },
  );

  // Ownership hand-over, confirmed in person: the new owner signs the transfer on their device (§2.9).
  app.post<{ Params: VaultParams; Body: TransferRequest }>(
    '/vaults/:vaultId/transfer',
    { preHandler: auth, schema: { params: vaultParams, body: obj({ newOwnerId: uuid, signature: sig64 }) } },
    async (req, reply) => {
      const me = await membership(sql, req.params.vaultId, req.accountId);
      if (!isOwner(me)) fail(403, 'owner_only');
      const target = await membership(sql, me.vaultId, req.body.newOwnerId);
      if (!isAdmin(target)) fail(409, 'new_owner_must_be_admin');
      const [a] = await sql<{ sign_public_key: Buffer }[]>`select sign_public_key from account where id = ${target.accountId}`;
      const msg = signedMessage.transfer(me.vaultId, me.accountId, target.accountId);
      if (!verifyEd25519(a!.sign_public_key, msg, unb64(req.body.signature))) fail(400, 'bad_signature');
      await sql`update vault set owner_id = ${target.accountId} where id = ${me.vaultId}`;
      return reply.code(204).send();
    },
  );

  // --- in-person sharing (§2.9) ---

  // Permissions reach the server before the QR code is shown; the QR only carries the redeem token.
  app.post<{ Params: VaultParams; Body: CreateShareRequest }>(
    '/vaults/:vaultId/shares',
    {
      preHandler: [auth, limits.write],
      schema: {
        params: vaultParams,
        body: obj(
          { ...permissionProps, redeemVerifier: key32, ttlSeconds: { type: 'integer', minimum: 60, maximum: API_LIMITS.shareTtlSeconds } },
          [...permissionsRequired, 'redeemVerifier'],
        ),
      },
    },
    async (req, reply): Promise<ShareInfo> => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      requireAdmin(m);
      if (m.state !== 'active') fail(409, 'vault_rotating');
      if (req.body.role === 'admin' && !isOwner(m)) fail(403, 'owner_only');
      const b = req.body;
      const expiresAt = secondsFromNow(b.ttlSeconds ?? API_LIMITS.shareTtlSeconds);
      const [s] = await sql<{ id: string }[]>`
        insert into share (vault_id, created_by, role, access, local_copy, categories, inventories, redeem_verifier, expires_at)
        values (${m.vaultId}, ${req.accountId}, ${b.role}, ${b.access}, ${b.localCopy}, ${b.categories}, ${b.inventories},
                ${unb64(b.redeemVerifier)}, ${expiresAt})
        returning id`;
      reply.code(201);
      return { shareId: s!.id, expiresAt: expiresAt.toISOString(), status: 'pending', role: b.role, access: b.access, localCopy: b.localCopy, categories: b.categories, inventories: b.inventories };
    },
  );

  app.get<{ Params: VaultParams }>(
    '/vaults/:vaultId/shares',
    { preHandler: auth, schema: { params: vaultParams } },
    async (req): Promise<ShareInfo[]> => {
      requireAdmin(await membership(sql, req.params.vaultId, req.accountId));
      const rows = await sql<
        { id: string; role: ShareInfo['role']; access: ShareInfo['access']; local_copy: boolean; categories: string[]; inventories: string[]; expires_at: Date }[]
      >`
        select id, role, access, local_copy, categories, inventories, expires_at from share
        where vault_id = ${req.params.vaultId} and status = 'pending' and expires_at > now()
        order by created_at`;
      return rows.map((r) => ({
        shareId: r.id, status: 'pending', expiresAt: r.expires_at.toISOString(),
        role: r.role, access: r.access, localCopy: r.local_copy, categories: r.categories, inventories: r.inventories,
      }));
    },
  );

  app.delete<{ Params: VaultParams & { shareId: string } }>(
    '/vaults/:vaultId/shares/:shareId',
    { preHandler: auth, schema: { params: obj({ vaultId: uuid, shareId: uuid }) } },
    async (req, reply) => {
      requireAdmin(await membership(sql, req.params.vaultId, req.accountId));
      await sql`update share set status = 'cancelled'
                where id = ${req.params.shareId} and vault_id = ${req.params.vaultId} and status = 'pending'`;
      return reply.code(204).send();
    },
  );

  // The new member redeems the scanned QR code. keyProof = MAC(share secret, their box key), checked by admins.
  app.post<{ Params: { shareId: string }; Body: RedeemShareRequest }>(
    '/shares/:shareId/redeem',
    { preHandler: [limits.redeem, auth], schema: { params: obj({ shareId: uuid }), body: obj({ redeemToken: key32, keyProof: key32 }) } },
    async (req): Promise<VaultSummary> => {
      const vaultId = await sql.begin(async (tx) => {
        const [s] = await tx<
          { vault_id: string; role: string; access: string; local_copy: boolean; categories: string[]; inventories: string[]; redeem_verifier: Buffer; status: string; expires_at: Date }[]
        >`select * from share where id = ${req.params.shareId} for update`;
        // Same error for unknown, used, expired and wrong token: nothing to probe.
        const valid = s && s.status === 'pending' && s.expires_at > new Date() && safeEqual(sha256(unb64(req.body.redeemToken)), s.redeem_verifier);
        if (!valid) fail(404, 'share_invalid');
        const existing = await tx`select 1 from member where vault_id = ${s!.vault_id} and account_id = ${req.accountId}`;
        if (existing.length) fail(409, 'already_member');

        await tx`insert into member (vault_id, account_id, role, access, local_copy, key_proof)
                 values (${s!.vault_id}, ${req.accountId}, ${s!.role}, ${s!.access}, ${s!.local_copy}, ${unb64(req.body.keyProof)})`;
        await setGrants(tx, s!.vault_id, req.accountId, s!.categories, s!.inventories);
        await tx`update share set status = 'redeemed', redeemed_by = ${req.accountId} where id = ${req.params.shareId}`;
        return s!.vault_id;
      });
      return summary(vaultId, req.accountId);
    },
  );

  // --- wrapped keys (§2.9 changing permissions, §2.11 rotation) ---

  app.get<{ Params: VaultParams }>(
    '/vaults/:vaultId/keys',
    { preHandler: auth, schema: { params: vaultParams } },
    async (req): Promise<WrappedKey[]> => {
      await membership(sql, req.params.vaultId, req.accountId);
      const rows = await sql<{ key_id: string; ciphertext: Buffer }[]>`
        select key_id, ciphertext from wrapped_key where vault_id = ${req.params.vaultId} and account_id = ${req.accountId}`;
      return rows.map((r) => ({ keyId: r.key_id, ciphertext: enc(r.ciphertext) }));
    },
  );

  app.put<{ Params: MemberParams; Body: { keys: WrappedKey[]; replace?: boolean } }>(
    '/vaults/:vaultId/members/:accountId/keys',
    {
      preHandler: [auth, limits.write],
      schema: {
        params: memberParams,
        body: obj(
          { keys: { type: 'array', maxItems: 1000, items: obj({ keyId: id, ciphertext: b64(1024) }) }, replace: { type: 'boolean' } },
          ['keys'],
        ),
      },
    },
    async (req, reply) => {
      requireAdmin(await membership(sql, req.params.vaultId, req.accountId));
      await membership(sql, req.params.vaultId, req.params.accountId);
      const { vaultId, accountId } = req.params;
      await sql.begin(async (tx) => {
        if (req.body.replace) await tx`delete from wrapped_key where vault_id = ${vaultId} and account_id = ${accountId}`;
        const rows = req.body.keys.map((k) => ({ vault_id: vaultId, account_id: accountId, key_id: k.keyId, ciphertext: unb64(k.ciphertext) }));
        if (rows.length)
          await tx`insert into wrapped_key ${tx(rows)}
                   on conflict (vault_id, account_id, key_id) do update set ciphertext = excluded.ciphertext, created_at = now()`;
      });
      return reply.code(204).send();
    },
  );
}
