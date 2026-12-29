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
  meta jsonb;
begin
 select * into r from agent_private.readers where key_hash=p_hash and label='duet-edit-v1'
 and revoked_at is null and expires_at>clock_timestamp() and all_pages_read and document_write and all_pages_write
 and not tracker_write_enabled for share;
 if not found then return '{"status":401}';end if;
 if action='editor_auth' then return jsonb_build_object('status',200,'owner',r.owner_id,'media',r.add_media);end if;
 if action='editor_read' then return public.agent_page_fetch(p_hash,'read',(args->>'page_id')::uuid,null,0);end if;
 if action is null or action not in ('editor_save','editor_assets') or args->'approved' is distinct from 'true'::jsonb or args->'preview_shown' is distinct from 'true'::jsonb then return '{"status":403}';end if;
 payload:=args->'payload';
 if jsonb_typeof(payload->'pages') is distinct from 'array' or octet_length(payload::text)>3000000 then return '{"status":413}';end if;
 if jsonb_array_length(payload->'pages') not between 1 and 4 or jsonb_array_length(payload->'pages')<>(select count(distinct (v->>'id')::uuid) from jsonb_array_elements(payload->'pages') v) then return '{"status":422}';end if;
 for x in select value from jsonb_array_elements(payload->'pages') order by value->>'id' loop
  for src in select value from jsonb_array_elements(x->'sources') loop
   perform 1 from public.pages p where p.user_id=r.owner_id and p.id=(src->>'id')::uuid and p.updated_at=(src->>'updated_at')::timestamptz and p.section_id is not distinct from (src->>'section_id')::uuid and (p.section_id is null or exists(select from public.sections s where s.id=p.section_id and s.notebook_id=(src->>'notebook_id')::uuid and s.user_id=r.owner_id)) for share;
   if not found then return '{"status":409}';end if;
  end loop;
  if jsonb_array_length(x->'removed')>0 and exists(select 1 from public.pages p where p.user_id=r.owner_id and p.id<>(x->>'id')::uuid and exists(select from jsonb_array_elements_text(x->'removed') a(id) where strpos(lower(p.content::text),lower(a.id))>0)) then return '{"status":403}';end if;
 end loop;
 if (payload->>'web')::boolean and not r.add_web_links or (payload->>'media')::boolean and not r.add_media then return '{"status":403}';end if;
  -- Lock and validate the entire batch before the first mutation.
  for x in select value from jsonb_array_elements(payload->'pages') order by value->>'id' loop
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
 if stamp>=r.expires_at then return '{"status":410}';end if;
 if action='editor_assets' then
  if (payload->>'media')::boolean then return jsonb_build_object('status',200,'payload',payload,'owner',r.owner_id,'ready',true);end if;
  return '{"status":200}';
 end if;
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
  insert into agent_private.read_log(reader_id,operation,status) values(r.id,'commit',200);
  return jsonb_build_object('status',200,'result',meta);
end;$function$;
revoke all on function public.duet_edit_v2(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.duet_edit_v2(text,text,jsonb) to service_role;
notify pgrst,'reload schema';