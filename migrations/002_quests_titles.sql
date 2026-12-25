alter table craving_logs add column if not exists resisted boolean;
alter table craving_logs add column if not exists note text not null default '';
alter table craving_logs add column if not exists breathing_completed boolean not null default false;
alter table craving_logs add column if not exists xp_awarded integer not null default 0;

alter table profile add column if not exists equipped_title text;

create table if not exists daily_quest_days (
  local_date date primary key,
  status text not null default 'open',
  deadline_at timestamptz,
  rest_day boolean not null default false,
  rest_reason text not null default '',
  recovery_title text not null default '',
  recovery_done boolean not null default false,
  penalty_started_at timestamptz,
  penalty_cleared_at timestamptz,
  morning_sent boolean not null default false,
  reminder_sent boolean not null default false,
  penalty_notified boolean not null default false,
  clear_notified boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists titles (
  key text primary key,
  name text not null,
  rule text not null,
  unlocked_at timestamptz,
  announced_at timestamptz
);

create table if not exists system_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  local_date date not null,
  title text not null,
  body text not null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (kind, local_date)
);
