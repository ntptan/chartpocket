-- DCA plans + server reminders. Re-runnable.
create table if not exists public.dca_plans (
  id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  symbol text not null,
  amount numeric not null check (amount > 0),
  currency text not null default 'THB' check (currency in ('THB', 'USD')),
  frequency text not null check (frequency in ('monthly', 'weekly')),
  day int not null check (day between 0 and 31),
  remind_time time not null default '09:00',
  start_date date not null,
  active boolean not null default true,
  expected_return numeric not null default 8,
  note text,
  last_done_on date,
  -- written by the check-alerts function only
  last_reminded_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists dca_plans_user_idx on public.dca_plans (user_id);
create index if not exists dca_plans_active_idx on public.dca_plans (active) where deleted_at is null;

alter table public.dca_plans enable row level security;
drop policy if exists dca_plans_select_own on public.dca_plans;
drop policy if exists dca_plans_insert_own on public.dca_plans;
drop policy if exists dca_plans_update_own on public.dca_plans;
drop policy if exists dca_plans_delete_own on public.dca_plans;
create policy dca_plans_select_own on public.dca_plans for select to authenticated using (user_id = auth.uid());
create policy dca_plans_insert_own on public.dca_plans for insert to authenticated with check (user_id = auth.uid());
create policy dca_plans_update_own on public.dca_plans for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy dca_plans_delete_own on public.dca_plans for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.dca_plans to authenticated;
grant all on public.dca_plans to service_role;
