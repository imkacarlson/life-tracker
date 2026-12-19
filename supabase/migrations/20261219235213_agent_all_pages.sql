-- Broader access is opt-in per credential. Keep the original pair grants intact.
alter table agent_private.readers
  add column all_pages_read boolean not null default false,
  add column all_pages_write boolean not null default false,
  add check (not all_pages_write or all_pages_read),
  alter column tracker_id drop not null,
  alter column scratchpad_id drop not null,
  drop constraint readers_tracker_id_fkey,
  drop constraint readers_scratchpad_id_fkey,
  add foreign key (tracker_id) references public.pages on delete set null,
  add foreign key (scratchpad_id) references public.pages on delete set null;

-- Match only visible lines, joining adjacent formatting runs. Substrings
-- are literal, including percent signs, underscores and punctuation.
create function agent_private.matches_page(doc jsonb, needle text)
returns boolean language sql immutable parallel safe set search_path='' as $$
  select exists (
    select 1 from jsonb_path_query(doc,
      'strict $.** ? (@.type == "paragraph" || @.type == "heading" || @.type == "codeBlock")',
      '{}',true) line
    where strpos(lower((select string_agg(case part->>'type'
        when 'text' then part->>'text' when 'hardBreak' then E'\n' else '' end,
        '' order by ord)
      from jsonb_array_elements(line->'content') with ordinality parts(part,ord))),lower(needle))>0
  )
$$;
revoke all on function agent_private.matches_page(jsonb,text) from public,anon,authenticated;
grant execute on function agent_private.matches_page(jsonb,text) to service_role;

create function public.agent_page_fetch(p_hash text,p_operation text,p_page uuid,p_query text,p_offset int)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  r agent_private.readers%rowtype;
  result jsonb := '[]';
  code int := 200;
  cap int := case when p_operation='search' then 10 else 100 end;
  more int;
begin
  select * into r from agent_private.readers where key_hash=p_hash and revoked_at is null
    and expires_at>clock_timestamp() for share;
  if not found then return jsonb_build_object('status',401); end if;
  if not r.all_pages_read then
    return public.agent_reader_fetch(p_hash,p_operation,p_page) ||
      jsonb_build_object('access',case when r.tracker_write_enabled then 'tracker_write' else 'read_only' end);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(r.id::text,0));
  if (select count(*) from agent_private.read_log where reader_id=r.id
    and requested_at>clock_timestamp()-interval '60 seconds' and status<>429)>=30 then
    code := 429;
  elsif p_operation is null or p_operation not in ('me','list','read','search')
    or (p_operation='read')<>(p_page is not null) or p_offset is null or p_offset<0
    or length(p_query)>120 or (p_operation='search' and coalesce(trim(p_query),'')='') then
    return jsonb_build_object('status',400);
  elsif p_operation<>'me' then
    select coalesce(jsonb_agg(to_jsonb(row_data) order by id),'[]') into result from (
      select p.id,p.title,p.updated_at,p.is_tracker_page,s.id section_id,s.title section_title,
        n.id notebook_id,n.title notebook_title,
        case when p_operation<>'list' then p.content end content
      from public.pages p left join public.sections s on s.id=p.section_id
      left join public.notebooks n on n.id=s.notebook_id
      where p.user_id=r.owner_id and (p.section_id is null or (s.user_id=r.owner_id and n.user_id=r.owner_id))
        and (p_page is null or p.id=p_page)
        and (p_query is null or strpos(lower(p.title),lower(p_query))>0
          or (p_operation='search' and agent_private.matches_page(p.content,p_query)))
      order by p.id limit cap+1 offset p_offset
    ) row_data;
    if jsonb_array_length(result)>cap then
      result := result - cap;
      more := p_offset+cap;
    end if;
    if p_operation='read' and result='[]' then code:=404; end if;
  end if;
  insert into agent_private.read_log(reader_id,operation,status) values(r.id,p_operation,code);
  return jsonb_build_object('status',code,'pages',result,'next_offset',more,'scope','all_pages',
    'access',case when r.all_pages_write then 'page_write' else 'read_only' end);
end;
$$;
revoke all on function public.agent_page_fetch(text,text,uuid,text,int) from public,anon,authenticated;
grant execute on function public.agent_page_fetch(text,text,uuid,text,int) to service_role;

create or replace function public.agent_tracker_preview(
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
    if r.all_pages_write or (not r.all_pages_read and r.tracker_write_enabled and r.tracker_id=p_page) then
      insert into agent_private.rendered values (r.id,p_receipt,p_expires) on conflict do nothing;
    end if;
    return jsonb_build_object('status',200);
  end if;
  if not r.all_pages_write and (r.all_pages_read or not r.tracker_write_enabled or r.tracker_id is distinct from p_page) then
    return jsonb_build_object('status',403);
  end if;
  if p_proposed->>'type' is distinct from 'doc' or p_original is null or p_proposed=p_original then
    return jsonb_build_object('status',422);
  end if;
  -- Serialize against the editor and concurrent commits, then recheck scope.
  if r.all_pages_write then
    perform 1 from public.pages p where p.id=p_page and p.user_id=r.owner_id
      and p.updated_at=p_version and p.content=p_original and (p.section_id is null or exists (
        select 1 from public.sections s join public.notebooks n on n.id=s.notebook_id
        where s.id=p.section_id and s.user_id=r.owner_id and n.user_id=r.owner_id
      )) for update;
  else
    perform 1 from public.pages t join public.pages s on s.section_id=t.section_id
      where t.id=r.tracker_id and s.id=r.scratchpad_id
        and t.user_id=r.owner_id and s.user_id=r.owner_id
        and t.title=mon || ' Tracker' and s.title=mon || ' Scratchpad'
        and t.is_tracker_page is true and s.is_tracker_page is false
        and t.updated_at=p_version and t.content=p_original
      for update of t for share of s;
  end if;
  if not found then return jsonb_build_object('status',409); end if;
  stamp := clock_timestamp();
  if stamp >= r.expires_at or extract(epoch from stamp)*1000 >= p_expires
     or (not r.all_pages_write and to_char(stamp at time zone 'America/New_York','FMMonth YYYY') <> mon) then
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
