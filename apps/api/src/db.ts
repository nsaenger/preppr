import postgres from 'postgres';

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;
/** Either the pool or an open transaction. */
export type Db = Sql | Tx;

export const createSql = (url = process.env.DATABASE_URL ?? 'postgres://preppr:preppr@localhost:5433/preppr') =>
  postgres(url, { max: Number(process.env.DB_POOL_MAX ?? 5) });
