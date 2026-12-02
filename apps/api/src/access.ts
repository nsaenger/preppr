import type { Permissions, Role } from '@preppr/core';
import type { Db, Sql } from './db.js';
import { fail } from './util.js';

export interface Membership extends Permissions {
  vaultId: string;
  accountId: string;
  ownerId: string;
  state: 'active' | 'rotating';
}

/** Loads the caller's membership; 404 (not 403) for non-members so vault ids can't be probed. */
export async function membership(sql: Db, vaultId: string, accountId: string): Promise<Membership> {
  const [m] = await sql<
    { role: Role; access: Permissions['access']; local_copy: boolean; owner_id: string; state: Membership['state']; categories: string[]; inventories: string[] }[]
  >`
    select m.role, m.access, m.local_copy, v.owner_id, v.state,
      coalesce(array_agg(g.target_id) filter (where g.kind = 'category'), '{}') as categories,
      coalesce(array_agg(g.target_id) filter (where g.kind = 'inventory'), '{}') as inventories
    from member m
    join vault v on v.id = m.vault_id
    left join member_grant g on g.vault_id = m.vault_id and g.account_id = m.account_id
    where m.vault_id = ${vaultId} and m.account_id = ${accountId}
    group by m.role, m.access, m.local_copy, v.owner_id, v.state`;
  if (!m) fail(404, 'vault_not_found');
  return {
    vaultId,
    accountId,
    ownerId: m!.owner_id,
    state: m!.state,
    role: m!.role,
    access: m!.access,
    localCopy: m!.local_copy,
    categories: m!.categories,
    inventories: m!.inventories,
  };
}

export const isAdmin = (m: Membership) => m.role === 'admin';
export const isOwner = (m: Membership) => m.ownerId === m.accountId;

export function requireAdmin(m: Membership) {
  if (!isAdmin(m)) fail(403, 'admin_only');
}

/** Read rule (§2.10): categories and storages must both be granted; null means "not scoped". */
export function canRead(m: Membership, categoryId: string | null, inventoryId: string | null) {
  if (isAdmin(m)) return true;
  if (categoryId === null && inventoryId === null) return true; // shared vault structure
  return (categoryId === null || m.categories.includes(categoryId)) && (inventoryId === null || m.inventories.includes(inventoryId));
}

/** Write rule: read/write access, a granted category, and the vault not mid-rotation (§2.11). */
export function canWrite(m: Membership, categoryId: string | null, inventoryId: string | null) {
  if (isAdmin(m)) return true;
  if (m.access !== 'readwrite' || m.state !== 'active' || categoryId === null) return false;
  return canRead(m, categoryId, inventoryId);
}

/** SQL filter equivalent of canRead, for paging through entries and checkpoint parts. */
export function readFilter(sql: Sql, m: Membership) {
  if (isAdmin(m)) return sql`true`;
  return sql`(
    (category_id is null and inventory_id is null) or (
      (category_id is null or category_id = any(${m.categories}::text[])) and
      (inventory_id is null or inventory_id = any(${m.inventories}::text[]))))`;
}
