-- Accounts, auth, vaults, sharing, changelog (README §2.7–2.13).
-- The server only ever stores public keys, hashes and ciphertext.

alter table account
  add column sign_public_key bytea not null unique, -- Ed25519, for login challenges
  add column box_public_key  bytea not null,        -- X25519, for wrapped vault keys
  add column key_backup      bytea,                 -- optional, encrypted under the passphrase on device
  add column last_seen_at    timestamptz;

create table auth_challenge (
  nonce      bytea primary key,
  account_id uuid not null references account(id) on delete cascade,
  expires_at timestamptz not null
);

create table session (
  token_hash bytea primary key, -- sha256 of the bearer token
  account_id uuid not null references account(id) on delete cascade,
  expires_at timestamptz not null
);
create index session_account_idx on session (account_id);

create table vault (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null references account(id),
  state               text not null default 'active' check (state in ('active', 'rotating')),
  base_key_id         text not null,
  seq                 bigint not null default 0, -- last change sequence handed out
  rotation_started_at timestamptz,
  created_at          timestamptz not null default now()
);

create table member (
  vault_id   uuid not null references vault(id) on delete cascade,
  account_id uuid not null references account(id) on delete cascade,
  role       text not null check (role in ('admin', 'member')),
  access     text not null check (access in ('read', 'readwrite')),
  local_copy boolean not null,
  key_proof  bytea, -- MAC over the member's box key with the share secret; verified by admins
  joined_at  timestamptz not null default now(),
  primary key (vault_id, account_id)
);
create index member_account_idx on member (account_id);

create table member_grant (
  vault_id   uuid not null,
  account_id uuid not null,
  kind       text not null check (kind in ('category', 'inventory')),
  target_id  text not null,
  primary key (vault_id, account_id, kind, target_id),
  foreign key (vault_id, account_id) references member (vault_id, account_id) on delete cascade
);

create table share (
  id              uuid primary key default gen_random_uuid(),
  vault_id        uuid not null references vault(id) on delete cascade,
  created_by      uuid not null references account(id) on delete cascade,
  role            text not null check (role in ('admin', 'member')),
  access          text not null check (access in ('read', 'readwrite')),
  local_copy      boolean not null,
  categories      text[] not null default '{}',
  inventories     text[] not null default '{}',
  redeem_verifier bytea not null, -- sha256 of the redeem token derived from the QR secret
  status          text not null default 'pending' check (status in ('pending', 'redeemed', 'cancelled')),
  redeemed_by     uuid references account(id) on delete set null,
  expires_at      timestamptz not null,
  created_at      timestamptz not null default now()
);
create index share_vault_idx on share (vault_id);

create table wrapped_key (
  vault_id   uuid not null,
  account_id uuid not null,
  key_id     text not null,
  ciphertext bytea not null, -- vault/category key sealed to the member's box key
  created_at timestamptz not null default now(),
  primary key (vault_id, account_id, key_id),
  foreign key (vault_id, account_id) references member (vault_id, account_id) on delete cascade
);

-- Changelog. Only metadata needed for ordering and access control is in the clear.
create table change_entry (
  vault_id       uuid not null references vault(id) on delete cascade,
  id             text not null,            -- client-generated
  seq            bigint not null,          -- server order of arrival; bumped on edit/delete/re-encrypt
  hlc            text not null,            -- hybrid logical clock, lexicographically sortable
  author_id      uuid references account(id) on delete set null,
  category_id    text,                     -- null = vault structure (base key)
  inventory_id   text,
  key_id         text not null,
  format_version integer not null,
  payload        bytea,                    -- null once deleted by an admin
  deleted        boolean not null default false,
  received_at    timestamptz not null default now(),
  primary key (vault_id, id)
);
create index change_entry_seq_idx on change_entry (vault_id, seq);
create index change_entry_hlc_idx on change_entry (vault_id, hlc);

create table checkpoint (
  vault_id       uuid not null references vault(id) on delete cascade,
  id             text not null,
  hlc            text not null,
  format_version integer not null,
  created_by     uuid references account(id) on delete set null,
  created_at     timestamptz not null default now(),
  primary key (vault_id, id)
);

-- A checkpoint is split per category/inventory so members only get the parts they may read.
create table checkpoint_part (
  vault_id      uuid not null,
  checkpoint_id text not null,
  part_id       text not null,
  category_id   text,
  inventory_id  text,
  key_id        text not null,
  payload       bytea not null,
  primary key (vault_id, checkpoint_id, part_id),
  foreign key (vault_id, checkpoint_id) references checkpoint (vault_id, id) on delete cascade
);

create table correction (
  vault_id   uuid not null references vault(id) on delete cascade,
  id         uuid not null default gen_random_uuid(),
  admin_id   uuid references account(id) on delete set null,
  entry_id   text not null,
  action     text not null check (action in ('edit', 'delete')),
  key_id     text not null,
  payload    bytea not null, -- encrypted before/after
  created_at timestamptz not null default now(),
  primary key (vault_id, id)
);

-- Best-effort remote wipe requests (§2.8, §2.12). No FK to vault: the vault may already be gone.
create table wipe_request (
  vault_id   uuid not null,
  account_id uuid not null references account(id) on delete cascade,
  reason     text not null check (reason in ('vault_deleted', 'removed', 'local_copy_disabled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (vault_id, account_id)
);

-- Opt-in catalog contributions (§2.6). Deliberately not linked to an account.
create table catalog_submission (
  id           uuid primary key default gen_random_uuid(),
  barcode      text not null,
  name         text not null,
  category_id  text not null,
  unit         text not null,
  trait_data   jsonb not null default '{}',
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  submitted_at timestamptz not null default now()
);
