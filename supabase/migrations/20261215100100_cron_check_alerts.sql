-- Runs the check-alerts Edge Function every minute.
-- Before running this file, add two Vault secrets in the Supabase Dashboard
-- (Project Settings → Vault, or SQL below):
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<random long string>', 'cron_secret');   -- same value as the CRON_SECRET function secret
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'check-alerts') then
    perform cron.unschedule('check-alerts');
  end if;
end $$;

select cron.schedule(
  'check-alerts',
  '* * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/check-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  );
  $job$
);

-- keep alert history small
do $$
begin
  if exists (select 1 from cron.job where jobname = 'prune-alert-events') then
    perform cron.unschedule('prune-alert-events');
  end if;
end $$;
select cron.schedule('prune-alert-events', '17 3 * * *', $$ delete from public.alert_events where created_at < now() - interval '90 days' $$);
