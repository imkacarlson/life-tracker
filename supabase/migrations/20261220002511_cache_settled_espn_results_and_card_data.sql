-- One replaceable slot per league or team and endpoint. Never queried by the browser.
create table public.sports_espn_cache (
  key text primary key,
  url text not null,
  payload jsonb not null,
  expires_at timestamptz not null
);

alter table public.sports_espn_cache enable row level security;
revoke all on public.sports_espn_cache from public, anon, authenticated;
grant select, insert, update on public.sports_espn_cache to service_role;
