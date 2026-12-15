-- ChartPocket — initial schema. Safe to run more than once.
-- Every table: RLS on, users only see their own rows (user_id = auth.uid()).

create extension if not exists pgcrypto;

-- ---------- watchlists ----------
create table if not exists public.watchlists (
  user_id uuid primary key references auth.users on delete cascade,
  symbols text[] not null default '{}',
  updated_at timestamptz not null default now()
);

-- ---------- drawings ----------
create table if not exists public.drawings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  symbol text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists drawings_user_idx on public.drawings (user_id);

-- ---------- alerts ----------
create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  symbol text,
  type text not null check (type in ('price','hline','avg_cost','day_change','trailing','indicator','portfolio','market')),
  params jsonb not null default '{}',
  repeat text not null default 'once' check (repeat in ('once','every')),
  cooldown_min int not null default 30,
  market_hours_only boolean not null default true,
  expires_at timestamptz,
  active boolean not null default true,
  note text,
  drawing_id uuid,
  last_price numeric,
  peak_price numeric,
  last_triggered_at timestamptz,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists alerts_user_idx on public.alerts (user_id);
create index if not exists alerts_active_idx on public.alerts (active) where deleted_at is null;

-- ---------- alert_events (history) ----------
create table if not exists public.alert_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  alert_id uuid references public.alerts on delete set null,
  symbol text,
  message text not null,
  price numeric,
  source text check (source in ('client','server')),
  push_sent boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists alert_events_user_idx on public.alert_events (user_id, created_at desc);

-- ---------- push_subscriptions ----------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ---------- trades ----------
create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  symbol text not null,
  type text not null check (type in ('buy','sell','dividend','split','fee')),
  trade_date date not null,
  trade_time time,
  qty numeric not null default 0,
  price numeric not null default 0,
  fee numeric not null default 0,
  tax numeric,
  fx_rate numeric,
  account text,
  note text,
  tags text[],
  source text not null default 'manual' check (source in ('manual','opening','csv')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists trades_user_idx on public.trades (user_id);

-- ---------- user_settings ----------
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users on delete cascade,
  quiet_start time,
  quiet_end time,
  timezone text not null default 'Asia/Bangkok',
  holdings_in_watchlist boolean not null default true,
  updated_at timestamptz not null default now()
);

-- ---------- RLS: own rows only, full CRUD ----------
do $$
declare t text;
begin
  foreach t in array array['watchlists','drawings','alerts','alert_events','push_subscriptions','trades','user_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid())', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = auth.uid())', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = auth.uid())', t || '_delete_own', t);
  end loop;
end $$;

-- ---------- claim an alert trigger (dedupe between app and server) ----------
-- Atomically marks the alert as fired if it is still allowed to fire.
-- Returns true for the caller that won; the loser must not notify again.
create or replace function public._claim_alert(p_alert_id uuid, p_user uuid, p_message text, p_price numeric, p_source text, p_push_sent boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  update public.alerts a
     set last_triggered_at = now(),
         active = (a.repeat = 'every'),
         updated_at = now()
   where a.id = p_alert_id
     and a.user_id = p_user
     and a.active
     and a.deleted_at is null
     and (a.last_triggered_at is null
          or (a.repeat = 'every' and a.last_triggered_at < now() - make_interval(mins => a.cooldown_min)))
  returning a.user_id into v_user;
  if v_user is null then
    return false;
  end if;
  insert into public.alert_events (user_id, alert_id, symbol, message, price, source, push_sent)
  select a.user_id, a.id, a.symbol, coalesce(p_message, '') || coalesce(' — ' || a.note, ''), p_price, p_source, p_push_sent
    from public.alerts a where a.id = p_alert_id;
  return true;
end $$;
revoke all on function public._claim_alert(uuid, uuid, text, numeric, text, boolean) from public, anon, authenticated;
grant execute on function public._claim_alert(uuid, uuid, text, numeric, text, boolean) to service_role;

-- called by the app (only for the signed-in user's own alerts).
-- Returns null when the alert isn't on the server yet (not synced) so the app still notifies locally.
create or replace function public.claim_alert(p_alert_id uuid, p_message text, p_price numeric, p_source text default 'client')
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return null;
  end if;
  if not exists (select 1 from public.alerts where id = p_alert_id and user_id = auth.uid()) then
    return null;
  end if;
  return public._claim_alert(p_alert_id, auth.uid(), p_message, p_price, 'client', false);
end $$;
revoke all on function public.claim_alert(uuid, text, numeric, text) from public, anon;
grant execute on function public.claim_alert(uuid, text, numeric, text) to authenticated;

-- service role (Edge Function) access
grant select, insert, update, delete on all tables in schema public to service_role;
