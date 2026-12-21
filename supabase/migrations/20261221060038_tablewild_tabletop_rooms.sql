create table public.tablewild_tabletop_rooms (
  code text primary key check (code ~ '^[A-Z2-9]{10}$'),
  revision integer not null default 1 check (revision > 0),
  state jsonb not null,
  expires_at timestamptz not null default (now() + interval '24 hours')
);
create index tablewild_tabletop_expiry on public.tablewild_tabletop_rooms (expires_at);
alter table public.tablewild_tabletop_rooms enable row level security;
revoke all on public.tablewild_tabletop_rooms from public, anon, authenticated;
grant select, insert, update, delete on public.tablewild_tabletop_rooms to service_role;
