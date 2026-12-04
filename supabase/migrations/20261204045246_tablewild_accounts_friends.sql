create table if not exists public.tablewild_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  handle text not null unique,
  created_at timestamptz not null default now(),
  constraint tablewild_profiles_handle_format check (handle ~ '^[a-z0-9_]{3,24}$')
);

create table if not exists public.tablewild_friendships (
  id uuid primary key default gen_random_uuid(),
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  requested_by uuid not null,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  constraint tablewild_friendships_canonical_pair check (user_low < user_high),
  constraint tablewild_friendships_requester_in_pair check (requested_by = user_low or requested_by = user_high),
  constraint tablewild_friendships_pair_unique unique (user_low, user_high)
);

create index if not exists tablewild_friendships_low_created_idx
  on public.tablewild_friendships (user_low, created_at desc);
create index if not exists tablewild_friendships_high_created_idx
  on public.tablewild_friendships (user_high, created_at desc);

alter table public.tablewild_profiles enable row level security;
alter table public.tablewild_friendships enable row level security;

revoke all on public.tablewild_profiles from public, anon, authenticated;
revoke all on public.tablewild_friendships from public, anon, authenticated;
grant select, insert, update on public.tablewild_profiles to service_role;
grant select, insert, update, delete on public.tablewild_friendships to service_role;
