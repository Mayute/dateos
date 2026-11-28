-- Run this in Supabase Dashboard -> SQL Editor.
-- Run it BEFORE deploying the share-link code (the /api/share route reads this table).
-- Safe to run more than once, including if an earlier draft of this table was already created.
--
-- Share links: a signed-in user can publish a read-only copy of a plan at dateos.io/s/<id>.
-- Only the plan itself is stored. The user's form answers (dietary needs, things to avoid) are NOT.
-- Browsers cannot touch this table; the server reads and writes it with the service-role key.

create table if not exists public.shared_plans (
  id          text primary key,
  owner_email text not null,
  mode        text not null default 'date_night',
  title       text,
  plan        jsonb not null,
  city        text,
  occasion    text,
  revoked     boolean not null default false,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default (now() + interval '90 days'),
  constraint shared_plans_plan_size check (octet_length(plan::text) < 100000)
);

-- If an earlier draft of the table exists, add what it is missing.
alter table public.shared_plans add column if not exists title text;
alter table public.shared_plans add column if not exists expires_at timestamptz not null default (now() + interval '90 days');

create index if not exists shared_plans_owner_idx on public.shared_plans (owner_email, created_at desc);

-- RLS on with no policies = no access from browsers; the service role bypasses RLS.
alter table public.shared_plans enable row level security;

-- Manual controls:
--   Switch one link off:     update public.shared_plans set revoked = true where id = '<id from the link>';
--   Switch off all of a user's links (for example when deleting their account):
--                            update public.shared_plans set revoked = true where owner_email = '<email>';
--   Remove them entirely:    delete from public.shared_plans where owner_email = '<email>';
