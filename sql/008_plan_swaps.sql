-- Run this in Supabase Dashboard -> SQL Editor.
-- Run it BEFORE deploying the Full Experience code (the /api/plan and /api/swap-stop routes use this table).
-- Safe to run more than once.
--
-- Full Experience plans: each generated plan gets one row here. The server counts how many
-- "replace this stop" requests that plan has used (the cap is 3 per plan, set in code).
-- Browsers cannot touch this table; the server reads and writes it with the service-role key.
-- Nothing in users, saved_plans, shared_plans or any billing table is changed.

create table if not exists public.plan_swaps (
  plan_id     text primary key,
  owner_email text not null,
  used        integer not null default 0 check (used >= 0),
  created_at  timestamptz not null default now()
);

create index if not exists plan_swaps_owner_idx on public.plan_swaps (owner_email, created_at desc);

-- RLS on with no policies = no access from browsers; the service role bypasses RLS.
alter table public.plan_swaps enable row level security;
