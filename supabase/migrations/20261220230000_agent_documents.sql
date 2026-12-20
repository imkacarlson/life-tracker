-- v2 is deliberately opt-in. An existing reader key gains no new write powers.
alter table agent_private.readers add column document_write boolean not null default false,
  add column manage_pages boolean not null default false,
  add column add_media boolean not null default false,
  add column add_web_links boolean not null default false;
create table agent_private.drafts (
  id uuid primary key default gen_random_uuid(),
  reader_id uuid not null references agent_private.readers on delete cascade,
  revision uuid not null default gen_random_uuid(),
  payload jsonb, panels int not null check(panels between 1 and 32),
  rendered int[] not null default '{}',
  expires timestamptz not null default clock_timestamp()+interval '15 minutes',
  result jsonb
);
alter table agent_private.drafts enable row level security;
revoke all on agent_private.drafts from public,anon,authenticated;
grant select,insert,update,delete on agent_private.drafts to service_role;
create index agent_draft_expiry on agent_private.drafts(expires);

create function public.agent_documents(p_hash text,p_action text,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  r agent_private.readers%rowtype;
  d agent_private.drafts%rowtype;
  x jsonb;
  pg public.pages%rowtype;
  destination uuid;
  stamp timestamptz;
  panel int;
  results jsonb := '[]';
  meta jsonb;
begin
  select * into r from agent_private.readers where key_hash=p_hash and revoked_at is null
    and expires_at>clock_timestamp() and all_pages_read for share;
  if not found then return '{"status":403}'::jsonb; end if;
  if p_action='capabilities' then
    return jsonb_build_object('status',200,'owner',r.owner_id,'write',r.document_write and r.all_pages_write,
      'manage_pages',r.manage_pages and r.document_write and r.all_pages_write,
      'add_media',r.add_media and r.document_write and r.all_pages_write,
      'add_web_links',r.add_web_links and r.document_write and r.all_pages_write);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(r.id::text,0));
  if p_input->>'draft_id' is not null then
    select * into d from agent_private.drafts where id=(p_input->>'draft_id')::uuid and reader_id=r.id for update;
    if not found then return '{"status":404}'::jsonb; end if;
    if d.revision is distinct from (p_input->>'revision')::uuid then return '{"status":409}'::jsonb; end if;
    if p_action='status' then
      return jsonb_build_object('status',200,'result',d.result,'expires_at',d.expires,'rendered',d.rendered);
    end if;
    if d.expires<=clock_timestamp() then return '{"status":410}'::jsonb; end if;
    if p_action='undo' and d.result is not null and r.document_write and r.all_pages_write then
      return jsonb_build_object('status',200,'payload',d.payload,'result',d.result);
    end if;
    if d.result is not null then return '{"status":409}'::jsonb; end if;
  elsif p_action<>'propose' then return '{"status":400}'::jsonb;
  end if;
  if p_action='propose' then
    if octet_length((p_input->'payload')::text)>3000000 then return '{"status":413}'::jsonb; end if;
    if d.id is null then
      if (select count(*) from agent_private.drafts where reader_id=r.id and result is null and expires>now())>=10
        then return '{"status":429}'::jsonb; end if;
      insert into agent_private.drafts(reader_id,payload,panels)
        values (r.id,p_input->'payload',(p_input->>'panels')::int) returning * into d;
    else
      update agent_private.drafts set revision=gen_random_uuid(),payload=p_input->'payload',
        panels=(p_input->>'panels')::int,rendered='{}',expires=clock_timestamp()+interval '15 minutes'
        where id=d.id returning * into d;
    end if;
    return jsonb_build_object('status',200,'draft_id',d.id,'revision',d.revision,'expires_at',d.expires);
  elsif p_action='load' then
    if (d.payload->>'media')::boolean and not r.add_media then return '{"status":403}'::jsonb; end if;
    return jsonb_build_object('status',200,'payload',d.payload,'owner',r.owner_id,
      'ready',cardinality(d.rendered)=d.panels and r.document_write and r.all_pages_write);
  elsif p_action='rendered' then
    panel:=(p_input->>'panel')::int;
    if panel is null or panel<0 or panel>=d.panels then return '{"status":422}'::jsonb; end if;
    if not panel=any(d.rendered) then
      update agent_private.drafts set rendered=array_append(rendered,panel) where id=d.id;
    end if;
    return '{"status":200}'::jsonb;
  elsif p_action<>'commit' or p_input->'approved' is distinct from 'true'::jsonb
    or not (r.document_write and r.all_pages_write) then return '{"status":403}'::jsonb;
  end if;
  if cardinality(d.rendered)<>d.panels then return '{"status":409}'::jsonb; end if;
  if ((d.payload->>'media')::boolean and not r.add_media)
    or ((d.payload->>'web')::boolean and not r.add_web_links) then return '{"status":403}'::jsonb; end if;

  -- Lock and validate the entire batch before the first mutation.
  for x in select value from jsonb_array_elements(d.payload->'pages') order by value->>'id' loop
    destination:=(x->>'section_id')::uuid;
    if x->'base'='null'::jsonb or x->>'title' is distinct from x#>>'{base,title}'
      or destination is distinct from (x#>>'{base,section_id}')::uuid then
      if not r.manage_pages then return '{"status":403}'::jsonb; end if;
    end if;
    if destination is not null then
      perform 1 from public.sections s join public.notebooks n on n.id=s.notebook_id
        where s.id=destination and s.user_id=r.owner_id and n.user_id=r.owner_id for share;
      if not found then return '{"status":403}'::jsonb; end if;
    end if;
    if x->'base'='null'::jsonb then
      if destination is null or exists(select 1 from public.pages where id=(x->>'id')::uuid)
        then return '{"status":409}'::jsonb; end if;
    else
      select * into pg from public.pages where id=(x->>'id')::uuid and user_id=r.owner_id for update;
      if not found or pg.updated_at is distinct from (x#>>'{base,updated_at}')::timestamptz
        or pg.content is distinct from x#>'{base,content}' or pg.title is distinct from x#>>'{base,title}'
        or pg.section_id is distinct from (x#>>'{base,section_id}')::uuid then return '{"status":409}'::jsonb; end if;
      if pg.section_id is not null then
        perform 1 from public.sections s join public.notebooks n on n.id=s.notebook_id
          where s.id=pg.section_id and s.user_id=r.owner_id and n.user_id=r.owner_id
          and s.title=x#>>'{base,section_title}' and n.title=x#>>'{base,notebook_title}'
          and n.id=(x#>>'{base,notebook_id}')::uuid for share;
        if not found then return '{"status":409}'::jsonb; end if;
      end if;
    end if;
  end loop;
  stamp:=clock_timestamp();
  if stamp>=least(r.expires_at,d.expires) then return '{"status":410}'::jsonb; end if;
  for x in select value from jsonb_array_elements(d.payload->'pages') loop
    destination:=(x->>'section_id')::uuid;
    if x->'base'='null'::jsonb then
      insert into public.pages(id,user_id,section_id,title,content,sort_order,updated_at)
        values((x->>'id')::uuid,r.owner_id,destination,x->>'title',x->'content',
          (select coalesce(max(sort_order),0)+1 from public.pages where section_id=destination),stamp)
        returning * into pg;
    else
      update public.pages set title=x->>'title',content=x->'content',section_id=destination,updated_at=stamp
        where id=(x->>'id')::uuid returning * into pg;
    end if;
    results:=results||jsonb_build_array(jsonb_build_object('page_id',pg.id,'updated_at',pg.updated_at));
  end loop;
  meta:=jsonb_build_object('saved',true,'pages',results);
  -- Keep the previous state briefly for reviewed undo, never return it from status.
  update agent_private.drafts set result=meta,expires=stamp+interval '24 hours' where id=d.id;
  insert into agent_private.read_log(reader_id,operation,status) values(r.id,'commit',200);
  return jsonb_build_object('status',200,'result',meta);
end;
$$;
revoke all on function public.agent_documents(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.agent_documents(text,text,jsonb) to service_role;
select cron.schedule('expire-agent-drafts','*/5 * * * *',
  $$delete from agent_private.drafts where expires<=clock_timestamp()$$);
