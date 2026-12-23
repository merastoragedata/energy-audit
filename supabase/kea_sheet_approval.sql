-- Google Sheet <-> master database, both ways.
--  Readings, interruptions, flags, outage plan and settings: a change on either side reaches the other directly.
--  Maximum-loading register (kea.maxload): a change made in the workbook is kept in kea.sheetreq and reaches the
--  master only when an Admin accepts it, as it is or corrected; a refused change is put back in the workbook.
-- (`where true`: the API refuses a DELETE without a WHERE clause.)

create table if not exists kea.sheetreq (
  id bigint generated always as identity primary key,
  kind text not null check (kind = 'max'),
  ref text not null,                      -- el|ym
  act text not null check (act in ('change', 'new', 'delete')),
  label text not null default '',         -- the month
  old jsonb, new jsonb,
  status text not null default 'Open' check (status in ('Open', 'Accepted', 'Rejected', 'Settled')),
  seen_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  decided_by text, decided_at timestamptz
);
alter table kea.sheetreq enable row level security;
create unique index if not exists sheetreq_open on kea.sheetreq (kind, ref) where status = 'Open';
create index if not exists sheetreq_kind_status on kea.sheetreq (kind, status);

-- ---------- helpers ----------
/* One month of the maximum register in a form that can be compared: numbers to 4 places, time HH:mm. */
create or replace function public.kea_maxrow_(x jsonb) returns jsonb language sql immutable set search_path to '' as $$
  select case when x is null or jsonb_typeof(x) <> 'object' then null else jsonb_build_object(
    'A', trim_scale(round(public.kea_num_(x -> 'A')::numeric, 4)), 'MW', trim_scale(round(public.kea_num_(x -> 'MW')::numeric, 4)),
    'MVAr', trim_scale(round(public.kea_num_(x -> 'MVAr')::numeric, 4)), 'kV', trim_scale(round(public.kea_num_(x -> 'kV')::numeric, 4)),
    'avg', trim_scale(round(public.kea_num_(x -> 'avg')::numeric, 4)), 'date', coalesce(x ->> 'date', ''),
    'time', case when x ->> 'time' ~ '^\d:\d\d$' then '0' || (x ->> 'time') else coalesce(x ->> 'time', '') end) end $$;
create or replace function public.kea_maxjson_(m kea.maxload) returns jsonb language sql stable set search_path to '' as $$
  select case when m.el is null then null else public.kea_maxrow_(jsonb_build_object('A', m.a, 'MW', m.mw, 'MVAr', m.mvar, 'kV', m.kv, 'avg', m.avg, 'date', m.date, 'time', m.time)) end $$;
create or replace function public.kea_maxput_(p_el text, p_ym text, x jsonb, p_by text) returns void language sql set search_path to '' as $$
  insert into kea.maxload (el, ym, a, mw, date, time, mvar, kv, avg, by, saved_at)
    values (p_el, p_ym, public.kea_num_(x -> 'A'), public.kea_num_(x -> 'MW'), coalesce(x ->> 'date', ''), coalesce(x ->> 'time', ''),
      public.kea_num_(x -> 'MVAr'), public.kea_num_(x -> 'kV'), public.kea_num_(x -> 'avg'), p_by, now())
    on conflict (el, ym) do update set a = excluded.a, mw = excluded.mw, date = excluded.date, time = excluded.time, mvar = excluded.mvar,
      kv = excluded.kv, avg = excluded.avg, by = excluded.by, saved_at = now() $$;
/* Readings compared with a tolerance, so a rounding in a formula is not a change. */
create or replace function public.kea_same_(a float8[], b float8[]) returns boolean language sql immutable set search_path to '' as $$
  select not exists (select 1 from generate_series(1, 49) i where not (a[i] is not distinct from b[i] or coalesce(abs(a[i] - b[i]) <= 1e-6 * greatest(1, abs(a[i])), false))) $$;
create or replace function public.kea_arr_(x jsonb) returns float8[] language sql immutable set search_path to '' as $$
  select array_agg(public.kea_num_(x -> i) order by i) from generate_series(0, 48) i $$;
/* Raise a request, or refresh the one already open for the same row. */
create or replace function public.kea_req_(p_kind text, p_ref text, p_act text, p_label text, p_old jsonb, p_new jsonb) returns void language sql set search_path to '' as $$
  insert into kea.sheetreq (kind, ref, act, label, old, new) values (p_kind, p_ref, p_act, p_label, p_old, p_new)
    on conflict (kind, ref) where status = 'Open' do update set act = excluded.act, label = excluded.label, old = excluded.old, new = excluded.new, updated_at = now()
    where (kea.sheetreq.act, kea.sheetreq.old, kea.sheetreq.new) is distinct from (excluded.act, excluded.old, excluded.new) $$;
create or replace function public.kea_settle_(p_kind text, p_ref text) returns void language sql set search_path to '' as $$
  update kea.sheetreq set status = 'Settled', updated_at = now() where kind = p_kind and ref = p_ref and status = 'Open' $$;

-- ---------- the maximum-loading workbook -> master ----------
create or replace function public.kea_sync_maxsheet(p_key text, p_rows jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare els text[]; direct boolean; live boolean; k record; r text; s jsonb; m jsonb; n int := 0; q int := 0;
begin
  if not public.kea_sync_ok_(p_key) then return jsonb_build_object('ok', false, 'error', 'Sync key not accepted.'); end if;
  live := coalesce((p_rows -> 'info' ->> 'live')::boolean, false);
  -- straight in: the first import, and an import the admin asks for
  direct := coalesce((p_rows ->> 'direct')::boolean, false) or not exists (select 1 from kea.kv where key = 'imported') or not exists (select 1 from kea.kv where key = 'maxInfo');
  -- a tab whose table was not found (no row read, although it had rows before) is left alone
  select array_agg(e) into els from (select distinct x #>> '{}' e from jsonb_array_elements(coalesce(p_rows -> 'els', '[]')) x) t
    where exists (select 1 from jsonb_array_elements(coalesce(p_rows -> 'rows', '[]')) y where y ->> 'el' = t.e) or (select count(*) from kea.maxsheet z where z.el = t.e) <= 3;
  for k in
    with inc as (select distinct on (x ->> 'el', x ->> 'ym') x ->> 'el' el, x ->> 'ym' ym, public.kea_maxrow_(x) v, coalesce((x ->> 'avgf')::boolean, true) avgf, x ->> 'tab' tab, (x ->> 'sheet_row')::int sr
        from jsonb_array_elements(coalesce(p_rows -> 'rows', '[]')) x where x ->> 'el' = any(coalesce(els, '{}')) and x ->> 'ym' ~ '^\d{4}-\d{2}$' order by 1, 2, (x ->> 'sheet_row')::int),
      mas as (select el, ym, public.kea_maxjson_(t) v from kea.maxload t where el = any(coalesce(els, '{}'))),
      mir as (select el, ym, public.kea_maxrow_(jsonb_build_object('A', a, 'MW', mw, 'MVAr', mvar, 'kV', kv, 'avg', avg, 'date', date, 'time', time)) v from kea.maxsheet where el = any(coalesce(els, '{}')))
    select el, ym, inc.v s, mas.v m, mir.v o, coalesce(inc.avgf, true) avgf, inc.tab, inc.sr from inc full join mas using (el, ym) full join mir using (el, ym) order by el, ym
  loop
    r := k.el || '|' || k.ym; s := k.s; m := k.m;
    -- a portal change not yet written to the workbook: the portal's month stands
    if exists (select 1 from kea.outbox where kind = 'maxcell' and ref = r and done_at is null) then continue; end if;
    -- an average worked out by the sheet's own formula follows the sheet
    if k.avgf and s is not null and m is not null and s -> 'avg' is distinct from m -> 'avg' then
      update kea.maxload set avg = public.kea_num_(s -> 'avg') where el = k.el and ym = k.ym; m := m || jsonb_build_object('avg', s -> 'avg'); end if;
    if s is not distinct from m then perform public.kea_settle_('max', r);
    elsif direct then
      if s is not null then perform public.kea_maxput_(k.el, k.ym, s, 'sheet'); elsif live then insert into kea.outbox (kind, ref) values ('maxcell', r); end if;
      perform public.kea_settle_('max', r);
    elsif s is distinct from k.o or exists (select 1 from kea.sheetreq where kind = 'max' and ref = r and status = 'Open') then
      perform public.kea_req_('max', r, case when m is null then 'new' when s is null then 'delete' else 'change' end, k.ym, m, s); q := q + 1;
    elsif live and m is not null and not exists (select 1 from kea.outbox where kind = 'maxcell' and ref = r and created_at > now() - interval '50 minutes') then
      insert into kea.outbox (kind, ref) values ('maxcell', r);   -- a write to the workbook that did not arrive
    end if;
    if s is null then delete from kea.maxsheet where el = k.el and ym = k.ym;
    else insert into kea.maxsheet (el, ym, a, mw, date, time, mvar, kv, avg, tab, sheet_row)
        values (k.el, k.ym, public.kea_num_(s -> 'A'), public.kea_num_(s -> 'MW'), s ->> 'date', s ->> 'time', public.kea_num_(s -> 'MVAr'), public.kea_num_(s -> 'kV'), public.kea_num_(s -> 'avg'), k.tab, k.sr)
        on conflict (el, ym) do update set a = excluded.a, mw = excluded.mw, date = excluded.date, time = excluded.time, mvar = excluded.mvar, kv = excluded.kv, avg = excluded.avg, tab = excluded.tab, sheet_row = excluded.sheet_row, updated_at = now();
      n := n + 1; end if;
  end loop;
  if direct and n > 0 then insert into kea.outbox (kind) values ('maxload'); end if;
  if p_rows ? 'info' then insert into kea.kv (key, value) values ('maxInfo', p_rows -> 'info') on conflict (key) do update set value = excluded.value, updated_at = now(); end if;
  return jsonb_build_object('ok', true, 'n', n, 'waiting', q);
end $$;

-- ---------- readings and the portal's tabs -> master ----------
create or replace function public.kea_sync_in(p_key text, p_kind text, p_rows jsonb, p_replace boolean default false) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare first boolean; n int := 0; r jsonb; cur kea.readings; i int; j int; cnt int; rid bigint; v float8[]; have int;
  rows_ jsonb[]; ids bigint[] := '{}'; used bigint[] := '{}'; logged boolean := false;
begin
  if not public.kea_sync_ok_(p_key) then return jsonb_build_object('ok', false, 'error', 'Sync key not accepted.'); end if;
  first := not exists (select 1 from kea.kv where key = 'imported');
  if p_kind = 'form' then
    select array_agg(x order by (x ->> 'sheet_row')::int), count(*) into rows_, cnt from jsonb_array_elements(coalesce(p_rows, '[]')) x;
    -- which master row is each sheet row? By its time stamp first (rows move when others are deleted or sorted), then by its place and date
    for i in 1..cnt loop
      rid := null; r := rows_[i];
      if nullif(r ->> 'ts', '') is not null then
        select id into rid from kea.readings where src <> 'hist' and id <> all(used) and ts between (r ->> 'ts')::timestamptz - interval '1 second' and (r ->> 'ts')::timestamptz + interval '1 second'
          order by (sheet_row is not distinct from (r ->> 'sheet_row')::int) desc, id limit 1;
      end if;
      ids := ids || rid; if rid is not null then used := used || rid; end if;
    end loop;
    for i in 1..cnt loop
      if ids[i] is not null then continue; end if; r := rows_[i]; rid := null;
      select id into rid from kea.readings where src <> 'hist' and id <> all(used) and date = (r ->> 'date')::date
        and (sheet_row = (r ->> 'sheet_row')::int or (ts is null and nullif(r ->> 'ts', '') is null)) order by (sheet_row is not distinct from (r ->> 'sheet_row')::int) desc, sheet_row, id limit 1;
      if rid is null and nullif(r ->> 'ts', '') is null then   -- no time stamp and the date was changed: its place alone
        select id into rid from kea.readings where src <> 'hist' and id <> all(used) and ts is null and sheet_row = (r ->> 'sheet_row')::int; end if;
      if rid is not null then ids[i] := rid; used := used || rid; end if;
    end loop;
    -- the rows' places in the sheet
    update kea.readings x set sheet_row = null from generate_series(1, cnt) g
      where x.sheet_row = (rows_[g] ->> 'sheet_row')::int and x.id is distinct from ids[g];
    update kea.readings x set sheet_row = null from generate_series(1, cnt) g where x.id = ids[g] and x.sheet_row is distinct from (rows_[g] ->> 'sheet_row')::int;
    update kea.readings x set sheet_row = (rows_[g] ->> 'sheet_row')::int from generate_series(1, cnt) g where x.id = ids[g] and x.sheet_row is null;
    for i in 1..cnt loop
      r := rows_[i]; v := public.kea_arr_(r -> 'vals');
      if ids[i] is null then
        if nullif(r ->> 'ts', '') is null and coalesce(array_length(array_remove(v, null), 1), 0) = 0 then continue; end if;   -- only a date typed so far
        insert into kea.readings (date, vals, src, sheet_row, ts, by, updated_by) values ((r ->> 'date')::date, v, 'form', (r ->> 'sheet_row')::int, nullif(r ->> 'ts', '')::timestamptz, coalesce(r ->> 'by', ''), 'sheet') returning id into rid;
        used := used || rid; n := n + 1; continue;
      end if;
      -- a portal change still waiting to be copied to the sheet: the portal's values stand
      if exists (select 1 from kea.outbox where kind = 'reading' and ref = ids[i]::text and done_at is null) then continue; end if;
      select * into cur from kea.readings where id = ids[i];
      if cur.date <> (r ->> 'date')::date or not public.kea_same_(cur.vals, v) then
        if not first then logged := true;
          for j in 1..49 loop if cur.vals[j] is distinct from v[j] then insert into kea.log (by, action, date, cell, old, new, reason) values ('Google Sheet', 'sheet-edit', r ->> 'date', 'col ' || (j - 1), cur.vals[j]::text, v[j]::text, 'changed in the sheet'); end if; end loop;
          if cur.date <> (r ->> 'date')::date then insert into kea.log (by, action, date, cell, old, new, reason) values ('Google Sheet', 'sheet-edit', r ->> 'date', 'date', cur.date::text, r ->> 'date', 'changed in the sheet'); end if;
        end if;
        update kea.readings set date = (r ->> 'date')::date, vals = v, ts = coalesce(nullif(r ->> 'ts', '')::timestamptz, ts), by = coalesce(nullif(r ->> 'by', ''), by), updated_at = now(), updated_by = 'sheet' where id = ids[i]; n := n + 1;
      else
        update kea.readings set ts = coalesce(nullif(r ->> 'ts', '')::timestamptz, ts), by = coalesce(nullif(r ->> 'by', ''), by) where id = ids[i] and (ts is distinct from coalesce(nullif(r ->> 'ts', '')::timestamptz, ts) or by is distinct from coalesce(nullif(r ->> 'by', ''), by));
      end if;
    end loop;
    select count(*) into have from kea.readings where src <> 'hist';
    if p_replace and cnt * 2 >= have then   -- the whole tab was sent: a row not in it was removed (not when half the tab is missing: that is a mishap)
      for cur in select * from kea.readings x where x.src <> 'hist' and x.id <> all(used) and not exists (select 1 from kea.outbox where kind = 'reading' and ref = x.id::text and done_at is null) loop
        if not first then insert into kea.log (by, action, date, cell, old, reason) values ('Google Sheet', 'sheet-delete', cur.date::text, 'whole row', to_jsonb(cur.vals)::text, 'row removed from the sheet'); logged := true; end if;
        delete from kea.readings where id = cur.id; n := n + 1;
      end loop;
    end if;
    if logged then insert into kea.outbox (kind) values ('log'); end if;
  elsif p_kind = 'hist' then   -- the older register in MWh Data: one row per date
    select array_agg(x order by (x ->> 'hist_row')::int), count(*) into rows_, cnt from (select distinct on (x ->> 'date') x from jsonb_array_elements(coalesce(p_rows, '[]')) x order by x ->> 'date', (x ->> 'hist_row')::int) t(x);
    if cnt > 0 then
      update kea.readings x set hist_row = null from generate_series(1, cnt) g where x.src = 'hist' and x.hist_row = (rows_[g] ->> 'hist_row')::int and x.date <> (rows_[g] ->> 'date')::date;
      update kea.readings x set hist_row = null from generate_series(1, cnt) g where x.src = 'hist' and x.date = (rows_[g] ->> 'date')::date and x.hist_row is distinct from (rows_[g] ->> 'hist_row')::int;
      update kea.readings x set hist_row = (rows_[g] ->> 'hist_row')::int from generate_series(1, cnt) g where x.src = 'hist' and x.date = (rows_[g] ->> 'date')::date and x.hist_row is null;
    end if;
    for i in 1..cnt loop
      r := rows_[i]; v := public.kea_arr_(r -> 'vals'); cur := null;
      select * into cur from kea.readings where src = 'hist' and date = (r ->> 'date')::date limit 1;
      if cur.id is null and exists (select 1 from kea.readings where src <> 'hist' and date = (r ->> 'date')::date) then continue; end if;
      if cur.id is null then insert into kea.readings (date, vals, src, hist_row, updated_by) values ((r ->> 'date')::date, v, 'hist', (r ->> 'hist_row')::int, 'sheet'); n := n + 1;
      elsif not public.kea_same_(cur.vals, v) then update kea.readings set vals = v, updated_at = now(), updated_by = 'sheet' where id = cur.id; n := n + 1; end if;
    end loop;
    select count(*) into have from kea.readings where src = 'hist';
    if p_replace and cnt * 2 >= have then
      delete from kea.readings x where x.src = 'hist' and not exists (select 1 from generate_series(1, cnt) g where (rows_[g] ->> 'date')::date = x.date);
    end if;
  elsif p_kind = 'kv' then
    for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
      insert into kea.kv (key, value) values (r ->> 'key', r -> 'value') on conflict (key) do update set value = excluded.value, updated_at = now(); n := n + 1;
    end loop;
  elsif p_kind = 'maxload' and not first then n := 0;   -- the master holds the register; its Portal_ tab is only a copy
  elsif p_replace and p_kind in ('flags', 'intr', 'settings', 'plan', 'maxload', 'role_over') then
    if not first and p_kind in ('flags', 'intr', 'settings', 'plan') then
      -- a portal change to this list still waiting to be copied: the portal's list stands
      if exists (select 1 from kea.outbox where kind = p_kind and done_at is null) then return jsonb_build_object('ok', true, 'n', 0, 'busy', true); end if;
      have := case p_kind when 'flags' then (select count(*) from kea.flags) when 'intr' then (select count(*) from kea.intr) when 'settings' then (select count(*) from kea.settings) else (select count(*) from kea.plan) end;
      -- a list emptied in one go is a mishap: it is written back to the sheet
      if jsonb_array_length(coalesce(p_rows, '[]')) = 0 and have > 1 then insert into kea.outbox (kind) values (p_kind); return jsonb_build_object('ok', true, 'n', 0, 'restored', true); end if;
      insert into kea.log (by, action, new, reason) values ('Google Sheet', 'sheet-' || p_kind, jsonb_array_length(coalesce(p_rows, '[]')) || ' row(s)', 'changed in the sheet'); insert into kea.outbox (kind) values ('log');
      -- a row typed without an Id gets one, which is written back
      if p_kind in ('intr', 'plan') and exists (select 1 from jsonb_array_elements(p_rows) x where coalesce(x ->> 'Id', '') = '') then insert into kea.outbox (kind) values (p_kind); end if;
    end if;
    if p_kind = 'flags' and not first then   -- open pages hold the flags' ids, so a known flag keeps its id
      for r in select * from jsonb_array_elements(p_rows) loop
        rid := null; select id into rid from kea.flags where id <> all(used) and date = nullif(left(r ->> 'Date', 10), '')::date and channel = r ->> 'Channel' and time between nullif(r ->> 'Time', '')::timestamptz - interval '1 second' and nullif(r ->> 'Time', '')::timestamptz + interval '1 second' order by id limit 1;
        if rid is null then insert into kea.flags (time, by, date, channel, value, chk, reason, status, reviewed_by, reviewed_at) values (coalesce(nullif(r ->> 'Time', '')::timestamptz, now()), r ->> 'User', nullif(left(r ->> 'Date', 10), '')::date, r ->> 'Channel', public.kea_num_(r -> 'Value'), r ->> 'Check', r ->> 'Reason',
          coalesce(nullif(r ->> 'Status', ''), 'Open'), r ->> 'Reviewed by', nullif(r ->> 'Reviewed at', '')::timestamptz) returning id into rid;
        else update kea.flags set by = r ->> 'User', value = public.kea_num_(r -> 'Value'), chk = r ->> 'Check', reason = r ->> 'Reason', status = coalesce(nullif(r ->> 'Status', ''), 'Open'), reviewed_by = r ->> 'Reviewed by', reviewed_at = nullif(r ->> 'Reviewed at', '')::timestamptz where id = rid; end if;
        used := used || rid;
      end loop;
      delete from kea.flags where id <> all(used);
    elsif p_kind = 'flags' then delete from kea.flags where true;
      insert into kea.flags (time, by, date, channel, value, chk, reason, status, reviewed_by, reviewed_at)
        select nullif(x ->> 'Time', '')::timestamptz, x ->> 'User', nullif(left(x ->> 'Date', 10), '')::date, x ->> 'Channel', public.kea_num_(x -> 'Value'), x ->> 'Check', x ->> 'Reason',
          coalesce(nullif(x ->> 'Status', ''), 'Open'), x ->> 'Reviewed by', nullif(x ->> 'Reviewed at', '')::timestamptz from jsonb_array_elements(p_rows) x;
    elsif p_kind = 'intr' then delete from kea.intr where true;
      insert into kea.intr (id, date, bay, type, f, t, hours, relay, ptw, remarks, by, saved_at, plan_id)
        select coalesce(nullif(x ->> 'Id', ''), substr(md5(random()::text), 1, 8)), left(x ->> 'Date', 10)::date, x ->> 'Bay', x ->> 'Type', x ->> 'From', x ->> 'To', public.kea_num_(x -> 'Hours out'),
          x ->> 'Relay / reason', x ->> 'PTW / permit', x ->> 'Remarks', x ->> 'User', nullif(x ->> 'Saved at', '')::timestamptz, x ->> 'Planned id'
        from jsonb_array_elements(p_rows) x where nullif(left(x ->> 'Date', 10), '') ~ '^\d{4}-\d{2}-\d{2}$' on conflict (id) do nothing;
    elsif p_kind = 'settings' then delete from kea.settings where true;
      insert into kea.settings (key, value, note) select distinct on (x ->> 'Key') x ->> 'Key', x ->> 'Value', coalesce(x ->> 'Note', '') from jsonb_array_elements(p_rows) with ordinality t(x, ord) where coalesce(x ->> 'Key', '') <> '' order by x ->> 'Key', ord desc;
    elsif p_kind = 'plan' then delete from kea.plan where true;
      insert into kea.plan (id, bay, f, t, purpose, agency, status, requested_by, approved_by, remarks)
        select coalesce(nullif(x ->> 'Id', ''), substr(md5(random()::text), 1, 8)), x ->> 'Bay', x ->> 'From', x ->> 'To', x ->> 'Purpose', x ->> 'Agency', coalesce(nullif(x ->> 'Status', ''), 'Requested'),
          x ->> 'Requested by', x ->> 'Approved by', x ->> 'Remarks' from jsonb_array_elements(p_rows) x on conflict (id) do nothing;
    elsif p_kind = 'maxload' then delete from kea.maxload where true;
      insert into kea.maxload (el, ym, a, mw, date, time, mvar, kv, avg, by)
        select x ->> 'el', x ->> 'ym', public.kea_num_(x -> 'A'), public.kea_num_(x -> 'MW'), x ->> 'date', x ->> 'time', public.kea_num_(x -> 'MVAr'), public.kea_num_(x -> 'kV'), public.kea_num_(x -> 'avg'), x ->> 'by'
        from jsonb_array_elements(p_rows) x where coalesce(x ->> 'el', '') <> '' on conflict (el, ym) do nothing;
    elsif p_kind = 'role_over' then delete from kea.role_over where true;
      insert into kea.role_over (name, role, active) select x ->> 'name', x ->> 'role', coalesce((x ->> 'active')::boolean, true) from jsonb_array_elements(p_rows) x
        where coalesce(x ->> 'name', '') <> '' and x ->> 'role' in ('Admin', 'Engineer', 'Operator', 'Viewer') on conflict (name) do nothing;
    end if;
    get diagnostics n = row_count;
  else return jsonb_build_object('ok', false, 'error', 'Unknown kind ' || coalesce(p_kind, ''));
  end if;
  insert into kea.kv (key, value) values ('lastIn', to_jsonb(now())) on conflict (key) do update set value = excluded.value, updated_at = now();
  return jsonb_build_object('ok', true, 'n', n);
end $$;

-- ---------- master -> sheet ----------
-- While a change made in the workbook waits for approval, a portal change to another value of that month is written beside it, not over it.
create or replace function public.kea_sync_out(p_key text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare upto bigint;
begin
  if not public.kea_sync_ok_(p_key) then return jsonb_build_object('ok', false, 'error', 'Sync key not accepted.'); end if;
  select max(id) into upto from kea.outbox where done_at is null;
  if upto is null then return jsonb_build_object('ok', true, 'upto', null); end if;
  return jsonb_build_object('ok', true, 'upto', upto,
    'readings', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'sheet_row', r.sheet_row, 'date', r.date, 'ts', r.ts, 'by', r.by, 'vals', to_jsonb(r.vals)))
      from kea.readings r
      where r.src <> 'hist' and r.id::text in (select ref from kea.outbox where done_at is null and kind = 'reading' and id <= upto)), '[]'),
    'kinds', coalesce((select jsonb_agg(distinct kind) from kea.outbox where done_at is null and kind not in ('reading', 'maxcell') and id <= upto), '[]'),
    'maxcells', coalesce((select jsonb_agg(case when m.v is null then jsonb_build_object('el', split_part(o.ref, '|', 1), 'ym', split_part(o.ref, '|', 2), 'del', true)
        else jsonb_build_object('el', m.el, 'ym', m.ym, 'exact', true) || m.v || case when q.act = 'change' then coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(q.new) e where e.value is distinct from q.old -> e.key and m.v -> e.key is not distinct from q.old -> e.key), '{}') else '{}' end end)
      from (select distinct ref from kea.outbox where done_at is null and kind = 'maxcell' and id <= upto) o
      left join lateral (select t.el, t.ym, public.kea_maxjson_(t) v from kea.maxload t where t.el = split_part(o.ref, '|', 1) and t.ym = split_part(o.ref, '|', 2)) m on true
      left join kea.sheetreq q on q.kind = 'max' and q.ref = o.ref and q.status = 'Open'
      where m.v is not null or q.id is null), '[]'),
    'flags', (select coalesce(jsonb_agg(jsonb_build_array(time, by, date, channel, value, chk, reason, status, reviewed_by, reviewed_at) order by id), '[]') from kea.flags),
    'intr', (select coalesce(jsonb_agg(jsonb_build_array(id, date, bay, type, f, t, hours, relay, ptw, remarks, by, saved_at, plan_id) order by date, saved_at), '[]') from kea.intr),
    'settings', (select coalesce(jsonb_agg(jsonb_build_array(key, value, note) order by key), '[]') from kea.settings),
    'plan', (select coalesce(jsonb_agg(jsonb_build_array(id, bay, f, t, purpose, agency, status, requested_by, approved_by, remarks) order by f), '[]') from kea.plan),
    'maxload', (select coalesce(jsonb_agg(jsonb_build_array(el, ym, a, mw, date, time, mvar, kv, avg, by, saved_at) order by el, ym), '[]') from kea.maxload),
    'logFrom', coalesce((select (value #>> '{}')::bigint from kea.kv where key = 'logSent'), 0),
    'log', (select coalesce(jsonb_agg(jsonb_build_array(time, by, action, date, cell, old, new, reason) order by id), '[]') from kea.log where id > coalesce((select (value #>> '{}')::bigint from kea.kv where key = 'logSent'), 0)),
    'logTo', (select max(id) from kea.log));
end $$;
create or replace function public.kea_sync_done(p_key text, p_upto bigint, p_rows jsonb, p_log_to bigint) returns jsonb language plpgsql security definer set search_path to '' as $$
declare r jsonb;
begin
  if not public.kea_sync_ok_(p_key) then return jsonb_build_object('ok', false, 'error', 'Sync key not accepted.'); end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
    update kea.readings set sheet_row = null where sheet_row = (r ->> 'sheet_row')::int and id <> (r ->> 'id')::bigint;
    update kea.readings set sheet_row = (r ->> 'sheet_row')::int where id = (r ->> 'id')::bigint and sheet_row is distinct from (r ->> 'sheet_row')::int;
  end loop;
  update kea.outbox set done_at = now() where done_at is null and id <= p_upto;
  if p_log_to is not null then insert into kea.kv (key, value) values ('logSent', to_jsonb(p_log_to)) on conflict (key) do update set value = excluded.value, updated_at = now(); end if;
  insert into kea.kv (key, value) values ('lastSync', to_jsonb(now())) on conflict (key) do update set value = excluded.value, updated_at = now();
  delete from kea.outbox where done_at < now() - interval '30 days';
  return jsonb_build_object('ok', true);
end $$;

-- ---------- the portal's own saves of the register ----------
create or replace function public.kea_save_maxload(p_session text, p_items jsonb, p_replace boolean default false) returns jsonb language plpgsql security definer set search_path to '' as $$
declare w record; nm text; it jsonb; cur jsonb; v jsonb; k text; e text; y text; n int := 0;
begin
  select * into w from public.kea_w_(p_session); if w.err is not null then return w.err; end if;
  if p_replace and w.role <> 'Admin' then return jsonb_build_object('ok', false, 'error', 'Only the admin can import the whole register.'); end if;
  if not p_replace and w.role = 'Operator' then return jsonb_build_object('ok', false, 'error', 'Engineer or Admin enters the maximum loading.'); end if;
  nm := coalesce(nullif((w.a).name, ''), (w.a).id);
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    e := it ->> 'el'; y := it ->> 'ym'; if coalesce(e, '') = '' or coalesce(y, '') !~ '^\d{4}-\d{2}$' then continue; end if;
    cur := null; select public.kea_maxjson_(t) into cur from kea.maxload t where el = e and ym = y; v := public.kea_maxrow_(it);
    if v is not distinct from cur then continue; end if;
    perform public.kea_maxput_(e, y, v, nm); n := n + 1;
    if not p_replace then for k in select jsonb_object_keys(v) loop if v ->> k is distinct from cur ->> k and coalesce(v ->> k, cur ->> k, '') <> '' then
      insert into kea.log (by, action, date, cell, old, new) values (nm, 'maxload', y, e || ' ' || k, cur ->> k, v ->> k); end if; end loop; end if;
    insert into kea.outbox (kind, ref) values ('maxcell', e || '|' || y);
  end loop;
  if p_replace then insert into kea.log (by, action, new) values (nm, 'maxload-import', n || ' row(s)'); end if;
  if n > 0 then insert into kea.outbox (kind) values ('maxload'), ('log'); end if;
  return jsonb_build_object('ok', true, 'n', n);
end $$;

-- ---------- the admin's decision ----------
drop function if exists public.kea_sheet_decide(text, bigint[], boolean);
/* p_values: { "<request id>": { "A": …, "MW": … } } – values the admin corrected while accepting. */
create or replace function public.kea_sheet_decide(p_session text, p_ids bigint[], p_ok boolean, p_values jsonb default '{}') returns jsonb language plpgsql security definer set search_path to '' as $$
declare w record; nm text; q kea.sheetreq; e text; y text; cur jsonb; v jsonb; fix jsonb; k text; n int := 0; kept int := 0; stay boolean;
begin
  select * into w from public.kea_w_(p_session); if w.err is not null then return w.err; end if;
  if w.role <> 'Admin' then return jsonb_build_object('ok', false, 'error', 'Only the admin approves changes made in the Google Sheet.'); end if;
  nm := coalesce(nullif((w.a).name, ''), (w.a).id);
  for q in select * from kea.sheetreq where id = any(p_ids) and status = 'Open' order by id for update loop
    stay := false; v := null; e := split_part(q.ref, '|', 1); y := split_part(q.ref, '|', 2);
    cur := null; select public.kea_maxjson_(t) into cur from kea.maxload t where el = e and ym = y for update;
    if not p_ok then insert into kea.outbox (kind, ref) values ('maxcell', q.ref);
    else
      fix := coalesce(p_values -> q.id::text, '{}');
      if q.act = 'delete' then
        if cur is not distinct from q.old then delete from kea.maxload where el = e and ym = y; else stay := true; end if;   -- the portal has changed the month since: it stays
      else
        v := coalesce(cur, '{}');
        for k in select jsonb_object_keys(q.new) loop
          if fix ? k then v := v || jsonb_build_object(k, fix -> k);
          elsif q.act = 'new' and cur is null or q.new -> k is distinct from q.old -> k and cur -> k is not distinct from q.old -> k then v := v || jsonb_build_object(k, q.new -> k);
          elsif q.new -> k is distinct from cur -> k and (q.act = 'new' or q.new -> k is distinct from q.old -> k) then stay := true; end if;   -- the portal has changed this value since: the portal's value stays
        end loop;
        v := public.kea_maxrow_(v); perform public.kea_maxput_(e, y, v, 'sheet, approved by ' || nm);
        if v is distinct from q.new then insert into kea.outbox (kind, ref) values ('maxcell', q.ref); end if;
      end if;
      if q.act = 'delete' and stay then insert into kea.outbox (kind, ref) values ('maxcell', q.ref); end if;
      insert into kea.outbox (kind) values ('maxload');
    end if;
    for k in select jsonb_object_keys(coalesce(q.new, q.old)) loop
      if q.new ->> k is distinct from q.old ->> k and coalesce(q.new ->> k, q.old ->> k, '') <> '' or v is not null and v -> k is distinct from q.new -> k then
        insert into kea.log (by, action, date, cell, old, new, reason) values (nm, case when p_ok then 'sheet-accepted' else 'sheet-rejected' end, y, e || ' ' || k, q.old ->> k, case when v is null then q.new ->> k else v ->> k end,
          case when v is not null and v -> k is distinct from q.new -> k then 'typed in the Google Sheet as ' || coalesce(nullif(q.new ->> k, ''), 'blank') || ', corrected on approval' else 'changed in the Google Sheet' end); end if;
    end loop;
    update kea.sheetreq set status = case when p_ok then 'Accepted' else 'Rejected' end, decided_by = nm, decided_at = now(), updated_at = now() where id = q.id;
    n := n + 1; if stay then kept := kept + 1; end if;
  end loop;
  if n > 0 then insert into kea.outbox (kind) values ('log'); end if;
  return jsonb_build_object('ok', true, 'n', n, 'kept', kept);
end $$;

-- ---------- what the portal loads ----------
CREATE OR REPLACE FUNCTION public.kea_data(p_session text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u epm.users; rl text;
begin
  u := public.kea_actor_(p_session);
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'Session expired. Please sign in again.', 'auth', true); end if;
  rl := public.kea_role_(u);
  if exists (select 1 from kea.role_over r where not r.active and (lower(r.name) = lower(u.name) or lower(r.name) = lower(u.id))) then
    return jsonb_build_object('ok', false, 'error', 'This user is disabled in the portal.', 'auth', true); end if;
  return jsonb_build_object('ok', true, 'master', true, 'version', (select k.value #>> '{}' from kea.kv k where k.key = 'version'),
    'user', jsonb_build_object('name', coalesce(nullif(u.name, ''), u.id), 'role', rl, 'id', u.id, 'epmRole', u.role, 'sess', p_session),
    'target', 'Supabase master (backup: Google Sheet)', 'original', '',
    'history', case when exists (select 1 from kea.readings x where x.src = 'hist') then 'MWh Data' else '' end,
    'form', (select k.value from kea.kv k where k.key = 'formInfo'),
    'lastSync', (select k.value from kea.kv k where k.key = 'lastSync'),
    'pending', (select count(*) from kea.outbox o where o.done_at is null),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('row', coalesce(r.sheet_row, 1000000 + r.id), 'id', r.id, 'hist', r.hist_row, 'src', r.src,
        'ts', coalesce(to_char(r.ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), ''), 'by', coalesce(r.by, ''), 'date', r.date, 'vals', to_jsonb(r.vals))
        order by (r.src <> 'hist'), case when r.src = 'hist' then r.date end, r.sheet_row nulls last, r.id) from kea.readings r), '[]'),
    'settings', jsonb_build_object('rows', coalesce((select jsonb_agg(jsonb_build_object('Key', s.key, 'Value', s.value, 'Note', coalesce(s.note, ''))) from kea.settings s), '[]')),
    'interruptions', jsonb_build_object('rows', coalesce((select jsonb_agg(jsonb_build_object('Id', i.id, 'Date', i.date, 'Bay', i.bay, 'Type', i.type, 'From', coalesce(i.f, ''), 'To', coalesce(i.t, ''),
        'Hours out', i.hours, 'Relay / reason', coalesce(i.relay, ''), 'PTW / permit', coalesce(i.ptw, ''), 'Remarks', coalesce(i.remarks, ''), 'User', coalesce(i.by, ''), 'Saved at', i.saved_at, 'Planned id', coalesce(i.plan_id, '')) order by i.date, i.saved_at) from kea.intr i), '[]')),
    'flags', jsonb_build_object('rows', coalesce((select jsonb_agg(jsonb_build_object('_row', g.id, 'Time', g.time, 'User', coalesce(g.by, ''), 'Date', g.date, 'Channel', g.channel, 'Value', g.value,
        'Check', coalesce(g.chk, ''), 'Reason', coalesce(g.reason, ''), 'Status', g.status, 'Reviewed by', coalesce(g.reviewed_by, ''), 'Reviewed at', g.reviewed_at) order by g.id) from kea.flags g), '[]')),
    'plan', jsonb_build_object('rows', coalesce((select jsonb_agg(jsonb_build_object('Id', p.id, 'Bay', p.bay, 'From', coalesce(p.f, ''), 'To', coalesce(p.t, ''), 'Purpose', coalesce(p.purpose, ''),
        'Agency', coalesce(p.agency, ''), 'Status', p.status, 'Requested by', coalesce(p.requested_by, ''), 'Approved by', coalesce(p.approved_by, ''), 'Remarks', coalesce(p.remarks, '')) order by p.f) from kea.plan p), '[]')),
    'maxload', coalesce((select jsonb_agg(jsonb_build_object('el', m.el, 'ym', m.ym, 'A', m.a, 'MW', m.mw, 'date', coalesce(m.date, ''), 'time', coalesce(m.time, ''), 'MVAr', m.mvar, 'kV', m.kv, 'avg', m.avg, 'by', coalesce(m.by, ''))) from kea.maxload m), '[]'),
    'maxsheet', '[]'::jsonb,   -- the register is kea.maxload; the workbook's last copy (kea.maxsheet) stays in the database
    'sheetReq', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'ref', q.ref, 'act', q.act, 'label', q.label, 'old', q.old, 'new', q.new, 'seen', q.seen_at) order by q.id) from kea.sheetreq q where q.status = 'Open'), '[]'),
    'maxInfo', (select k.value from kea.kv k where k.key = 'maxInfo'));
end; $function$;

-- ---------- who may call what ----------
revoke all on function public.kea_maxrow_(jsonb), public.kea_maxjson_(kea.maxload), public.kea_maxput_(text, text, jsonb, text), public.kea_same_(float8[], float8[]), public.kea_arr_(jsonb),
  public.kea_req_(text, text, text, text, jsonb, jsonb), public.kea_settle_(text, text) from public, anon, authenticated;
grant execute on function public.kea_sync_in(text, text, jsonb, boolean), public.kea_sheet_decide(text, bigint[], boolean, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
