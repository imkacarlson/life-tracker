-- No change to existing user policies. Only the edge function's server role
-- can call the RPC. No agent credential is a Supabase login or project key.
create schema agent_private;
revoke all on schema agent_private from public, anon, authenticated;
grant usage on schema agent_private to service_role;

create table agent_private.readers (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(trim(label)) between 1 and 64),
  key_hash text unique not null check (key_hash ~ '^[a-f0-9]{64}$'),
  owner_id uuid not null references auth.users on delete cascade,
  tracker_id uuid not null references public.pages on delete cascade,
  scratchpad_id uuid not null references public.pages on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days',
  revoked_at timestamptz,
  check (tracker_id <> scratchpad_id)
);

-- Intentionally omit keys, request URLs, search terms, and document data.
create table agent_private.read_log (
  reader_id uuid not null,
  requested_at timestamptz not null default clock_timestamp(),
  operation text not null,
  status integer not null
);
create index read_log_reader_time on agent_private.read_log(reader_id, requested_at);
alter table agent_private.readers enable row level security;
alter table agent_private.read_log enable row level security;
revoke all on agent_private.readers, agent_private.read_log from public, anon, authenticated;
grant select on agent_private.readers, agent_private.read_log to service_role;
grant insert on agent_private.read_log to service_role;

-- Run manually as the project admin. The plaintext is returned once.
create function agent_private.issue_reader(label text, tracker uuid, scratchpad uuid)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  secret text := 'ltr_' || encode(extensions.gen_random_bytes(32), 'hex');
  month_name text := to_char(now() at time zone 'America/New_York', 'FMMonth YYYY');
  owner_id uuid;
begin
  select t.user_id into strict owner_id
  from public.pages t join public.pages s on s.section_id = t.section_id and s.user_id = t.user_id
  where t.id = tracker and s.id = scratchpad
    and t.is_tracker_page is true and s.is_tracker_page is false
    and t.title = month_name || ' Tracker' and s.title = month_name || ' Scratchpad';

  insert into agent_private.readers(label, key_hash, owner_id, tracker_id, scratchpad_id)
    values ($1, encode(sha256(convert_to(secret, 'UTF8')), 'hex'), owner_id, tracker, scratchpad);
  return secret;
end;
$$;
revoke all on function agent_private.issue_reader(text, uuid, uuid) from public, anon, authenticated, service_role;

create function public.agent_reader_fetch(p_hash text, p_operation text, p_page uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  reader agent_private.readers%rowtype;
  month_name text := to_char(now() at time zone 'America/New_York', 'FMMonth YYYY');
  result jsonb := '[]';
  code int := 200;
begin
  select * into reader from agent_private.readers
    where key_hash = p_hash and revoked_at is null and expires_at > now();
  if not found then return jsonb_build_object('status', 401); end if;

  -- Serialize admission per key so concurrent requests cannot bypass the limit.
  perform pg_advisory_xact_lock(hashtextextended(reader.id::text, 0));
  if (select count(*) from agent_private.read_log
      where reader_id = reader.id and requested_at > clock_timestamp() - interval '60 seconds'
        and status <> 429) >= 30 then
    code := 429;
  elsif p_operation is null or p_operation not in ('me','list','read','search')
      or (p_operation = 'read') <> (p_page is not null) then
    return jsonb_build_object('status', 400);
  elsif p_operation <> 'me' then
    -- Pin both IDs and recheck their current roles. Never fall back to an
    -- archive or to an identically named page in a different section.
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'updated_at', p.updated_at,
      'content', case when p_operation <> 'list' then p.content end
    ) order by p.is_tracker_page desc) into result
    from public.pages t
    join public.pages s on s.user_id = t.user_id and s.section_id = t.section_id
    join public.pages p on p.id in (t.id, s.id)
    where t.id = reader.tracker_id and s.id = reader.scratchpad_id
      and t.user_id = reader.owner_id and p.user_id = reader.owner_id
      and t.is_tracker_page is true and s.is_tracker_page is false
      and t.title = month_name || ' Tracker' and s.title = month_name || ' Scratchpad'
      and (p_page is null or p.id = p_page);
    if result is null then code := 404; end if;
  end if;

  insert into agent_private.read_log(reader_id, operation, status)
    values (reader.id, p_operation, code);
  return jsonb_build_object('status', code, 'pages', result);
end;
$$;
revoke all on function public.agent_reader_fetch(text, text, uuid) from public, anon, authenticated;
grant execute on function public.agent_reader_fetch(text, text, uuid) to service_role;
