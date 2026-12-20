-- Keep pg_net's six-hour history. Reuse expired rows' space without daily
-- table rewrites or truncation locks. Run between the five-minute jobs (UTC).
select cron.schedule(
  'vacuum-http-responses',
  '16 0 * * *',
  'VACUUM (ANALYZE, TRUNCATE FALSE, SKIP_LOCKED) net._http_response'
);

-- Leave existing URLs, Vault references, job IDs, schedules and enabled states intact.
-- Both functions can finish successfully after pg_net's default five-second deadline.
do $$
declare
  job record;
  original_body constant text := 'body := ''{}''::jsonb';
begin
  for job in
    select jobid, jobname, command from cron.job
    where jobname in ('check-sports-scores', 'send-bot-reminders')
  loop
    if job.command ilike '%timeout_milliseconds%' then
      continue;
    end if;
    if position(original_body in job.command) = 0 then
      raise exception 'Unexpected HTTP command in %', job.jobname;
    end if;
    perform cron.alter_job(
      job.jobid,
      command := replace(job.command, original_body, original_body || ', timeout_milliseconds := 30000')
    );
  end loop;
end $$;
