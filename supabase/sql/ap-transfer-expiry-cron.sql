-- Required for release, after reservation migration and before frontend enablement.
-- Live read-only check found pg_cron 1.6.4. Use the owner/authorized migration role.
begin;
select cron.schedule(
  'ap-transfer-reservations-expiry',
  '* * * * *',
  $job$
    begin;
    set local lock_timeout='400ms';
    set local statement_timeout='5s';
    select ap_transfer_private.expire_batch(25);
    commit;
  $job$
);
commit;
-- Verify cron.job_run_details for this job_id. rollback: select cron.unschedule('ap-transfer-reservations-expiry');
