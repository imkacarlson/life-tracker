-- Run with psql against an EMPTY disposable PostgreSQL 15+ database only.
-- Abort on existing roles/schema. All fixtures and DDL roll back.
\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema extensions;
create extension pgcrypto schema extensions;
grant usage on schema public to service_role;
create schema auth;
create table auth.users (id uuid primary key);
create table public.pages (
  id uuid primary key, user_id uuid, section_id uuid, title text,
  is_tracker_page boolean, content jsonb, updated_at timestamptz default now()
);
grant select on public.pages to service_role;
\ir ../supabase/migrations/20261219212905_agent_reader.sql

do $$
declare
  owner_a uuid := gen_random_uuid();
  owner_b uuid := gen_random_uuid();
  section uuid := gen_random_uuid();
  t uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  mon text := to_char(now() at time zone 'America/New_York', 'FMMonth YYYY');
  key text;
  h text;
  result jsonb;
begin
  insert into auth.users values (owner_a), (owner_b);
  insert into public.pages(id,user_id,section_id,title,is_tracker_page,content) values
    (t, owner_a, section, mon || ' Tracker', true, '{"type":"doc"}'),
    (s, owner_a, section, mon || ' Scratchpad', false, '{"type":"doc"}'),
    (other, owner_b, section, mon || ' Scratchpad', false, '{"other":true}');
  assert not has_function_privilege('anon','public.agent_reader_fetch(text,text,uuid)','execute');
  assert not has_function_privilege('authenticated','public.agent_reader_fetch(text,text,uuid)','execute');
  assert not has_function_privilege('service_role','agent_private.issue_reader(text,uuid,uuid)','execute');
  assert not has_schema_privilege('authenticated','agent_private','usage');

  begin
    perform agent_private.issue_reader('test',t,other);
    raise exception 'cross-owner grant succeeded';
  exception when no_data_found then null;
  end;

  key := agent_private.issue_reader('test',t,s);
  h := encode(sha256(convert_to(key,'UTF8')),'hex');
  set local role service_role;
  assert public.agent_reader_fetch('wrong','me',null)->>'status' = '401';
  assert public.agent_reader_fetch(h,'read',other)->>'status' = '404';
  assert public.agent_reader_fetch(h,'read',null)->>'status' = '400';
  assert public.agent_reader_fetch(h,'write',s)->>'status' = '400';
  result := public.agent_reader_fetch(h,'list',null);
  assert jsonb_array_length(result->'pages') = 2;
  assert result#>>'{pages,0,content}' is null;
  result := public.agent_reader_fetch(h,'read',s);
  assert jsonb_array_length(result->'pages') = 1 and result#>>'{pages,0,id}' = s::text;
  result := public.agent_reader_fetch(h,'search',null);
  assert jsonb_array_length(result->'pages') = 2 and result::text not like '%other%';
  reset role;

  update public.pages set title = 'Archive' where id = t;
  assert public.agent_reader_fetch(h,'list',null)->>'status' = '404';
  update public.pages set title = mon || ' Tracker' where id = t;
  update public.pages set user_id = owner_b where id = s;
  assert public.agent_reader_fetch(h,'read',t)->>'status' = '404';
  update public.pages set user_id = owner_a where id = s;
  for i in 1..24 loop
    assert public.agent_reader_fetch(h,'me',null)->>'status' = '200';
  end loop;
  assert public.agent_reader_fetch(h,'me',null)->>'status' = '429';
  assert (select count(*) from agent_private.read_log) = 31;
  update agent_private.readers set expires_at = now() - interval '1 minute';
  assert public.agent_reader_fetch(h,'me',null)->>'status' = '401';
  update agent_private.readers set expires_at = now() + interval '1 day', revoked_at = now();
  assert public.agent_reader_fetch(h,'me',null)->>'status' = '401';
end;
$$;
rollback;
