-- Lets Duet list notebooks and sections, and create, move or rename sections in the same
-- all-or-nothing save as page changes. Replaces duet_read_v1 and duet_edit_v2 in place.
-- Older callers send no 'sections' and keep working.

-- Every notebook and section in the order the app shows them, empty ones included.
create or replace function agent_private.section_tree(p_owner uuid)
returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'title',n.title,'sections',(
   select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'color',s.color,
     'sort_order',s.sort_order,'updated_at',s.updated_at,
     'page_count',(select count(*) from public.pages p where p.section_id=s.id))
     order by s.sort_order nulls first,s.created_at),'[]')
   from public.sections s where s.notebook_id=n.id and s.user_id=p_owner))
   order by n.sort_order nulls first,n.created_at),'[]')
 from public.notebooks n where n.user_id=p_owner;
$$;
revoke all on function agent_private.section_tree(uuid) from public,anon,authenticated;
grant execute on function agent_private.section_tree(uuid) to service_role;

create or replace function public.duet_read_v1(p_hash text, action text, args jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 r agent_private.readers%rowtype;
 t duet_reader.downloads%rowtype;
 p uuid; resp jsonb; expiry timestamptz; phase text:=action;
begin
 if action='redeem' then
   delete from duet_reader.downloads where token_hash=args->>'ticket' returning * into t;
   if not found or t.expires_at<=clock_timestamp() then return '{"status":410}'; end if;
   p:=t.page_id;
   args:=t.selection;
   phase:='read';
 elsif action in ('read','issue') then
   p:=(args->>'page_id')::uuid;
 elsif action not in ('auth','list','search','sections') or action is null then
   return '{"status":400}';
 end if;
 select * into r from agent_private.readers
 where label='duet-read-v1' and all_pages_read and revoked_at is null and expires_at>clock_timestamp()
 and not (tracker_write_enabled or all_pages_write or document_write or manage_pages or add_media or add_web_links)
 and (case when action='redeem' then id=t.reader_id and owner_id=t.owner_id else key_hash=p_hash end)
 for share;
 if not found then return '{"status":401}'; end if;
 if action='auth' then
   return jsonb_build_object('status',200,'expires',r.expires_at);
 end if;
 -- Same limit and log as page reads in agent_page_fetch.
 if action='sections' then
   perform pg_advisory_xact_lock(hashtextextended(r.id::text,0));
   if (select count(*) from agent_private.read_log where reader_id=r.id
     and requested_at>clock_timestamp()-interval '60 seconds' and status<>429)>=30 then
     insert into agent_private.read_log(reader_id,operation,status) values(r.id,'sections',429);
     return '{"status":429}';
   end if;
   insert into agent_private.read_log(reader_id,operation,status) values(r.id,'sections',200);
   return jsonb_build_object('status',200,'notebooks',agent_private.section_tree(r.owner_id));
 end if;
 if action='issue' then
   perform pg_advisory_xact_lock(hashtextextended(r.id::text,0));
   delete from duet_reader.downloads where expires_at<=clock_timestamp();
   if (select count(*) from duet_reader.downloads where reader_id=r.id)>=12 then return '{"status":429}'; end if;
   if not exists(select 1 from public.pages where id=p and user_id=r.owner_id and updated_at=(args->>'stamp')::timestamptz)
      or args->'selection'->>'page_id' is distinct from p::text then return '{"status":409}'; end if;
   expiry:=least(clock_timestamp()+interval '60 seconds',r.expires_at);
   insert into duet_reader.downloads values(args->>'ticket',r.id,r.owner_id,p,args->>'stamp',args->'selection',args->>'digest',expiry);
   return jsonb_build_object('status',200,'expires',expiry);
 end if;
 resp:=public.agent_page_fetch(r.key_hash,phase,p,args->>'q',coalesce((args->>'offset')::integer,0));
 if (resp->>'status')::integer<>200 then return jsonb_build_object('status',(resp->>'status')::integer); end if;
 if resp->>'scope' is distinct from 'all_pages' or resp->>'access' is distinct from 'read_only' then return '{"status":403}'; end if;
 if phase='read' then
   if resp#>>'{pages,0,id}' is distinct from p::text then return '{"status":404}'; end if;
   if action='redeem' and resp#>>'{pages,0,updated_at}' is distinct from t.stamp then return '{"status":409}'; end if;
   if args->>'template'='daily' then
     if resp#>>'{pages,0,is_tracker_page}' is distinct from 'true' then return '{"status":403}'; end if;
     resp:=resp||jsonb_build_object('template',(select daily_template_content from public.settings where user_id=r.owner_id));
   end if;
   if action='redeem' then resp:=resp||jsonb_build_object('selection',args,'digest',t.digest); end if;
 end if;
 return resp;
end;
$$;

CREATE OR REPLACE FUNCTION public.duet_edit_v2(p_hash text, action text, args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r agent_private.readers%rowtype; x jsonb; payload jsonb; src jsonb;
  pg public.pages%rowtype;
  destination uuid;
  stamp timestamptz;

  results jsonb := '[]';
  -- Section changes (v8). new_ids are sections this same batch creates.
  sec public.sections%rowtype;
  sections jsonb;
  new_ids uuid[];
  section_results jsonb := '[]';
  section_count integer;
  -- COLOR_PALETTE in src/utils/constants.js, picked like createSection in useSections.js.
  palette constant text[] := array['#e0f2fe','#ede9fe','#fce7f3','#fef9c3','#dcfce7','#ffe4e6'];
  meta jsonb;
begin
 select * into r from agent_private.readers where key_hash=p_hash and label='duet-edit-v1'
 and revoked_at is null and expires_at>clock_timestamp() and all_pages_read and document_write and all_pages_write
 and not tracker_write_enabled for share;
 if not found then return '{"status":401}';end if;
 if action='editor_auth' then return jsonb_build_object('status',200,'owner',r.owner_id,'media',r.add_media);end if;
 if action='editor_read' then return public.agent_page_fetch(p_hash,'read',(args->>'page_id')::uuid,null,0);end if;
 if action='editor_sections' then return jsonb_build_object('status',200,'notebooks',agent_private.section_tree(r.owner_id));end if;
 if action is null or action not in ('editor_save','editor_assets') or args->'approved' is distinct from 'true'::jsonb or args->'preview_shown' is distinct from 'true'::jsonb then return '{"status":403}';end if;
 payload:=args->'payload';
 if jsonb_typeof(payload->'pages') is distinct from 'array' or octet_length(payload::text)>3000000 then return '{"status":413}';end if;
 if jsonb_array_length(payload->'pages') not between 0 and 4 or jsonb_array_length(payload->'pages')<>(select count(distinct (v->>'id')::uuid) from jsonb_array_elements(payload->'pages') v) then return '{"status":422}';end if;
 sections:=coalesce(payload->'sections','[]');
 if jsonb_typeof(sections)<>'array' then return '{"status":422}';end if;
 if jsonb_array_length(sections)>10 or jsonb_array_length(sections)+jsonb_array_length(payload->'pages')=0
  or jsonb_array_length(sections)<>(select count(distinct (v->>'id')::uuid) from jsonb_array_elements(sections) v) then return '{"status":422}';end if;
 if jsonb_array_length(sections)>0 and not r.manage_pages then return '{"status":403}';end if;
 new_ids:=array(select (v->>'id')::uuid from jsonb_array_elements(sections) v where v->'base'='null'::jsonb);
 for x in select value from jsonb_array_elements(payload->'pages') order by value->>'id' loop
  for src in select value from jsonb_array_elements(x->'sources') loop
   perform 1 from public.pages p where p.user_id=r.owner_id and p.id=(src->>'id')::uuid and p.updated_at=(src->>'updated_at')::timestamptz and p.section_id is not distinct from (src->>'section_id')::uuid and (p.section_id is null or exists(select from public.sections s where s.id=p.section_id and s.notebook_id=(src->>'notebook_id')::uuid and s.user_id=r.owner_id)) for share;
   if not found then return '{"status":409}';end if;
  end loop;
  if jsonb_array_length(x->'removed')>0 and exists(select 1 from public.pages p where p.user_id=r.owner_id and p.id<>(x->>'id')::uuid and exists(select from jsonb_array_elements_text(x->'removed') a(id) where strpos(lower(p.content::text),lower(a.id))>0)) then return '{"status":403}';end if;
 end loop;
 if (payload->>'web')::boolean and not r.add_web_links or (payload->>'media')::boolean and not r.add_media then return '{"status":403}';end if;
  -- Lock and validate the entire batch before the first mutation.
  -- Sections must still be exactly as described in the approved text.
  for x in select value from jsonb_array_elements(sections) order by value->>'id' loop
    if coalesce(btrim(x->>'title'),'')='' or length(x->>'title')>200 then return '{"status":422}'::jsonb; end if;
    perform 1 from public.notebooks n where n.id=(x->>'notebook_id')::uuid and n.user_id=r.owner_id
      and n.title=x->>'notebook_title' for share;
    if not found then return '{"status":409}'::jsonb; end if;
    if x->'base'='null'::jsonb then
      if exists(select 1 from public.sections where id=(x->>'id')::uuid) then return '{"status":409}'::jsonb; end if;
    else
      select * into sec from public.sections where id=(x->>'id')::uuid and user_id=r.owner_id for update;
      if not found or sec.updated_at is distinct from (x#>>'{base,updated_at}')::timestamptz
        or sec.title is distinct from x#>>'{base,title}'
        or sec.notebook_id is distinct from (x#>>'{base,notebook_id}')::uuid
        or (select count(*) from public.pages p where p.section_id=sec.id)<>(x#>>'{base,page_count}')::integer
        then return '{"status":409}'::jsonb; end if;
      perform 1 from public.notebooks n where n.id=sec.notebook_id and n.user_id=r.owner_id
        and n.title=x#>>'{base,notebook_title}' for share;
      if not found then return '{"status":409}'::jsonb; end if;
    end if;
  end loop;
  for x in select value from jsonb_array_elements(payload->'pages') order by value->>'id' loop
    destination:=(x->>'section_id')::uuid;
    if x->'base'='null'::jsonb or x->>'title' is distinct from x#>>'{base,title}'
      or destination is distinct from (x#>>'{base,section_id}')::uuid then
      if not r.manage_pages then return '{"status":403}'::jsonb; end if;
    end if;
    if destination is not null and destination<>all(new_ids) then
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
 if stamp>=r.expires_at then return '{"status":410}';end if;
 if action='editor_assets' then
  if (payload->>'media')::boolean then return jsonb_build_object('status',200,'payload',payload,'owner',r.owner_id,'ready',true);end if;
  return '{"status":200}';
 end if;
  -- Sections first, so a page can go in a section created by the same save.
  select count(*) into section_count from public.sections where user_id=r.owner_id;
  for x in select value from jsonb_array_elements(sections) with ordinality e(value,n) order by e.n loop
    if x->'base'='null'::jsonb then
      insert into public.sections(id,user_id,notebook_id,title,color,created_at,updated_at)
        values((x->>'id')::uuid,r.owner_id,(x->>'notebook_id')::uuid,x->>'title',
          palette[section_count%array_length(palette,1)+1],stamp,stamp)
        returning * into sec;
      section_count:=section_count+1;
    else
      update public.sections set title=x->>'title',notebook_id=(x->>'notebook_id')::uuid,updated_at=stamp
        where user_id=r.owner_id and id=(x->>'id')::uuid returning * into sec;
    end if;
    if not found then raise exception 'section write failed';end if;
    section_results:=section_results||jsonb_build_array(jsonb_build_object('section_id',sec.id,'title',sec.title,
      'notebook_id',sec.notebook_id,'color',sec.color,'updated_at',sec.updated_at));
  end loop;
  for x in select value from jsonb_array_elements(payload->'pages') loop
    destination:=(x->>'section_id')::uuid;
    if x->'base'='null'::jsonb then
      insert into public.pages(id,user_id,section_id,title,content,sort_order,updated_at)
        values((x->>'id')::uuid,r.owner_id,destination,x->>'title',x->'content',
          (select coalesce(max(sort_order),0)+1 from public.pages where section_id=destination),stamp)
        returning * into pg;
    else
      update public.pages set title=x->>'title',content=x->'content',section_id=destination,updated_at=stamp
        where user_id=r.owner_id and id=(x->>'id')::uuid returning * into pg;
    end if;
    if not found then raise exception 'write failed';end if;
    results:=results||jsonb_build_array(jsonb_build_object('page_id',pg.id,'updated_at',pg.updated_at));
  end loop;
  meta:=jsonb_build_object('saved',true,'pages',results);
  if jsonb_array_length(section_results)>0 then meta:=meta||jsonb_build_object('sections',section_results);end if;
  insert into agent_private.read_log(reader_id,operation,status) values(r.id,'commit',200);
  return jsonb_build_object('status',200,'result',meta);
end;$function$;

revoke all on function public.duet_read_v1(text,text,jsonb),public.duet_edit_v2(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.duet_read_v1(text,text,jsonb),public.duet_edit_v2(text,text,jsonb) to service_role;
notify pgrst,'reload schema';
