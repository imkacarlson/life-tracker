-- page_search and page_plain_text() only served search_library(), which is gone.
-- Stop the refresh job and drop both. page_search was a derived copy of `pages`;
-- the pages themselves, Library notebook included, are not touched.
select cron.unschedule(jobname)
from cron.job
where jobname = 'refresh-page-search';

drop table if exists public.page_search;
drop function if exists public.page_plain_text(text, jsonb);
