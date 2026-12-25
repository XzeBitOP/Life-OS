-- LIFE OS schema. Single owner. UTC timestamps. Additive only.

create table if not exists schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists profile (
  id integer primary key default 1 check (id = 1),
  name text not null default 'Kenil',
  display_name text not null default 'Dr. Kenil Shah',
  job text not null default 'ICU Physician',
  timezone text not null default 'Asia/Kolkata',
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists commitments (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  category text not null,
  schedule_kind text not null default 'daily',
  weekdays integer[] not null default '{0,1,2,3,4,5,6}',
  target_minutes integer,
  minimum_minutes integer,
  completion_criteria text not null default '',
  xp_reward integer not null default 10,
  money_reward_paise integer not null default 0,
  priority integer not null default 3,
  reminder_offsets integer[] not null default '{0,120,300,720}',
  grace_minutes integer not null default 0,
  minimum_version text,
  active boolean not null default true,
  reward_rule text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists commitment_logs (
  id uuid primary key default gen_random_uuid(),
  commitment_id uuid not null references commitments(id),
  local_date date not null,
  status text not null default 'pending',
  minutes integer,
  notes text not null default '',
  evidence text not null default '',
  postpone_count integer not null default 0,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (commitment_id, local_date)
);

create table if not exists commitment_audit (
  id uuid primary key default gen_random_uuid(),
  log_id uuid not null references commitment_logs(id),
  previous_status text,
  new_status text not null,
  previous_notes text,
  new_notes text,
  reason text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists shifts (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  shift_type text not null default 'off',
  start_at timestamptz,
  end_at timestamptz,
  reached_home_at timestamptz,
  critical_interruption boolean not null default false,
  extended_duty boolean not null default false,
  sleep_minutes integer,
  fatigue integer,
  available_minutes integer,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shifts_local_date_idx on shifts (local_date);

create table if not exists earning_rules (
  key text primary key,
  label text not null,
  amount_paise integer not null,
  xp integer not null default 0,
  daily_once boolean not null default true,
  active boolean not null default true
);

create table if not exists ledger (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('earn', 'spend', 'rollover', 'adjust')),
  amount_paise integer not null check (amount_paise >= 0),
  category text not null default '',
  description text not null,
  source_type text,
  source_id text,
  local_date date not null,
  month_key text not null,
  essential boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists ledger_earn_source_uidx
  on ledger (source_type, source_id)
  where kind = 'earn' and source_type is not null and source_id is not null;

create index if not exists ledger_month_idx on ledger (month_key, created_at);

create table if not exists missions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  criteria text not null,
  xp integer not null default 20,
  money_paise integer not null default 0,
  deadline date,
  requires_approval boolean not null default false,
  status text not null default 'open',
  notes text not null default '',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists exercises (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null,
  unique (name, category)
);

create table if not exists workouts (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  kind text not null default 'planned',
  title text not null default 'Training',
  duration_minutes integer,
  recovery_notes text not null default '',
  pain_or_illness boolean not null default false,
  completed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists workout_sets (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references workouts(id) on delete cascade,
  exercise_id uuid not null references exercises(id),
  set_index integer not null,
  reps integer not null,
  weight_kg numeric(6,2) not null default 0,
  rest_seconds integer,
  created_at timestamptz not null default now()
);

create table if not exists body_measurements (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  weight_kg numeric(5,2),
  waist_cm numeric(5,2),
  chest_cm numeric(5,2),
  arms_cm numeric(5,2),
  thighs_cm numeric(5,2),
  body_fat_pct numeric(4,1),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists progress_photos (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  mime text not null,
  bytes bytea not null,
  caption text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists smoking_logs (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  cigarettes integer not null default 0,
  first_cigarette_at timestamptz,
  nrt_used boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique (local_date)
);

create table if not exists craving_logs (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'smoking',
  trigger text not null default '',
  intensity integer not null,
  last_cigarette_at timestamptz,
  emotion text not null default '',
  nrt_available boolean,
  intervention text not null default '',
  outcome text not null default 'open',
  follow_up text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists nrt_plan (
  id integer primary key default 1 check (id = 1),
  stage integer not null default 1,
  product text not null default '',
  clinician_notes text not null default '',
  dependence_notes text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists nrt_logs (
  id uuid primary key default gen_random_uuid(),
  product text not null,
  dose_note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists caffeine_logs (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  kind text not null default 'energy_drink',
  brand text not null default '',
  serving text not null default '',
  caffeine_mg integer,
  consumed_at timestamptz not null default now(),
  trigger text not null default '',
  craving integer,
  money_paise integer not null default 0,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists study_topics (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  topic text not null,
  status text not null default 'active',
  revision_date date,
  created_at timestamptz not null default now()
);

create table if not exists study_sessions (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  topic_id uuid references study_topics(id),
  subject text not null default '',
  topic text not null default '',
  minutes integer not null,
  notes text not null default '',
  active_recall boolean not null default false,
  quiz_score integer,
  quality integer,
  completed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists content_items (
  id uuid primary key default gen_random_uuid(),
  topic text not null,
  platform text not null default '',
  stage text not null default 'IDEA',
  script text not null default '',
  hook text not null default '',
  recording_date date,
  publication_date date,
  link text not null default '',
  metrics text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists sadhana_logs (
  id uuid primary key default gen_random_uuid(),
  local_date date not null unique,
  minutes integer not null default 0,
  completed boolean not null default false,
  minimum_only boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists speaking_sessions (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  minutes integer not null default 0,
  transcript text not null default '',
  feedback text not null default '',
  pace_note text not null default '',
  filler_count integer,
  created_at timestamptz not null default now()
);

create table if not exists social_missions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  detail text not null default '',
  level integer not null default 1,
  status text not null default 'open',
  reflection text not null default '',
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists social_notes (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists xp_events (
  id uuid primary key default gen_random_uuid(),
  amount integer not null,
  reason text not null,
  source_type text,
  source_id text,
  local_date date not null,
  created_at timestamptz not null default now()
);

create unique index if not exists xp_source_uidx
  on xp_events (source_type, source_id)
  where source_type is not null and source_id is not null;

create table if not exists ai_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'coach',
  created_at timestamptz not null default now()
);

create table if not exists ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references ai_conversations(id) on delete cascade,
  role text not null,
  content text not null,
  model text,
  created_at timestamptz not null default now()
);

create table if not exists ai_memory (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists ai_logs (
  id uuid primary key default gen_random_uuid(),
  purpose text not null,
  provider text not null,
  model text not null,
  latency_ms integer,
  failure_type text,
  prompt_tokens integer,
  completion_tokens integer,
  ok boolean not null,
  created_at timestamptz not null default now()
);

create table if not exists weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  week_start date not null unique,
  report jsonb not null,
  model text,
  created_at timestamptz not null default now()
);

create table if not exists monthly_reviews (
  id uuid primary key default gen_random_uuid(),
  month_key text not null unique,
  report jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  commitment_id uuid references commitments(id),
  local_date date not null,
  level integer not null,
  title text not null,
  body text not null,
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  acknowledged_at timestamptz,
  snoozed_until timestamptz,
  channel text not null default 'in_app',
  created_at timestamptz not null default now()
);

create unique index if not exists notifications_once_uidx
  on notifications (commitment_id, local_date, level)
  where commitment_id is not null;

create table if not exists notification_logs (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid references notifications(id),
  event text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists login_attempts (
  id uuid primary key default gen_random_uuid(),
  ip text not null,
  ok boolean not null,
  created_at timestamptz not null default now()
);
