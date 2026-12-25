alter table exercises add column if not exists equipment text[] not null default '{}';
alter table exercises add column if not exists locations text[] not null default '{gym}';

alter table shifts add column if not exists sleep_kind text not null default '';
alter table shifts add column if not exists sleep_started_at timestamptz;

create table if not exists equipment (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  location text not null,
  confirmed boolean not null default false,
  notes text not null default '',
  unique (name, location)
);

create table if not exists schedule_overrides (
  local_date date primary key,
  note text not null default '',
  quest_deadline text,
  gym_start text,
  gym_end text,
  gym_cancelled boolean not null default false,
  swapped_to_tube boolean not null default false,
  updated_at timestamptz not null default now()
);
