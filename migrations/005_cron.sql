create table if not exists cron_state (
  id integer primary key check (id = 1),
  last_success_at timestamptz,
  last_started_at timestamptz
);

insert into cron_state (id) values (1) on conflict (id) do nothing;
