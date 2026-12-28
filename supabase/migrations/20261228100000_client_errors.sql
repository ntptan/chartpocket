-- Errors the app hit on users' devices (written by the signed-in user, read back for debugging).
create table if not exists public.client_errors (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  message text not null check (length(message) <= 1000),
  stack text check (length(stack) <= 5000),
  place text check (length(place) <= 200),
  version text check (length(version) <= 40),
  ua text check (length(ua) <= 400)
);
create index if not exists client_errors_created_idx on public.client_errors (created_at desc);
alter table public.client_errors enable row level security;
drop policy if exists client_errors_insert_own on public.client_errors;
drop policy if exists client_errors_select_own on public.client_errors;
create policy client_errors_insert_own on public.client_errors for insert to authenticated with check (user_id = auth.uid());
create policy client_errors_select_own on public.client_errors for select to authenticated using (user_id = auth.uid());
