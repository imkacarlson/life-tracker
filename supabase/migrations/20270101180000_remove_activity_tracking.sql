-- Removes the activity watcher: event log, glitch flags, session recordings and
-- the storage-warning emails that existed only because those were never purged.
--
-- Apply this AFTER the app version without the watcher is live. The old version
-- still writes to these tables.
--
-- Page history (page_snapshots and its nightly job) is kept on purpose.
--
-- Not done here: emptying and deleting the session-recordings storage bucket.
-- Supabase blocks deleting stored files with SQL, so use the dashboard.

select cron.unschedule('check-storage-usage')
where exists (select 1 from cron.job where jobname = 'check-storage-usage');

drop function if exists public.storage_usage();
drop table if exists public.storage_alerts_sent;
drop table if exists public.storage_usage_samples;

drop table if exists public.recording_chunks;
drop table if exists public.glitch_flags;
drop table if exists public.activity_events;

drop policy if exists "Users can upload their recordings" on storage.objects;
drop policy if exists "Users can read their recordings" on storage.objects;

-- Supabase advisor fix: work out the user id once per query, not once per row.
alter policy "Users can read their custom words" on public.custom_dictionary
  using ((select auth.uid()) = user_id);
alter policy "Users can insert their custom words" on public.custom_dictionary
  with check ((select auth.uid()) = user_id);
alter policy "Users can delete their custom words" on public.custom_dictionary
  using ((select auth.uid()) = user_id);

notify pgrst, 'reload schema';
