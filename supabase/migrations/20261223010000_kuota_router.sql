-- Admin's view of the remaining 9Router provider quota. One row: the worker reads 9Router's dashboard every
-- few minutes and stores the snapshot, with what each account learned about the cost of one image.
create table public.router_quota (
  id         smallint primary key default 1 check (id = 1),
  snapshot   jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.router_quota enable row level security;
revoke all on public.router_quota from anon, authenticated;
grant all on public.router_quota to service_role;
