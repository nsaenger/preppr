// JSON-schema fragments for request validation (Fastify/ajv).
import { API_LIMITS } from '@preppr/core';

export const b64 = (maxBytes: number) => ({
  type: 'string',
  pattern: '^[A-Za-z0-9_-]*$',
  maxLength: Math.ceil((maxBytes * 4) / 3),
});
export const key32 = { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' };
export const sig64 = { type: 'string', pattern: '^[A-Za-z0-9_-]{86}$' };
export const uuid = { type: 'string', format: 'uuid' };
export const id = { type: 'string', minLength: 1, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' };
export const nullableId = { anyOf: [id, { type: 'null' }] };
export const hlc = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[0-9A-Za-z:._-]+$' };
export const role = { type: 'string', enum: ['admin', 'member'] };
export const access = { type: 'string', enum: ['read', 'readwrite'] };
export const idList = { type: 'array', items: id, maxItems: 1000, uniqueItems: true };

export const permissionProps = {
  role,
  access,
  localCopy: { type: 'boolean' },
  categories: idList,
  inventories: idList,
};
export const permissionsRequired = ['role', 'access', 'localCopy', 'categories', 'inventories'];

export const obj = (properties: Record<string, unknown>, required: string[] = Object.keys(properties)) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required,
});

export const vaultParams = obj({ vaultId: uuid });
export const payload = b64(API_LIMITS.maxEntryBytes);
