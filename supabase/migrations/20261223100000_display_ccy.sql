-- currency the user shows money in, so server alerts (portfolio summary / P&L) can match
alter table public.user_settings add column if not exists display_ccy text not null default 'USD';
