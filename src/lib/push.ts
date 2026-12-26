import { createRequire } from "node:module";
import { query } from "./db";

const require = createRequire(import.meta.url);
const webpush = require("web-push") as typeof import("web-push");

function vapidReady() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:lifeos@localhost";
  if (!publicKey || !privateKey) return null;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return publicKey;
}

export function vapidPublicKey() {
  return vapidReady();
}

export async function saveSubscription(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string;
}) {
  await query(
    `insert into push_subscriptions (endpoint, p256dh, auth, user_agent)
     values ($1,$2,$3,$4)
     on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
    [input.endpoint, input.p256dh, input.auth, input.userAgent],
  );
}

export async function removeSubscription(endpoint: string) {
  await query("delete from push_subscriptions where endpoint = $1", [endpoint]);
}

export async function sendPush(payload: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}) {
  if (!vapidReady()) return { sent: 0, failed: 0, reason: "vapid_missing" };
  const rows = await query<{ id: string; endpoint: string; p256dh: string; auth: string }>(
    `select distinct on (endpoint) id, endpoint, p256dh, auth
     from push_subscriptions
     order by endpoint, created_at desc`,
  );
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify({
          title: payload.title,
          body: payload.body,
          url: payload.url || "/",
          tag: payload.tag || "life-os",
          icon: "/icons/icon-192.png",
          badge: "/icons/icon-192.png",
        }),
      );
      sent += 1;
      await query("update push_subscriptions set last_success_at = now() where id = $1", [row.id]);
    } catch (error) {
      failed += 1;
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await query("delete from push_subscriptions where id = $1", [row.id]);
      }
    }
  }
  return { sent, failed, reason: rows.length === 0 ? "no_subscriptions" : "ok" };
}
