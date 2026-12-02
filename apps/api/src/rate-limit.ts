import type { FastifyRequest } from 'fastify';
import { fail } from './util.js';

/** Fixed-window, in-memory limiter. Enough for a single API instance; keys never contain payloads. */
export function rateLimiter(limit: number, windowMs: number, keyOf: (req: FastifyRequest) => string) {
  const hits = new Map<string, { count: number; reset: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();

  return async (req: FastifyRequest) => {
    const key = keyOf(req);
    const now = Date.now();
    const hit = hits.get(key);
    if (!hit || hit.reset <= now) hits.set(key, { count: 1, reset: now + windowMs });
    else if (++hit.count > limit) fail(429, 'rate_limited');
  };
}

const byIp = (req: FastifyRequest) => req.ip;
const byAccount = (req: FastifyRequest) => req.accountId ?? req.ip;

export const limits = {
  auth: rateLimiter(20, 60_000, byIp),
  redeem: rateLimiter(10, 60_000, byIp),
  catalog: rateLimiter(60, 60_000, byIp),
  submit: rateLimiter(10, 3_600_000, byIp),
  write: rateLimiter(300, 60_000, byAccount),
};
