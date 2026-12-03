alter table public.tablewild_rooms
  add column player_invites jsonb not null default '[]'::jsonb
  check (jsonb_typeof(player_invites) = 'array');
