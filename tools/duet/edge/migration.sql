create schema duet_reader;
revoke all on schema duet_reader from public, anon, authenticated;
grant usage on schema duet_reader to service_role;
create table duet_reader.downloads (
 token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
 reader_id uuid not null references agent_private.readers(id) on delete cascade,
 owner_id uuid not null, page_id uuid not null, stamp text not null,
 selection jsonb not null check(pg_column_size(selection)<4096),
 digest text not null check(digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null
);
alter table duet_reader.downloads enable row level security;
revoke all on duet_reader.downloads from public,anon,authenticated;
grant select,insert,delete on duet_reader.downloads to service_role;

create function public.duet_read_v1(p_hash text, action text, args jsonb)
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
 elsif action not in ('auth','list','search') or action is null then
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
revoke all on function public.duet_read_v1(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.duet_read_v1(text,text,jsonb) to service_role;
notify pgrst,'reload schema';