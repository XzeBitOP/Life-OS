create table if not exists exercise_targets (
  exercise_id uuid primary key references exercises(id),
  target_sets integer not null default 3,
  target_reps integer not null default 8,
  target_weight_kg numeric(6,2) not null default 20,
  updated_at timestamptz not null default now()
);

create table if not exists progression_suggestions (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  area text not null,
  subject text not null,
  action text not null,
  current_value text not null,
  proposed_value text not null,
  reason text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create index if not exists progression_week_idx on progression_suggestions (week_start, status);

create table if not exists progression_history (
  id uuid primary key default gen_random_uuid(),
  suggestion_id uuid references progression_suggestions(id),
  area text not null,
  subject text not null,
  previous_value text not null,
  new_value text not null,
  accepted boolean not null,
  created_at timestamptz not null default now()
);

create table if not exists cardio_logs (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  steps integer,
  minutes integer,
  notes text not null default '',
  created_at timestamptz not null default now()
);
