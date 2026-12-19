-- Run after the migration in a single transaction. All fixture data rolls back.
begin;
do $test$
declare
  ordinary uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  owner_id uuid;
  book uuid;
  section uuid := gen_random_uuid();
  t uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
  mon text := to_char(now() at time zone 'America/New_York','FMMonth YYYY');
  h text;
  receipt text := repeat('a',64);
  expiry bigint := floor(extract(epoch from now())*1000)+60000;
  doc jsonb := '{"type":"doc","content":[{"type":"paragraph"}]}';
  edited jsonb := '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Example"}]}]}';
  result jsonb;
begin
  select user_id,notebook_id into strict owner_id,book from public.sections limit 1;
  insert into public.sections(id,user_id,notebook_id,title) values(section,owner_id,book,'Temporary verification');
  insert into public.pages(id,user_id,section_id,title,is_tracker_page,content,updated_at) values
    (t,owner_id,section,mon || ' Tracker',true,doc,now()),
    (s,owner_id,section,mon || ' Scratchpad',false,doc,now());
  h := encode(sha256(convert_to(agent_private.issue_reader('verification',t,s),'UTF8')),'hex');
  insert into public.pages(id,user_id,section_id,title,is_tracker_page,content,updated_at)
    values(ordinary,owner_id,section,'Old notes',false,doc,now());
  assert not has_function_privilege('authenticated','public.agent_page_fetch(text,text,uuid,text,int)','execute');
  assert not has_function_privilege('anon','public.agent_page_fetch(text,text,uuid,text,int)','execute');
  assert public.agent_page_fetch(h,'read',ordinary,null,0)->>'status'='404';
  assert agent_private.matches_page('{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Two"},{"type":"text","text":" words"}]}]}','two WORDS');
  assert not agent_private.matches_page('{"type":"doc","attrs":{"href":"private"}}','private');
  update agent_private.readers set all_pages_read=true where key_hash=h;
  assert public.agent_tracker_preview(h,ordinary,receipt,expiry,now(),doc,edited)->>'status'='403';
  update agent_private.readers set all_pages_write=true where key_hash=h;
  set local role service_role;
  assert public.agent_page_fetch(h,'read',other,null,0)->>'status'='404';
  assert public.agent_page_fetch(h,'read',ordinary,null,0)#>>'{pages,0,section_title}'='Temporary verification';
  assert public.agent_page_fetch(h,'read',s,null,0)->>'status'='200';
  assert public.agent_page_fetch(h,'list',null,'Old notes',0)->>'status'='200';
  assert public.agent_page_fetch(h,'me',null,null,0)->>'access'='page_write';
  assert public.agent_tracker_preview(h,ordinary,receipt,expiry,null,null,null)->>'status'='200';
  assert public.agent_tracker_preview(h,ordinary,receipt,expiry,now(),doc,edited)->>'status'='200';
  assert public.agent_tracker_preview(h,ordinary,receipt,expiry,now(),doc,edited)->>'status'='409';
  assert public.agent_page_fetch(h,'search',null,'Example',0)->>'status'='200';
  assert (select content=edited from public.pages where id=ordinary);
  assert public.agent_tracker_preview(h,s,receipt,expiry,null,null,null)->>'status'='200';
  assert public.agent_tracker_preview(h,s,receipt,expiry,now(),doc,edited)->>'status'='200';
  assert public.agent_tracker_preview(h,other,receipt,expiry,now(),doc,edited)->>'status'='409';
  reset role;
  update agent_private.readers set revoked_at=now() where key_hash=h;
  assert public.agent_page_fetch(h,'read',ordinary,null,0)->>'status'='401';
end;
$test$;
rollback;
