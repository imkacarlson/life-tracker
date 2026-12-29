-- The Library feature is retired. Stop its purge job, then drop its tables and
-- search_library(), which reads library_sources and has no callers left.
--
-- Library pages are ordinary `pages` rows and are not touched.
select cron.unschedule(jobname)
from cron.job
where jobname = 'purge-library-activity';

drop function if exists public.search_library(uuid, text, int);

drop table if exists public.library_topic_members;
drop table if exists public.library_activity;
drop table if exists public.library_sources;
