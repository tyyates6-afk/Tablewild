create table public.tablewild_rooms (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 80),
  owner_hash text not null check (char_length(owner_hash) = 64),
  invite_hash text not null check (char_length(invite_hash) = 64),
  revision integer not null default 1 check (revision > 0),
  state jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.tablewild_rooms enable row level security;
revoke all on public.tablewild_rooms from public, anon, authenticated;
grant select, insert, update, delete on public.tablewild_rooms to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tablewild-maps', 'tablewild-maps', false, 33554432, array['image/png','image/jpeg','image/webp','image/gif','image/avif']);
