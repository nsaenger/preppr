import Fastify, { type FastifyError } from 'fastify';
import type { Sql } from './db.js';
import { accountRoutes } from './routes/accounts.js';
import { catalogRoutes } from './routes/catalog.js';
import { changelogRoutes } from './routes/changelog.js';
import { vaultRoutes } from './routes/vaults.js';
import { HttpError } from './util.js';

export function buildApp(sql: Sql) {
  // Fixed at 'warn': request logs are 'info', and URLs may carry ids (README §3).
  const app = Fastify({
    logger: { level: 'warn' },
    trustProxy: true, // only reachable through the web container's nginx
    ajv: { customOptions: { removeAdditional: false, coerceTypes: 'array', useDefaults: true } },
  });

  app.setErrorHandler((err: FastifyError | HttpError, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code });
    if (err.validation) return reply.code(400).send({ error: 'invalid_request', detail: err.message });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.code ?? 'bad_request' });
    app.log.error({ code: err.code, name: err.name }, 'unhandled error'); // never the payload
    return reply.code(500).send({ error: 'internal' });
  });

  // CORS: any web client may call a (self-hosted) server. Safe because auth is a bearer token, never cookies.
  app.addHook('onRequest', async (_req, reply) => {
    reply.header('Access-Control-Allow-Origin', '*');
  });
  app.options('*', async (_req, reply) =>
    reply
      .header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE')
      .header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      .header('Access-Control-Max-Age', '600')
      .code(204)
      .send(),
  );

  app.get('/health', async () => ({ ok: true }));
  accountRoutes(app, sql);
  vaultRoutes(app, sql);
  changelogRoutes(app, sql);
  catalogRoutes(app, sql);
  return app;
}

/** Drops expired auth state and wipe requests; shares are kept as an audit trail for a day. */
export async function cleanup(sql: Sql) {
  await sql`delete from auth_challenge where expires_at < now()`;
  await sql`delete from session where expires_at < now()`;
  await sql`delete from wipe_request where expires_at < now()`;
  await sql`delete from share where status <> 'redeemed' and expires_at < now() - interval '1 day'`;
}
