import { readdir, readFile } from 'node:fs/promises';
import postgres from 'postgres';

const dir = new URL('../migrations/', import.meta.url);
const sql = postgres(process.env.DATABASE_URL ?? 'postgres://preppr:preppr@localhost:5433/preppr');

await sql`create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())`;
const applied = new Set((await sql<{ name: string }[]>`select name from _migrations`).map((r) => r.name));

for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
  if (applied.has(file)) continue;
  const body = await readFile(new URL(file, dir), 'utf8');
  await sql.begin(async (tx) => {
    await tx.unsafe(body);
    await tx`insert into _migrations (name) values (${file})`;
  });
  console.log(`applied ${file}`);
}
await sql.end();
