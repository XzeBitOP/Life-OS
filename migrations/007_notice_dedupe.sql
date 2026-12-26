alter table notifications add column if not exists dedupe_key text;

update notifications
set dedupe_key = case
  when commitment_id is not null then 'commitment:' || commitment_id::text || ':' || local_date::text || ':' || level::text
  else 'notice:' || id::text
end
where dedupe_key is null;

create unique index if not exists notifications_dedupe_uidx
  on notifications (dedupe_key)
  where dedupe_key is not null;

delete from push_subscriptions older
using push_subscriptions newer
where older.endpoint = newer.endpoint
  and (
    older.created_at < newer.created_at
    or (older.created_at = newer.created_at and older.id::text < newer.id::text)
  );

update notifications
set
  sent_at = coalesce(sent_at, now()),
  acknowledged_at = coalesce(acknowledged_at, now())
where acknowledged_at is null
  and (
    scheduled_for < now() - interval '1 hour'
    or (sent_at is not null and sent_at < now() - interval '1 hour')
  );
