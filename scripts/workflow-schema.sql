-- Existing templates remain immutable published snapshots and keep their ticket foreign keys.
create table if not exists workflow_settings (
  key text primary key,
  active boolean not null default true
);
create table if not exists workflow_import_sessions (
  id uuid primary key,
  file_key uuid not null unique,
  file_name text not null,
  sha256 text not null,
  uploaded_by uuid not null references users,
  status text not null check (status in ('PARSED', 'COMMITTED', 'DISCARDED')),
  parsed jsonb,
  mapping jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index if not exists workflow_import_expiry on workflow_import_sessions(expires_at);
create table if not exists workflow_drafts (
  key text primary key,
  definition jsonb not null,
  source_import_id uuid references workflow_import_sessions on delete set null,
  revision integer not null default 1,
  updated_by uuid not null references users,
  updated_at timestamptz not null default now()
);
create table if not exists workflow_publications (
  key text not null,
  version int not null,
  published_at timestamptz not null default now(),
  published_by uuid not null references users,
  source_import_id uuid,
  primary key(key,version),
  foreign key(key,version) references templates(key,version)
);

