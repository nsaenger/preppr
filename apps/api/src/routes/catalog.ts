import { NUTRIENTS, type CatalogItem, type CatalogSubmission } from '@preppr/core';
import type { FastifyInstance } from 'fastify';
import type { Sql } from '../db.js';
import { limits } from '../rate-limit.js';
import { id, obj } from '../schemas.js';

const barcode = { type: 'string', pattern: '^[0-9A-Za-z-]{1,64}$' };
const nonNeg = { type: 'number', minimum: 0, maximum: 100000 };
const content = obj({ amount: { type: 'number', exclusiveMinimum: 0, maximum: 1000000 }, unit: { type: 'string', enum: ['g', 'ml', 'round'] } });
// Only the item template is accepted; anything else a client might attach is rejected (§2.6).
const traitData = obj({ nutrition: obj(Object.fromEntries(NUTRIENTS.map((k) => [k, nonNeg]))) }, []);

// Catalog endpoints need no account: lookups and submissions are not linked to a user (§2.6).
export function catalogRoutes(app: FastifyInstance, sql: Sql) {
  // Barcode in the body, not the URL, so it never lands in proxy access logs.
  app.post<{ Body: { barcode: string } }>(
    '/catalog/lookup',
    { preHandler: limits.catalog, schema: { body: obj({ barcode }) } },
    async (req, reply) => {
      const [row] = await sql<(Omit<CatalogItem, 'source' | 'content'> & { content: CatalogItem['content'] | null })[]>`
        select barcode, name, category_id as "categoryId", unit, content, trait_data as "traitData"
        from catalog_item where barcode = ${req.body.barcode}`;
      if (!row) return reply.code(404).send({ found: false });
      const { content: c, ...rest } = row;
      return { ...rest, ...(c ? { content: c } : {}), source: 'server' } satisfies CatalogItem;
    },
  );

  // Name search for the item field's suggestions. Query in the body, never logged.
  app.post<{ Body: { query: string } }>(
    '/catalog/search',
    { preHandler: limits.catalog, schema: { body: obj({ query: { type: 'string', minLength: 2, maxLength: 80 } }) } },
    async (req) => {
      const pattern = '%' + req.body.query.trim().replace(/[\\%_]/g, (c) => '\\' + c) + '%';
      const rows = await sql<(Omit<CatalogItem, 'source' | 'content'> & { content: CatalogItem['content'] | null })[]>`
        select barcode, name, category_id as "categoryId", unit, content, trait_data as "traitData"
        from catalog_item where name ilike ${pattern} order by length(name), name limit 10`;
      return rows.map(({ content: c, ...rest }) => ({ ...rest, ...(c ? { content: c } : {}), source: 'server' }) satisfies CatalogItem);
    },
  );

  app.post<{ Body: CatalogSubmission }>(
    '/catalog/submissions',
    {
      preHandler: limits.submit,
      bodyLimit: 16 * 1024,
      schema: {
        body: obj(
          {
            barcode,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            categoryId: id,
            unit: { type: 'string', minLength: 1, maxLength: 32 },
            content,
            traitData,
          },
          ['barcode', 'name', 'categoryId', 'unit', 'traitData'],
        ),
      },
    },
    async (req, reply) => {
      const b = req.body;
      await sql`insert into catalog_submission (barcode, name, category_id, unit, content, trait_data)
                values (${b.barcode}, ${b.name}, ${b.categoryId}, ${b.unit},
                        ${b.content ? sql.json(b.content as never) : null}, ${sql.json(b.traitData as never)})`;
      return reply.code(202).send({ status: 'pending_review' });
    },
  );
}
