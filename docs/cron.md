# Cron and reminders

LIFE OS sends reminders from `GET` or `POST /api/cron`. The route requires `CRON_SECRET`.

Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. An external scheduler can call the same route more often with that header, or with `x-cron-secret: $CRON_SECRET`.

## Hobby plan schedule

The Vercel Hobby plan allows up to 100 cron jobs per project. Each job may run at most once per day. An expression that would run more than once a day, such as `*/15 * * * *` or `0 * * * *`, fails deployment.

`vercel.json` therefore defines 24 separate daily jobs, all targeting `/api/cron`:

- `0 0 * * *`
- `0 1 * * *`
- through
- `0 23 * * *`

Vercel cron times are UTC. On Hobby, a job scheduled for `0 1 * * *` may start anywhere from 01:00 to 01:59 UTC.

Pro and Enterprise plans can run a cron every minute. The 24 daily jobs still work on those plans. An external scheduler can also call `/api/cron` more often.

## What each run does

Because a Hobby invocation can land anywhere in its UTC hour, each run catches up work that is already due:

1. It looks back to the local date of the last successful run, up to 7 days.
2. For each of those dates it creates the day's commitment logs, schedules reminder levels that are not already stored, and evaluates the daily quest.
3. It sends unsent reminders, escalations, daily-quest notices, penalty transitions, and the weekly report only when they became due within the last hour.
4. A reminder older than one hour is marked dropped and is not sent late.
5. Unique dedupe keys stop a second send: each commitment reminder is unique per commitment, date, and level, and each system event is unique per kind and date. A sent marker is stored before the push goes out.
6. One cron run sends at most one combined push. Quiet hours and sleep blocks hold a still-fresh notice. A notice that ages past one hour during quiet hours is dropped instead of bursting later. Craving SOS and other critical titles still send.
7. The Sunday weekly report is due from Sunday in the profile timezone. If that Sunday was missed, a later run still generates and announces it once.
8. Opening the app reads the notice inbox. It does not call `/api/cron` and does not send push.

The first successful run with no previous timestamp looks back one local day.

## Build migration

`npm run build` runs `next build` and then `node scripts/migrate.mjs`. If `DATABASE_URL` is unset, the migration script logs `migrate: DATABASE_URL is not set, skipping` and exits 0, so the first deploy can finish before Postgres is attached. After `DATABASE_URL` is set, the next build applies pending files in `migrations/`. The app also applies pending migrations on the first query.
