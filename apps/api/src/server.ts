import { buildApp, cleanup } from './app.js';
import { createSql } from './db.js';

const sql = createSql();
const app = buildApp(sql);

const timer = setInterval(() => cleanup(sql).catch((err) => app.log.error({ code: err.code }, 'cleanup failed')), 10 * 60_000);

for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, async () => {
    clearInterval(timer);
    await app.close();
    await sql.end();
    process.exit(0);
  });

await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 3000) });
