import type { FastifyRequest } from 'fastify';
import type { Sql } from './db.js';
import { fail, sha256 } from './util.js';

declare module 'fastify' {
  interface FastifyRequest {
    accountId: string;
  }
}

/** preHandler: resolves the bearer session token to an account. */
export const requireAuth = (sql: Sql) => async (req: FastifyRequest) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) fail(401, 'unauthenticated');
  const [row] = await sql<{ account_id: string }[]>`
    select account_id from session
    where token_hash = ${sha256(header!.slice(7))} and expires_at > now()`;
  if (!row) fail(401, 'unauthenticated');
  req.accountId = row!.account_id;
};
