-- Existing credentials stay read-only until explicitly enabled by an admin.
alter table agent_private.readers add column tracker_write_enabled boolean not null default false;

-- PostgreSQL requires UPDATE on at least one column for FOR SHARE.
-- Grant only the display label, never the permission or credential columns.
grant update(label) on agent_private.readers to service_role;

-- Only remember which signed proposals have been rendered. No tracker text.
create table agent_private.rendered (
  reader_id uuid not null references agent_private.readers on delete cascade,
  receipt text not null check (receipt ~ '^[0-9a-f]{64}$'),
  expires_ms bigint not null,
  primary key (reader_id, receipt)
);
alter table agent_private.rendered enable row level security;
revoke all on agent_private.rendered from public, anon, authenticated;
grant select, insert, delete on agent_private.rendered to service_role;

-- Called only by the trusted edge handler. Null content records successful
-- rendering. A save supplies both the original and recomputed documents.
create function public.agent_tracker_preview(
  p_hash text, p_page uuid, p_receipt text, p_expires bigint,
  p_version timestamptz, p_original jsonb, p_proposed jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  r agent_private.readers%rowtype;
  mon text := to_char(clock_timestamp() at time zone 'America/New_York', 'FMMonth YYYY');
  stamp timestamptz;
  ms bigint;
begin
  select * into r from agent_private.readers where key_hash=p_hash for share;
  if not found or r.revoked_at is not null or r.expires_at <= clock_timestamp() then
    return jsonb_build_object('status',401);
  end if;
  ms := floor(extract(epoch from clock_timestamp())*1000);
  if p_expires is null or p_expires <= ms or p_expires > ms+900000 then
    return jsonb_build_object('status',410);
  end if;

  if p_proposed is null and p_original is null then
    delete from agent_private.rendered where reader_id=r.id and expires_ms <= ms;
    if r.tracker_write_enabled and r.tracker_id=p_page then
      insert into agent_private.rendered values (r.id,p_receipt,p_expires) on conflict do nothing;
    end if;
    return jsonb_build_object('status',200);
  end if;
  if not r.tracker_write_enabled or r.tracker_id is distinct from p_page then
    return jsonb_build_object('status',403);
  end if;
  if p_proposed->>'type' is distinct from 'doc' or p_original is null or p_proposed=p_original then
    return jsonb_build_object('status',422);
  end if;
  -- Serialize against the editor and concurrent commits, then recheck scope.
  perform 1 from public.pages t join public.pages s on s.section_id=t.section_id
    where t.id=r.tracker_id and s.id=r.scratchpad_id
      and t.user_id=r.owner_id and s.user_id=r.owner_id
      and t.title=mon || ' Tracker' and s.title=mon || ' Scratchpad'
      and t.is_tracker_page is true and s.is_tracker_page is false
      and t.updated_at=p_version and t.content=p_original
    for update of t for share of s;
  if not found then return jsonb_build_object('status',409); end if;
  stamp := clock_timestamp();
  if stamp >= r.expires_at or extract(epoch from stamp)*1000 >= p_expires
     or to_char(stamp at time zone 'America/New_York','FMMonth YYYY') <> mon then
    return jsonb_build_object('status',410);
  end if;
  delete from agent_private.rendered
    where reader_id=r.id and receipt=p_receipt and expires_ms=p_expires;
  if not found then return jsonb_build_object('status',409); end if;
  update public.pages set content=p_proposed, updated_at=stamp where id=p_page
    returning updated_at into strict stamp;
  insert into agent_private.read_log(reader_id,operation,status) values(r.id,'commit',200);
  return jsonb_build_object('status',200,'updated_at',stamp);
end;
$$;
revoke all on function public.agent_tracker_preview(text,uuid,text,bigint,timestamptz,jsonb,jsonb)
  from public,anon,authenticated;
grant execute on function public.agent_tracker_preview(text,uuid,text,bigint,timestamptz,jsonb,jsonb)
  to service_role;
