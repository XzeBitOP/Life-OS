create table if not exists cigarette_events (
  id uuid primary key default gen_random_uuid(),
  smoked_at timestamptz not null default now(),
  local_date date not null,
  source text not null default 'tap',
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists cigarette_events_day_idx
  on cigarette_events (local_date, smoked_at desc);

alter table smoking_logs add column if not exists target integer;

update smoking_logs
set target = coalesce(
  target,
  (select coalesce((value->>'smokingDailyTarget')::int, 20) from settings where key = 'app'),
  20
)
where target is null;

insert into cigarette_events (smoked_at, local_date, source, note)
select
  coalesce(
    smoking_logs.first_cigarette_at,
    ((smoking_logs.local_date::timestamp + interval '12 hours') at time zone 'Asia/Kolkata')
  ) + ((series.n - 1) * interval '1 minute'),
  smoking_logs.local_date,
  'migrated',
  'Migrated from the previous daily cigarette total'
from smoking_logs
cross join generate_series(1, smoking_logs.cigarettes) as series(n)
where smoking_logs.cigarettes > 0
  and not exists (
    select 1 from cigarette_events
    where cigarette_events.local_date = smoking_logs.local_date
      and cigarette_events.source = 'migrated'
  );

update commitments
set
  name = 'Cigarettes at or under target',
  description = 'Log each cigarette with +1. The day counts when the total stays at or under the taper target.',
  completion_criteria = 'Today''s cigarette count is at or under the taper target.'
where slug = 'smoke_check';
