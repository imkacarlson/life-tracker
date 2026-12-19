-- Run after the migration in a single transaction. All fixture data rolls back.
begin;
do $test$
declare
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
  assert not has_function_privilege('authenticated','public.agent_tracker_preview(text,uuid,text,bigint,timestamptz,jsonb,jsonb)','execute');
  assert not has_function_privilege('anon','public.agent_tracker_preview(text,uuid,text,bigint,timestamptz,jsonb,jsonb)','execute');
  assert public.agent_tracker_preview(h,t,receipt,expiry,now(),doc,edited)->>'status'='403';
  update agent_private.readers set tracker_write_enabled=true where key_hash=h;
  set local role service_role;
  assert public.agent_tracker_preview(h,s,receipt,expiry,now(),doc,edited)->>'status'='403';
  assert public.agent_tracker_preview(h,t,receipt,expiry,now(),doc,edited)->>'status'='409';
  assert public.agent_tracker_preview(h,t,receipt,0,null,null,null)->>'status'='410';
  assert public.agent_tracker_preview(h,t,receipt,expiry,null,null,null)->>'status'='200';
  assert public.agent_tracker_preview(h,t,receipt,expiry,now()-interval '1 second',doc,edited)->>'status'='409';
  assert public.agent_tracker_preview(h,t,receipt,expiry,now(),'{}',edited)->>'status'='409';
  result := public.agent_tracker_preview(h,t,receipt,expiry,now(),doc,edited);
  assert result->>'status'='200';
  assert (select content=edited and updated_at>now() from public.pages where id=t);
  assert (select content=doc from public.pages where id=s);
  assert public.agent_tracker_preview(h,t,receipt,expiry,now(),doc,edited)->>'status'='409';
  assert not exists(select from agent_private.rendered where reader_id=(select id from agent_private.readers where key_hash=h));
  reset role;
  update agent_private.readers set revoked_at=now() where key_hash=h;
  assert public.agent_tracker_preview(h,t,receipt,expiry,null,null,null)->>'status'='401';
end;
$test$;
rollback;
