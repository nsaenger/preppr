-- Public barcode catalog, served on explicit lookup only.
create table catalog_item (
  barcode     text primary key,
  name        text not null,
  category_id text not null,
  unit        text not null,
  trait_data  jsonb not null default '{}',
  updated_at  timestamptz not null default now()
);

create table account (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

-- End-to-end encrypted sync records: the server only ever sees ciphertext.
create table sync_blob (
  account_id uuid not null references account(id) on delete cascade,
  record_id  text not null,
  version    bigint not null,
  ciphertext bytea not null,
  updated_at timestamptz not null default now(),
  primary key (account_id, record_id)
);
