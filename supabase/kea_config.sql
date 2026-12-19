-- Karjat energy audit portal: the one setting read before sign-in (the Apps Script /exec link).
create table if not exists public.kea_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now(),
  constraint kea_service_url_shape check (key <> 'service_url' or value ~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$')
);
alter table public.kea_config enable row level security;
drop policy if exists kea_config_read on public.kea_config;
create policy kea_config_read on public.kea_config for select to anon, authenticated using (key = 'service_url');
revoke insert, update, delete on public.kea_config from anon, authenticated;
grant select on public.kea_config to anon, authenticated;
-- then, in the dashboard: insert into public.kea_config (key, value) values ('service_url', '<your /exec link>');


-- EPM sign-in check used by the Apps Script data service.
create table if not exists public.kea_login_fail (uid text primary key, fails int not null default 0, locked_until timestamptz);
alter table public.kea_login_fail enable row level security;
-- public.kea_epm_login(p_id text, p_hash text) returns jsonb: security definer, reads epm.users,
-- matches id or name (case-insensitive) and pass_hash, status must be 'approved',
-- 5 wrong tries lock the ID for 15 minutes. Execute granted to anon, authenticated.

-- Shared account management (migration kea_epm_user_admin): table public.kea_sessions (token, uid, ph, expires; RLS, no client access).
-- kea_epm_login(p_id, p_hash, p_days) now also returns a session token. A session is valid while the user exists, is approved
-- and the password is unchanged. Admin-only: kea_users, kea_user_save, kea_user_delete. Any user: kea_change_password, kea_logout.
