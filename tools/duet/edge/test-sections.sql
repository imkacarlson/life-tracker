-- Section saves, start to finish. Builds a tiny stand-in schema, so run it only in a new,
-- empty, throwaway database, from this folder:  psql -v ON_ERROR_STOP=1 -f test-sections.sql
\set QUIET on
do $$ begin
 create role anon; exception when duplicate_object then null; end $$;
do $$ begin
 create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin
 create role service_role bypassrls; exception when duplicate_object then null; end $$;
create schema agent_private;
grant usage on schema agent_private to service_role;
create table notebooks(id uuid primary key default gen_random_uuid(),user_id uuid not null,title text not null,sort_order int,created_at timestamptz default now(),updated_at timestamptz default now());
create table sections(id uuid primary key default gen_random_uuid(),notebook_id uuid not null references notebooks on delete cascade,user_id uuid not null,title text not null,color text,sort_order int,created_at timestamptz default now(),updated_at timestamptz default now());
create table pages(id uuid primary key default gen_random_uuid(),user_id uuid not null,title text not null,content jsonb check(content<>'{"fail":true}'),created_at timestamptz default now(),updated_at timestamptz default now(),section_id uuid references sections on delete cascade,sort_order int,is_tracker_page boolean default false);
create table settings(user_id uuid,daily_template_content jsonb);
create table agent_private.readers(id uuid primary key default gen_random_uuid(),key_hash text,label text,owner_id uuid,expires_at timestamptz default now()+interval '1 hour',revoked_at timestamptz,all_pages_read boolean default true,document_write boolean default false,all_pages_write boolean default false,tracker_write_enabled boolean default false,manage_pages boolean default false,add_media boolean default false,add_web_links boolean default false);
create table agent_private.read_log(reader_id uuid,operation text,status int,requested_at timestamptz default clock_timestamp());
\ir migration.sql
\ir editor-v7.sql
\ir sections-v8.sql
grant all on all tables in schema public,agent_private to service_role;
set role service_role; -- The edge function calls with this role.

do $test$
declare u uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); lib uuid; arc uuid; foreign_nb uuid; run uuid; home uuid; tv uuid:=gen_random_uuid();
 pg uuid:=gen_random_uuid(); req jsonb; res jsonb; tree jsonb; bad jsonb; before jsonb;
begin
 insert into public.notebooks(user_id,title,created_at) values(u,'Library',now()-interval '2 days') returning id into lib;
 insert into public.notebooks(user_id,title,created_at) values(u,'Archive',now()-interval '1 day') returning id into arc;
 insert into public.notebooks(user_id,title) values(other,'Theirs') returning id into foreign_nb;
 insert into public.sections(user_id,notebook_id,title,sort_order) values(u,lib,'Running',1) returning id into run;
 insert into public.sections(user_id,notebook_id,title,color) values(u,lib,'Home','#fce7f3') returning id into home;
 insert into public.pages(user_id,section_id,title,content) select u,run,'p'||g,'{"type":"doc"}' from generate_series(1,2) g;
 insert into agent_private.readers(key_hash,label,owner_id) values('r','duet-read-v1',u);
 insert into agent_private.readers(key_hash,label,owner_id,document_write,all_pages_write,manage_pages) values('e','duet-edit-v1',u,true,true,true),('n','duet-edit-v1',u,true,true,false);

 -- Listing: app order, empty section included, nobody else's notebooks.
 tree:=public.duet_read_v1('r','sections','{}');
 assert tree->>'status'='200' and jsonb_array_length(tree->'notebooks')=2,tree;
 assert tree#>>'{notebooks,0,sections,0,title}'='Home' and tree#>>'{notebooks,0,sections,0,page_count}'='0';
 assert tree#>>'{notebooks,0,sections,1,page_count}'='2' and tree#>'{notebooks,1,sections}'='[]';
 assert public.duet_read_v1('e','sections','{}')->>'status'='401';
 assert public.duet_edit_v2('e','editor_sections','{}')->'notebooks'=tree->'notebooks';
 assert public.duet_edit_v2('x','editor_sections','{}')->>'status'='401';

 -- Two moves (one renamed), a new section, and a page inside it.
 req:=jsonb_build_object('approved',true,'preview_shown',true,'payload',jsonb_build_object('sections',jsonb_build_array(
  jsonb_build_object('id',run,'title','Running','notebook_id',arc,'notebook_title','Archive','base',jsonb_build_object('title','Running','updated_at',tree#>>'{notebooks,0,sections,1,updated_at}','page_count',2,'notebook_id',lib,'notebook_title','Library')),
  jsonb_build_object('id',home,'title','Old home','notebook_id',arc,'notebook_title','Archive','base',jsonb_build_object('title','Home','updated_at',tree#>>'{notebooks,0,sections,0,updated_at}','page_count',0,'notebook_id',lib,'notebook_title','Library')),
  jsonb_build_object('id',tv,'title','TV Shows','notebook_id',lib,'notebook_title','Library','base',null)),
  'pages',jsonb_build_array(jsonb_build_object('id',pg,'title','TV Log','section_id',tv,'base',null,'content','{"type":"doc"}'::jsonb))));

 -- Anything off refuses the lot.
 before:=(select jsonb_agg(to_jsonb(s) order by id) from public.sections s);
 foreach bad in array array[
  jsonb_build_array('403',req-'approved'),
  jsonb_build_array('409',jsonb_set(req,'{payload,sections,0,base,title}','"Other"')),
  jsonb_build_array('409',jsonb_set(req,'{payload,sections,0,base,updated_at}','"2020-01-01"')),
  jsonb_build_array('409',jsonb_set(req,'{payload,sections,0,base,page_count}','3')),
  jsonb_build_array('409',jsonb_set(req,'{payload,sections,0,base,notebook_title}','"Main"')),
  jsonb_build_array('409',jsonb_set(req,'{payload,sections,2,notebook_title}','"Archive"')),
  jsonb_build_array('409',jsonb_set(jsonb_set(req,'{payload,sections,2,notebook_id}',to_jsonb(foreign_nb)),'{payload,sections,2,notebook_title}','"Theirs"')),
  -- A page aimed at a section this batch does not create.
  jsonb_build_array('403',jsonb_set(req,'{payload,sections,2,id}',to_jsonb(gen_random_uuid()))),
  jsonb_build_array('422',jsonb_set(req,'{payload,sections,2,title}','" "')),
  jsonb_build_array('422',jsonb_set(req,'{payload,sections,2,id}',to_jsonb(run))),
  jsonb_build_array('422',jsonb_set(jsonb_set(req,'{payload,sections}','[]'),'{payload,pages}','[]'))]
 loop
  res:=public.duet_edit_v2('e','editor_save',bad->1);
  assert res->>'status'=bad->>0,bad->>0||' got '||res::text;
 end loop;
 assert public.duet_edit_v2('n','editor_save',req)->>'status'='403';
 begin
  perform public.duet_edit_v2('e','editor_save',jsonb_set(req,'{payload,pages,0,content}','{"fail":true}'));
  raise exception 'expected constraint failure';
 exception when check_violation then null; end;
 assert before=(select jsonb_agg(to_jsonb(s) order by id) from public.sections s);

 res:=public.duet_edit_v2('e','editor_save',req);
 assert res->>'status'='200' and jsonb_array_length(res#>'{result,sections}')=3,res;
 assert (select count(*) from public.sections where notebook_id=arc)=2 and (select title from public.sections where id=home)='Old home';
 assert (select color from public.sections where id=home)='#fce7f3' and (select sort_order from public.sections where id=run)=1;
 assert (select count(*) from public.pages where section_id=run)=2;
 -- Two sections existed, so the app would pick the third color.
 assert (select color from public.sections where id=tv)='#fce7f3' and (select sort_order from public.sections where id=tv) is null;
 assert (select title from public.pages where section_id=tv)='TV Log';
 assert public.duet_edit_v2('e','editor_save',req)->>'status'='409';

 -- Section-only save, and a page-only save the way older copies send it.
 req:=jsonb_build_object('approved',true,'preview_shown',true,'payload',jsonb_build_object('pages','[]'::jsonb,'sections',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Films','notebook_id',lib,'notebook_title','Library','base',null))));
 res:=public.duet_edit_v2('e','editor_save',req);
 assert res#>>'{result,sections,0,color}'='#fef9c3',res;
 req:=jsonb_build_object('approved',true,'preview_shown',true,'payload',jsonb_build_object('pages',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Next','section_id',tv,'base',null,'content','{"type":"doc"}'::jsonb))));
 res:=public.duet_edit_v2('n','editor_save',req);
 assert res->>'status'='403';
 res:=public.duet_edit_v2('e','editor_save',req);
 assert res->>'status'='200' and not res->'result' ? 'sections',res;
 insert into agent_private.read_log(reader_id,operation,status) select id,'list',200 from agent_private.readers,generate_series(1,30) where key_hash='r';
 assert public.duet_read_v1('r','sections','{}')->>'status'='429';
end;$test$;
\echo PASS section list, atomic section and page saves, refusals
