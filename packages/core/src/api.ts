// Wire contract between clients and the Preppr server. Binary values travel as base64url strings.

export type B64 = string;
export type Role = 'admin' | 'member';
export type Access = 'read' | 'readwrite';
export type WipeReason = 'vault_deleted' | 'removed' | 'local_copy_disabled';

export const API_LIMITS = {
  shareTtlSeconds: 600,
  sessionTtlSeconds: 3600,
  challengeTtlSeconds: 300,
  wipeRetentionDays: 90,
  maxEntryBytes: 1024 * 1024,
  maxBatchEntries: 500,
  maxBatchBytes: 16 * 1024 * 1024,
  maxKeyBackupBytes: 64 * 1024,
} as const;

/** Messages signed with the account's Ed25519 key. Both sides must build them identically. */
export const signedMessage = {
  register: (signPublicKey: B64, boxPublicKey: B64) => `preppr-register:v1:${signPublicKey}:${boxPublicKey}`,
  login: (accountId: string, nonce: B64) => `preppr-login:v1:${accountId}:${nonce}`,
  transfer: (vaultId: string, fromId: string, toId: string) => `preppr-transfer:v1:${vaultId}:${fromId}:${toId}`,
};

// --- accounts & auth ---
export interface RegisterRequest { signPublicKey: B64; boxPublicKey: B64; signature: B64 }
export interface RegisterResponse { accountId: string }
export interface ChallengeRequest { accountId: string }
export interface ChallengeResponse { nonce: B64; expiresAt: string }
export interface LoginRequest { accountId: string; nonce: B64; signature: B64 }
export interface LoginResponse { token: string; expiresAt: string }
export interface AccountResponse { accountId: string; boxPublicKey: B64; hasKeyBackup: boolean; createdAt: string }
export interface KeyBackup { ciphertext: B64 }

// --- vaults & members ---
export interface CreateVaultRequest { baseKeyId: string }
export interface Permissions {
  role: Role;
  access: Access;
  localCopy: boolean;
  categories: string[];
  inventories: string[];
}
export interface VaultSummary extends Permissions {
  vaultId: string;
  ownerId: string;
  state: 'active' | 'rotating';
  baseKeyId: string;
  seq: number;
}
export interface MemberInfo extends Permissions {
  accountId: string;
  boxPublicKey: B64;
  keyProof: B64 | null;
  joinedAt: string;
}
export type UpdateMemberRequest = Partial<Permissions>;
export interface TransferRequest { newOwnerId: string; signature: B64 }

// --- in-person sharing (§2.9) ---
export interface CreateShareRequest extends Permissions {
  redeemVerifier: B64; // sha256(redeemToken); the token itself only travels in the QR code
  ttlSeconds?: number;
}
export interface ShareInfo extends Permissions { shareId: string; expiresAt: string; status: string }
export interface RedeemShareRequest { redeemToken: B64; keyProof: B64 }

// --- keys ---
export interface WrappedKey { keyId: string; ciphertext: B64 }

// --- changelog (§2.13) ---
export interface ChangeEntryIn {
  id: string;
  hlc: string;
  categoryId: string | null;
  inventoryId: string | null;
  keyId: string;
  formatVersion: number;
  payload: B64;
}
export interface ChangeEntryOut extends Omit<ChangeEntryIn, 'payload'> {
  seq: number;
  authorId: string | null;
  payload: B64 | null;
  deleted: boolean;
}
export interface PushChangesRequest { entries: ChangeEntryIn[] }
export interface PushChangesResponse { seq: number; accepted: number; duplicates: number }
export interface PullChangesResponse { entries: ChangeEntryOut[]; seq: number; more: boolean }

export interface CheckpointPart {
  partId: string;
  categoryId: string | null;
  inventoryId: string | null;
  keyId: string;
  payload: B64;
}
export interface CheckpointIn { id: string; hlc: string; formatVersion: number; parts: CheckpointPart[] }
export interface CheckpointOut extends CheckpointIn { createdAt: string }

export interface CorrectionRequest {
  action: 'edit' | 'delete';
  keyId: string;
  payload: B64; // encrypted record of before/after
  replacement?: { keyId: string; payload: B64; formatVersion: number }; // for edits
}
export interface CorrectionOut { id: string; adminId: string | null; entryId: string; action: string; keyId: string; payload: B64; createdAt: string }

export interface ReencryptRequest {
  entries?: { id: string; keyId: string; payload: B64 }[];
  corrections?: { id: string; keyId: string; payload: B64 }[];
}
export interface FinishRotationRequest { baseKeyId: string }

// --- wipe & catalog ---
export interface WipeRequestOut { vaultId: string; reason: WipeReason; createdAt: string }
export interface CatalogSubmission {
  barcode: string;
  name: string;
  categoryId: string;
  unit: string;
  content?: { amount: number; unit: 'g' | 'ml' | 'round' };
  traitData: { nutrition?: Record<string, number> };
}
