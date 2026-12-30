-- Alumnx AI Assistant - Migration 004: Serverless rate_limits table and atomic upsert

create table if not exists rate_limits (
  device_id text not null,
  route text not null,
  window_start timestamptz not null,
  count integer not null default 1,
  primary key (device_id, route, window_start)
);

create index if not exists idx_rate_limits_window_start on rate_limits (window_start);

create or replace function increment_rate_limit(
  p_device_id text,
  p_route text,
  p_window_seconds integer,
  p_max_count integer
)
returns table (
  allowed boolean,
  retry_after_sec integer
)
language plpgsql
as $$
declare
  v_now timestamptz := now();
  v_epoch bigint := floor(extract(epoch from v_now))::bigint;
  v_win_start_epoch bigint := (v_epoch / p_window_seconds) * p_window_seconds;
  v_win_start timestamptz := to_timestamp(v_win_start_epoch);
  v_new_count integer;
  v_retry integer := greatest(1, ((v_win_start_epoch + p_window_seconds) - v_epoch)::integer);
begin
  insert into rate_limits (device_id, route, window_start, count)
  values (p_device_id, p_route, v_win_start, 1)
  on conflict (device_id, route, window_start)
  do update set count = rate_limits.count + 1
  returning rate_limits.count into v_new_count;

  if v_new_count > p_max_count then
    return query select false, v_retry;
  else
    return query select true, 0;
  end if;
end;
$$;
