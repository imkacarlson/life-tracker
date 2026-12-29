-- The Telegram bot and its reminders are retired. Stop their cron jobs and drop
-- the tables only they used.
--
-- bot_sessions and bot_messages stay on purpose: the conversation history is
-- kept (see 20261104163424_add_activity_tracking.sql).
select cron.unschedule(jobname)
from cron.job
where jobname in ('send-bot-reminders', 'purge-bot-reminders', 'purge-bot-preview-jobs');

drop table if exists public.bot_preview_jobs;
drop table if exists public.bot_reminders;
