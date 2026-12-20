import { readFileSync } from 'node:fs'

// Print a rollback-only test. All relation and function names use pg_temp.
// Run: node scripts/test-agent-v2.mjs | psql -X -v ON_ERROR_STOP=1
const sql=readFileSync(new URL('../supabase/migrations/20261220230000_agent_documents.sql',import.meta.url),'utf8')
  .split('revoke all on function')[0].replaceAll('agent_private.', 'pg_temp.').replaceAll('public.', 'pg_temp.')
  .replace(/^(grant|revoke).*$/gm,'')
console.log(`begin;
create temp table readers(id uuid primary key,owner_id uuid,key_hash text,revoked_at timestamptz,expires_at timestamptz,all_pages_read boolean,all_pages_write boolean);
create temp table pages(id uuid primary key,user_id uuid,title text,content jsonb,updated_at timestamptz,sort_order int,section_id uuid);
create temp table sections(id uuid,user_id uuid,notebook_id uuid,title text);
create temp table notebooks(id uuid,user_id uuid,title text);
create temp table read_log(reader_id uuid,operation text,status int);
create temp table bootstrap(id int);
${sql.replace('create table pg_temp.drafts','create temp table drafts')}
do $test$
declare
 u uuid:=gen_random_uuid(); sec uuid:=gen_random_uuid(); nb uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 k jsonb; v jsonb; request jsonb; prior jsonb; p jsonb;
begin
 insert into pg_temp.readers values(gen_random_uuid(),u,'test',null,now()+interval '1 hour',true,true,true,true);
 insert into pg_temp.notebooks values(nb,u,'N');
 insert into pg_temp.sections values(sec,u,nb,'S');
 insert into pg_temp.pages values(a,u,'one','{"type":"doc"}',now(),0,sec);
 p:=jsonb_build_object('id',a,'title','new','section_id',sec,'content','{"type":"doc"}'::jsonb,
   'base',jsonb_build_object('updated_at',now(),'title','one','content','{"type":"doc"}'::jsonb,
    'section_id',sec,'section_title','S','notebook_title','N','notebook_id',nb));
 request:=jsonb_build_object('panels',2,'payload',jsonb_build_object('pages',jsonb_build_array(p,
    jsonb_build_object('id',b,'base',null,'title','two','section_id',sec,'content','{"type":"doc"}'::jsonb))));
 prior:=pg_temp.agent_documents('test','propose',request);
 k:=pg_temp.agent_documents('test','propose',request||prior)||'{"approved":true}'::jsonb;
 assert pg_temp.agent_documents('test','load',prior)->>'status'='409';
 assert pg_temp.agent_documents('test','load',k)->'payload'=request->'payload';
 perform pg_temp.agent_documents('test','rendered',k||'{"panel":0}'::jsonb);
 assert pg_temp.agent_documents('test','commit',k)->>'status'='409';
 perform pg_temp.agent_documents('test','rendered',k||'{"panel":1}'::jsonb);
 update pg_temp.readers set manage_pages=false;
 assert pg_temp.agent_documents('test','commit',k)->>'status'='403';
 update pg_temp.readers set manage_pages=true;
 update pg_temp.pages set title='changed';
 assert pg_temp.agent_documents('test','commit',k)->>'status'='409';
 assert (select count(*) from pg_temp.pages)=1;
 update pg_temp.pages set title='one';
 v:=pg_temp.agent_documents('test','commit',k);
 assert v#>>'{result,saved}'='true';
 assert (select count(*) from pg_temp.pages)=2;
 assert pg_temp.agent_documents('test','commit',k)->>'status'='409';
 assert pg_temp.agent_documents('test','status',k)->'result'=v->'result';
end;
$test$;
select 'passed' as draft_checks;
rollback;`)
