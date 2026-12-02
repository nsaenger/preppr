import {
  API_LIMITS,
  type ChangeEntryOut,
  type CheckpointIn,
  type CheckpointOut,
  type CorrectionOut,
  type CorrectionRequest,
  type FinishRotationRequest,
  type PullChangesResponse,
  type PushChangesRequest,
  type PushChangesResponse,
  type ReencryptRequest,
} from '@preppr/core';
import type { FastifyInstance } from 'fastify';
import { canWrite, membership, readFilter, requireAdmin } from '../access.js';
import { requireAuth } from '../auth.js';
import type { Db, Sql } from '../db.js';
import { limits } from '../rate-limit.js';
import { hlc, id, nullableId, obj, payload, uuid, vaultParams } from '../schemas.js';
import { b64 as enc, fail, unb64 } from '../util.js';

type VaultParams = { vaultId: string };
const bigBody = Math.ceil(API_LIMITS.maxBatchBytes * 1.4);
const formatVersion = { type: 'integer', minimum: 1, maximum: 1000 };
const entrySchema = obj({ id, hlc, categoryId: nullableId, inventoryId: nullableId, keyId: id, formatVersion, payload });
const reencryptItem = obj({ id, keyId: id, payload });

/** Reserves `n` sequence numbers for a vault; must run inside the transaction that uses them. */
async function reserveSeq(tx: Db, vaultId: string, n: number) {
  const [v] = await tx<{ seq: string }[]>`update vault set seq = seq + ${n} where id = ${vaultId} returning seq`;
  return Number(v!.seq) - n; // first reserved = returned + 1
}

interface EntryRow {
  id: string; seq: string; hlc: string; author_id: string | null; category_id: string | null; inventory_id: string | null;
  key_id: string; format_version: number; payload: Buffer | null; deleted: boolean;
}
const toEntry = (r: EntryRow): ChangeEntryOut => ({
  id: r.id, seq: Number(r.seq), hlc: r.hlc, authorId: r.author_id, categoryId: r.category_id, inventoryId: r.inventory_id,
  keyId: r.key_id, formatVersion: r.format_version, payload: r.payload ? enc(r.payload) : null, deleted: r.deleted,
});

export function changelogRoutes(app: FastifyInstance, sql: Sql) {
  const auth = requireAuth(sql);

  // Push: idempotent by entry id, so retries after a dropped connection are safe.
  app.post<{ Params: VaultParams; Body: PushChangesRequest }>(
    '/vaults/:vaultId/changes',
    {
      preHandler: [auth, limits.write],
      bodyLimit: bigBody,
      schema: { params: vaultParams, body: obj({ entries: { type: 'array', minItems: 1, maxItems: API_LIMITS.maxBatchEntries, items: entrySchema } }) },
    },
    async (req): Promise<PushChangesResponse> => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      for (const e of req.body.entries) if (!canWrite(m, e.categoryId, e.inventoryId)) fail(403, 'write_denied');

      return sql.begin(async (tx) => {
        await tx`select 1 from vault where id = ${m.vaultId} for update`;
        const ids = req.body.entries.map((e) => e.id);
        const existing = new Set((await tx<{ id: string }[]>`
          select id from change_entry where vault_id = ${m.vaultId} and id = any(${ids}::text[])`).map((r) => r.id));
        const fresh = req.body.entries.filter((e, i) => !existing.has(e.id) && ids.indexOf(e.id) === i);
        if (!fresh.length) {
          const [v] = await tx<{ seq: string }[]>`select seq from vault where id = ${m.vaultId}`;
          return { seq: Number(v!.seq), accepted: 0, duplicates: req.body.entries.length };
        }
        const first = await reserveSeq(tx, m.vaultId, fresh.length);
        const rows = fresh.map((e, i) => ({
          vault_id: m.vaultId, id: e.id, seq: first + i + 1, hlc: e.hlc, author_id: req.accountId,
          category_id: e.categoryId, inventory_id: e.inventoryId, key_id: e.keyId, format_version: e.formatVersion, payload: unb64(e.payload),
        }));
        await tx`insert into change_entry ${tx(rows)}`;
        return { seq: first + fresh.length, accepted: fresh.length, duplicates: req.body.entries.length - fresh.length };
      });
    },
  );

  // Pull everything after a cursor, filtered to what the caller may read (§2.10).
  app.get<{ Params: VaultParams; Querystring: { after: number; limit: number } }>(
    '/vaults/:vaultId/changes',
    {
      preHandler: auth,
      schema: {
        params: vaultParams,
        querystring: {
          type: 'object',
          properties: { after: { type: 'integer', minimum: 0, default: 0 }, limit: { type: 'integer', minimum: 1, maximum: 1000, default: 500 } },
        },
      },
    },
    async (req): Promise<PullChangesResponse> => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      const { after, limit } = req.query;
      const rows = await sql<EntryRow[]>`
        select id, seq, hlc, author_id, category_id, inventory_id, key_id, format_version, payload, deleted
        from change_entry
        where vault_id = ${m.vaultId} and seq > ${after} and ${readFilter(sql, m)}
        order by seq limit ${limit + 1}`;
      const more = rows.length > limit;
      const entries = rows.slice(0, limit).map(toEntry);
      // With no more visible entries, jump the cursor to the vault head so filtered-out entries aren't rescanned.
      const [v] = await sql<{ seq: string }[]>`select seq from vault where id = ${m.vaultId}`;
      const seq = more ? entries.at(-1)!.seq : Number(v!.seq);
      return { entries, seq, more };
    },
  );

  // --- checkpoints & compaction (§2.13) ---

  app.post<{ Params: VaultParams; Body: CheckpointIn }>(
    '/vaults/:vaultId/checkpoints',
    {
      preHandler: [auth, limits.write],
      bodyLimit: bigBody,
      schema: {
        params: vaultParams,
        body: obj({
          id, hlc, formatVersion,
          parts: { type: 'array', minItems: 1, maxItems: 5000, items: obj({ partId: id, categoryId: nullableId, inventoryId: nullableId, keyId: id, payload }) },
        }),
      },
    },
    async (req, reply) => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      requireAdmin(m);
      const b = req.body;
      await sql.begin(async (tx) => {
        const [c] = await tx`
          insert into checkpoint (vault_id, id, hlc, format_version, created_by)
          values (${m.vaultId}, ${b.id}, ${b.hlc}, ${b.formatVersion}, ${req.accountId})
          on conflict do nothing returning id`;
        if (!c) fail(409, 'checkpoint_exists');
        const parts = b.parts.map((p) => ({
          vault_id: m.vaultId, checkpoint_id: b.id, part_id: p.partId, category_id: p.categoryId,
          inventory_id: p.inventoryId, key_id: p.keyId, payload: unb64(p.payload),
        }));
        await tx`insert into checkpoint_part ${tx(parts)}`;
      });
      return reply.code(201).send({ id: b.id });
    },
  );

  app.get<{ Params: VaultParams }>(
    '/vaults/:vaultId/checkpoints',
    { preHandler: auth, schema: { params: vaultParams } },
    async (req) => {
      await membership(sql, req.params.vaultId, req.accountId);
      const rows = await sql<{ id: string; hlc: string; format_version: number; created_at: Date }[]>`
        select id, hlc, format_version, created_at from checkpoint where vault_id = ${req.params.vaultId} order by hlc desc`;
      return rows.map((r) => ({ id: r.id, hlc: r.hlc, formatVersion: r.format_version, createdAt: r.created_at.toISOString() }));
    },
  );

  app.get<{ Params: VaultParams & { checkpointId: string } }>(
    '/vaults/:vaultId/checkpoints/:checkpointId',
    { preHandler: auth, schema: { params: obj({ vaultId: uuid, checkpointId: id }) } },
    async (req): Promise<CheckpointOut> => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      const [c] = await sql<{ id: string; hlc: string; format_version: number; created_at: Date }[]>`
        select id, hlc, format_version, created_at from checkpoint where vault_id = ${m.vaultId} and id = ${req.params.checkpointId}`;
      if (!c) fail(404, 'checkpoint_not_found');
      const parts = await sql<{ part_id: string; category_id: string | null; inventory_id: string | null; key_id: string; payload: Buffer }[]>`
        select part_id, category_id, inventory_id, key_id, payload from checkpoint_part
        where vault_id = ${m.vaultId} and checkpoint_id = ${c!.id} and ${readFilter(sql, m)}`;
      return {
        id: c!.id, hlc: c!.hlc, formatVersion: c!.format_version, createdAt: c!.created_at.toISOString(),
        parts: parts.map((p) => ({ partId: p.part_id, categoryId: p.category_id, inventoryId: p.inventory_id, keyId: p.key_id, payload: enc(p.payload) })),
      };
    },
  );

  // Removes entries before `beforeHlc`, which a newer checkpoint must already cover.
  app.post<{ Params: VaultParams; Body: { beforeHlc: string } }>(
    '/vaults/:vaultId/compact',
    { preHandler: auth, schema: { params: vaultParams, body: obj({ beforeHlc: hlc }) } },
    async (req) => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      requireAdmin(m);
      return sql.begin(async (tx) => {
        const [cp] = await tx`select 1 from checkpoint where vault_id = ${m.vaultId} and hlc >= ${req.body.beforeHlc} limit 1`;
        if (!cp) fail(409, 'no_covering_checkpoint');
        const removed = await tx`delete from change_entry where vault_id = ${m.vaultId} and hlc < ${req.body.beforeHlc}`;
        await tx`delete from checkpoint where vault_id = ${m.vaultId} and hlc < ${req.body.beforeHlc}`;
        return { removed: removed.count };
      });
    },
  );

  // --- admin corrections (§2.13) ---

  app.post<{ Params: VaultParams & { entryId: string }; Body: CorrectionRequest }>(
    '/vaults/:vaultId/changes/:entryId/corrections',
    {
      preHandler: [auth, limits.write],
      schema: {
        params: obj({ vaultId: uuid, entryId: id }),
        body: obj(
          { action: { type: 'string', enum: ['edit', 'delete'] }, keyId: id, payload, replacement: obj({ keyId: id, payload, formatVersion }) },
          ['action', 'keyId', 'payload'],
        ),
      },
    },
    async (req, reply) => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      requireAdmin(m);
      const b = req.body;
      if (b.action === 'edit' && !b.replacement) fail(400, 'replacement_required');
      await sql.begin(async (tx) => {
        const [e] = await tx`select 1 from change_entry where vault_id = ${m.vaultId} and id = ${req.params.entryId} for update`;
        if (!e) fail(404, 'entry_not_found');
        const seq = (await reserveSeq(tx, m.vaultId, 1)) + 1; // bumped seq makes every copy refetch and rebuild
        if (b.action === 'delete')
          await tx`update change_entry set deleted = true, payload = null, seq = ${seq}
                   where vault_id = ${m.vaultId} and id = ${req.params.entryId}`;
        else
          await tx`update change_entry set payload = ${unb64(b.replacement!.payload)}, key_id = ${b.replacement!.keyId},
                     format_version = ${b.replacement!.formatVersion}, deleted = false, seq = ${seq}
                   where vault_id = ${m.vaultId} and id = ${req.params.entryId}`;
        await tx`insert into correction (vault_id, admin_id, entry_id, action, key_id, payload)
                 values (${m.vaultId}, ${req.accountId}, ${req.params.entryId}, ${b.action}, ${b.keyId}, ${unb64(b.payload)})`;
      });
      return reply.code(204).send();
    },
  );

  app.get<{ Params: VaultParams }>(
    '/vaults/:vaultId/corrections',
    { preHandler: auth, schema: { params: vaultParams } },
    async (req): Promise<CorrectionOut[]> => {
      requireAdmin(await membership(sql, req.params.vaultId, req.accountId));
      const rows = await sql<{ id: string; admin_id: string | null; entry_id: string; action: string; key_id: string; payload: Buffer; created_at: Date }[]>`
        select id, admin_id, entry_id, action, key_id, payload, created_at from correction
        where vault_id = ${req.params.vaultId} order by created_at`;
      return rows.map((r) => ({
        id: r.id, adminId: r.admin_id, entryId: r.entry_id, action: r.action, keyId: r.key_id, payload: enc(r.payload), createdAt: r.created_at.toISOString(),
      }));
    },
  );

  // --- key rotation (§2.11): start → re-encrypt in batches → distribute keys → finish ---

  app.post<{ Params: VaultParams }>(
    '/vaults/:vaultId/rotation/start',
    { preHandler: auth, schema: { params: vaultParams } },
    async (req, reply) => {
      requireAdmin(await membership(sql, req.params.vaultId, req.accountId));
      const r = await sql`update vault set state = 'rotating', rotation_started_at = now()
                          where id = ${req.params.vaultId} and state = 'active'`;
      if (!r.count) fail(409, 'already_rotating');
      return reply.code(204).send();
    },
  );

  app.put<{ Params: VaultParams; Body: ReencryptRequest }>(
    '/vaults/:vaultId/rotation/reencrypt',
    {
      preHandler: auth,
      bodyLimit: bigBody,
      schema: {
        params: vaultParams,
        body: obj(
          {
            entries: { type: 'array', maxItems: API_LIMITS.maxBatchEntries, items: reencryptItem },
            corrections: { type: 'array', maxItems: API_LIMITS.maxBatchEntries, items: obj({ id: uuid, keyId: id, payload }) },
          },
          [],
        ),
      },
    },
    async (req) => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      requireAdmin(m);
      if (m.state !== 'rotating') fail(409, 'not_rotating');
      const entries = req.body.entries ?? [];
      const corrections = req.body.corrections ?? [];
      return sql.begin(async (tx) => {
        let seq = await reserveSeq(tx, m.vaultId, entries.length);
        let updated = 0;
        for (const e of entries) {
          const r = await tx`update change_entry set key_id = ${e.keyId}, payload = ${unb64(e.payload)}, seq = ${++seq}
                             where vault_id = ${m.vaultId} and id = ${e.id} and not deleted`;
          updated += r.count;
        }
        for (const c of corrections)
          await tx`update correction set key_id = ${c.keyId}, payload = ${unb64(c.payload)} where vault_id = ${m.vaultId} and id = ${c.id}`;
        return { updated };
      });
    },
  );

  app.post<{ Params: VaultParams; Body: FinishRotationRequest }>(
    '/vaults/:vaultId/rotation/finish',
    { preHandler: auth, schema: { params: vaultParams, body: obj({ baseKeyId: id }) } },
    async (req, reply) => {
      const m = await membership(sql, req.params.vaultId, req.accountId);
      requireAdmin(m);
      if (m.state !== 'rotating') fail(409, 'not_rotating');
      await sql.begin(async (tx) => {
        // Checkpoints from before the rotation are encrypted with retired keys.
        await tx`delete from checkpoint c using vault v
                 where v.id = ${m.vaultId} and c.vault_id = v.id and c.created_at < v.rotation_started_at`;
        await tx`update vault set state = 'active', base_key_id = ${req.body.baseKeyId}, rotation_started_at = null
                 where id = ${m.vaultId}`;
      });
      return reply.code(204).send();
    },
  );
}
