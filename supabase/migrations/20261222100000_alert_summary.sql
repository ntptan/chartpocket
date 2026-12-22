-- daily portfolio summary push: new alert type 'summary' (params.at = local 'HH:MM')
alter table public.alerts drop constraint if exists alerts_type_check;
alter table public.alerts add constraint alerts_type_check
  check (type in ('price','hline','avg_cost','day_change','trailing','indicator','portfolio','market','summary'));
