# LIFE OS

Single-user discipline, transformation, and accountability system for Dr. Kenil Shah. The interface follows an original system-window style: dark navy panels, cyan brackets, STATUS, and NOTIFICATION dialogs. It does not use copied anime assets.

This is a self-enforced ledger. It does not move bank money or block payments.

## What it does

- Passcode login for one user
- Onboarding with the starting goals, all editable later
- Daily quests with audit history
- Earn-and-spend ledger with a monthly cap, duplicate-reward protection, and no negative non-essential spending
- Shift logging that never imposes a fixed sleep schedule
- Fitness, smoking cessation, energy-drink tracking, study, content pipeline, Sadhana, and social practice
- AI coach through OpenRouter, with a local fallback when the key is missing or both models fail
- Installable PWA, in-app notification popups with a synthesised chime, and Web Push
- Cron endpoint that sends due reminders and escalations
- Weekly schedule in IST: gym slots, a 06:00 tube workout, hospital time that stays usable for quests, a 23:00 quest deadline, and quiet hours about 23:30–06:00
- Weekly progression: if a target was met across the week, the report can suggest one step up. You accept or decline. Auto-accept is off for every area. Sadhana is never suggested or raised by the system.

## Local setup

1. Copy `.env.example` to `.env.local`.
2. Set `APP_PASSCODE` and `SESSION_SECRET`.
3. Leave `DATABASE_URL` empty to use the local PGlite database in `.pglite/`.
4. Optional: generate VAPID keys with `npx web-push generate-vapid-keys` and set the VAPID variables.
5. Optional: set `OPENROUTER_API_KEY` for live coaching.

```bash
npm install
npm run icons
npm test
npm run dev
```

Open `http://localhost:3000`. The first visit creates the schema and seed data.

Production build:

```bash
npm run build
npm start
```

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres URL. Required on Vercel. |
| `DATABASE_URL_UNPOOLED` | Optional direct URL for migrations. |
| `APP_PASSCODE` | Login passcode. |
| `APP_PASSCODE_HASH` | Alternative scrypt hash, `scrypt$salt$hex`. |
| `SESSION_SECRET` | Session cookie signing secret. |
| `CRON_SECRET` | Shared secret for `/api/cron`. |
| `VAPID_PUBLIC_KEY` | Web Push public key. |
| `VAPID_PRIVATE_KEY` | Web Push private key. |
| `VAPID_SUBJECT` | `mailto:` contact for VAPID. |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Optional copy of the public key. |
| `OPENROUTER_API_KEY` | OpenRouter key. |
| `OPENROUTER_BASE_URL` | Defaults to `https://openrouter.ai/api/v1`. |
| `PRIMARY_MODEL` | Defaults to `google/gemma-4-31b-it:free`. |
| `FALLBACK_MODEL` | Defaults to `nvidia/nemotron-3.5-super-vl:free`. |
| `APP_URL` | Optional referer sent to OpenRouter. |

## Vercel

1. Import the repository.
2. Add every variable from `.env.example`.
3. Attach a Neon or other Postgres database and set `DATABASE_URL`.
4. Deploy. The build runs `next build` and then `node scripts/migrate.mjs`.
5. Cron is defined in `vercel.json` as `*/15 * * * *` against `/api/cron`. Vercel sends `Authorization: Bearer $CRON_SECRET`.

Hobby plans may only allow a daily cron. If the project is on Hobby, change the schedule to a once-daily expression or use a plan that allows every 15 minutes. Reminder accuracy depends on that schedule.

## Phone notifications

1. Deploy over HTTPS.
2. On Android Chrome, install the app or stay in the browser, then use Settings → Enable notifications.
3. On iPhone, iOS 16.4 or later: Share → Add to Home Screen, open the icon, then Enable notifications. Safari will not grant push permission to a normal tab.
4. Use Send test notification.

When the app is open, a due reminder appears as a system NOTIFICATION dialog and plays the chime, unless muted. When the app is closed, the operating system shows the push notification. Custom notification sounds are not available on every platform; the chime is guaranteed inside the app.

## Tests

```bash
npm test
```

The unit tests cover the earning cap, spending rules, quiet hours, emergency reminder suppression, smoke-free streaks, and levelling.
