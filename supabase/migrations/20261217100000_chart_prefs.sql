-- Chart preferences that follow the user across devices: indicator sets ("ชุดของฉัน") and compare symbols.
-- Own timestamp, so they never fight the quiet-hours / timezone fields over updated_at. Re-runnable.
alter table public.user_settings add column if not exists chart_prefs jsonb;
alter table public.user_settings add column if not exists chart_prefs_at timestamptz;
