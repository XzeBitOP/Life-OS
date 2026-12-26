import { NextResponse } from "next/server";
import { aiHealth } from "@/lib/ai";
import {
  clearSessionCookie,
  createSessionToken,
  passcodeConfigured,
  requireAuth,
  sessionCookie,
  verifyPasscode,
} from "@/lib/auth";
import { ensureDb, query } from "@/lib/db";
import {
  addMission,
  analyticsView,
  closeDayChecks,
  coachAsk,
  coachHistory,
  completeMission,
  completeOnboarding,
  completeSocial,
  contentView,
  conversationReply,
  cravingFollowUp,
  cravingSos,
  logBreathingCraving,
  reviewHistory,
  dashboard,
  economyView,
  energyView,
  ensureDay,
  exportData,
  fitnessView,
  getPhoto,
  historyAudit,
  listShifts,
  logCaffeine,
  logNrt,
  logSadhana,
  logSmoking,
  markWeeklyReviewed,
  moveContent,
  resetSettingsOnly,
  sadhanaView,
  saveContent,
  saveMeasurement,
  saveNrtPlan,
  savePhoto,
  saveShift,
  saveSocialNote,
  saveSpeaking,
  saveStudySession,
  saveTopic,
  saveWorkout,
  setCommitmentStatus,
  settingsView,
  smokingView,
  socialView,
  spend,
  studyAid,
  studyView,
  todayCommitments,
  updateSettings,
  weeklyReview,
} from "@/lib/domain";
import { fail, ok, readJson } from "@/lib/http";
import { acknowledge, acknowledgeAll, noticeInbox, queueTestNotification } from "@/lib/notify";
import { runCron } from "@/lib/cron";
import { removeSubscription, saveSubscription, sendPush, vapidPublicKey } from "@/lib/push";
import { getProfile } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ slug: string[] }> };

async function handle(request: Request, slug: string[]) {
  const path = slug.join("/");
  const method = request.method;

  if (path === "health" && method === "GET") {
    await ensureDb();
    return ok({ ok: true });
  }

  if (path === "auth/login" && method === "POST") {
    await ensureDb();
    if (!passcodeConfigured()) {
      throw Object.assign(new Error("APP_PASSCODE or APP_PASSCODE_HASH is not set."), { status: 503 });
    }
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const recent = await query<{ count: string }>(
      "select count(*)::text as count from login_attempts where ip=$1 and ok=false and created_at > now() - interval '15 minutes'",
      [ip],
    );
    if (Number(recent[0]?.count ?? 0) >= 8) {
      throw Object.assign(new Error("Too many attempts. Wait 15 minutes."), { status: 429 });
    }
    const body = await readJson<{ passcode?: string }>(request);
    const valid = verifyPasscode(body.passcode ?? "");
    await query("insert into login_attempts (ip, ok) values ($1,$2)", [ip, valid]);
    if (!valid) throw Object.assign(new Error("Passcode rejected."), { status: 401 });
    const response = ok({ ok: true });
    response.cookies.set(sessionCookie(await createSessionToken()));
    return response;
  }

  if (path === "cron" && (method === "GET" || method === "POST")) {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret) throw Object.assign(new Error("CRON_SECRET is not set."), { status: 503 });
    const header = request.headers.get("authorization") || "";
    const alt = request.headers.get("x-cron-secret") || "";
    if (header !== `Bearer ${secret}` && alt !== secret) {
      throw Object.assign(new Error("Unauthorized"), { status: 401 });
    }
    await ensureDb();
    return ok(await runCron());
  }

  if (path === "push/vapid" && method === "GET") {
    return ok({ publicKey: vapidPublicKey() });
  }

  await requireAuth();
  await ensureDb();

  if (path === "auth/logout" && method === "POST") {
    const response = ok({ ok: true });
    response.cookies.set(clearSessionCookie());
    return response;
  }

  if (path === "me" && method === "GET") {
    const profile = await getProfile();
    return ok({ profile });
  }

  if (path === "dashboard" && method === "GET") return ok(await dashboard());
  if (path === "onboarding" && method === "POST") return ok(await completeOnboarding(await readJson(request)));
  if (path === "commitments" && method === "GET") return ok(await todayCommitments());
  if (path === "commitments/status" && method === "POST") return ok(await setCommitmentStatus(await readJson(request)));
  if (path === "commitments/audit" && method === "GET") {
    const id = new URL(request.url).searchParams.get("logId") || "";
    return ok({ audit: await historyAudit(id) });
  }
  if (path === "day/close" && method === "POST") return ok(await closeDayChecks());
  if (path === "shifts" && method === "GET") return ok({ shifts: await listShifts() });
  if (path === "shifts" && method === "POST") return ok(await saveShift(await readJson(request)));
  if (path === "economy" && method === "GET") return ok(await economyView());
  if (path === "economy/spend" && method === "POST") return ok(await spend(await readJson(request)));
  if (path === "economy/mission" && method === "POST") {
    await addMission(await readJson(request));
    return ok(await economyView());
  }
  if (path === "economy/mission/complete" && method === "POST") {
    const body = await readJson<{ id: string; approved?: boolean }>(request);
    return ok(await completeMission(body.id, Boolean(body.approved)));
  }
  if (path === "fitness" && method === "GET") return ok(await fitnessView());
  if (path === "fitness/workout" && method === "POST") return ok(await saveWorkout(await readJson(request)));
  if (path === "fitness/history" && method === "GET") {
    const { exerciseHistory } = await import("@/lib/progression");
    const exerciseId = new URL(request.url).searchParams.get("exerciseId") || "";
    return ok({ sets: await exerciseHistory(exerciseId) });
  }
  if (path === "fitness/split" && method === "POST") {
    const { saveSplit } = await import("@/lib/progression");
    const body = await readJson<{ split: Array<{ key: string; label: string; groups: string[] }> }>(request);
    return ok(await saveSplit(body.split));
  }
  if (path === "fitness/cardio" && method === "POST") {
    const { saveCardio } = await import("@/lib/progression");
    await saveCardio(await readJson(request));
    return ok(await fitnessView());
  }
  if (path === "progression" && method === "GET") {
    const { listProgression } = await import("@/lib/progression");
    return ok(await listProgression());
  }
  if (path === "progression/pending" && method === "GET") {
    const { pendingProgression } = await import("@/lib/progression");
    return ok({ items: await pendingProgression() });
  }
  if (path === "progression/decide" && method === "POST") {
    const { decideProgression } = await import("@/lib/progression");
    const body = await readJson<{ id: string; accept: boolean }>(request);
    return ok(await decideProgression(body.id, Boolean(body.accept)));
  }
  if (path === "fitness/measurement" && method === "POST") {
    await saveMeasurement(await readJson(request));
    return ok(await fitnessView());
  }
  if (path === "fitness/photo" && method === "POST") {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw Object.assign(new Error("Choose a photo."), { status: 400 });
    const bytes = Buffer.from(await file.arrayBuffer());
    return ok(await savePhoto(file.type, bytes, String(form.get("caption") || "")));
  }
  if (path.startsWith("photos/") && method === "GET") {
    const photo = await getPhoto(path.slice("photos/".length));
    if (!photo) throw Object.assign(new Error("Photo not found."), { status: 404 });
    return new NextResponse(new Uint8Array(photo.bytes), { headers: { "Content-Type": photo.mime, "Cache-Control": "private, max-age=3600" } });
  }
  if (path === "smoking" && method === "GET") return ok(await smokingView());
  if (path === "smoking/log" && method === "POST") return ok(await logSmoking());
  if (path === "smoking/tap" && method === "POST") {
    const body = await readJson<{ note?: string }>(request);
    const { tapCigarette } = await import("@/lib/cigarettes");
    return ok(await tapCigarette(body.note || ""));
  }
  if (path === "smoking/undo" && method === "POST") {
    const { undoLastCigarette } = await import("@/lib/cigarettes");
    return ok(await undoLastCigarette());
  }
  if (path === "smoking/delete" && method === "POST") {
    const body = await readJson<{ id: string }>(request);
    const { deleteCigarette } = await import("@/lib/cigarettes");
    return ok(await deleteCigarette(body.id));
  }
  if (path === "smoking/backfill" && method === "POST") {
    const body = await readJson<{ count: number }>(request);
    const { backfillCigarettes } = await import("@/lib/cigarettes");
    return ok(await backfillCigarettes(Number(body.count)));
  }
  if (path === "smoking/nrt" && method === "POST") {
    await saveNrtPlan(await readJson(request));
    return ok(await smokingView());
  }
  if (path === "smoking/nrt-log" && method === "POST") {
    const body = await readJson<{ product: string; doseNote: string }>(request);
    await logNrt(body.product, body.doseNote);
    return ok(await smokingView());
  }
  if (path === "smoking/sos" && method === "POST") return ok(await cravingSos(await readJson(request)));
  if (path === "sos" && method === "POST") return ok(await logBreathingCraving(await readJson(request)));
  if (path === "daily-quest" && method === "GET") {
    const { evaluateDailyQuest } = await import("@/lib/daily-quest");
    return ok(await evaluateDailyQuest());
  }
  if (path === "daily-quest/rest" && method === "POST") {
    const { useRestDay } = await import("@/lib/daily-quest");
    const body = await readJson<{ reason?: string }>(request);
    return ok(await useRestDay(body.reason || "Recovery"));
  }
  if (path === "daily-quest/recovery" && method === "POST") {
    const { completeRecovery } = await import("@/lib/daily-quest");
    const body = await readJson<{ note?: string }>(request);
    return ok(await completeRecovery(body.note || ""));
  }
  if (path === "titles" && method === "GET") {
    const { titleState } = await import("@/lib/titles");
    return ok(await titleState());
  }
  if (path === "titles/equip" && method === "POST") {
    const { equipTitle } = await import("@/lib/titles");
    const body = await readJson<{ key: string }>(request);
    return ok(await equipTitle(body.key));
  }
  if (path === "titles/announce" && method === "POST") {
    const { announceTitles } = await import("@/lib/titles");
    return ok({ titles: await announceTitles() });
  }
  if (path === "review/history" && method === "GET") return ok({ reports: await reviewHistory() });
  if (path === "schedule" && method === "GET") {
    const { scheduleView } = await import("@/lib/schedule");
    return ok(await scheduleView());
  }
  if (path === "schedule/override" && method === "POST") {
    const { saveOverride } = await import("@/lib/schedule");
    return ok(await saveOverride(await readJson(request)));
  }
  if (path === "schedule/swap" && method === "POST") {
    const { swapGymToTube } = await import("@/lib/schedule");
    const body = await readJson<{ localDate?: string }>(request);
    await swapGymToTube(body.localDate);
    const { scheduleView } = await import("@/lib/schedule");
    return ok(await scheduleView());
  }
  if (path === "schedule/template" && method === "POST") {
    const { saveWeeklyTemplate } = await import("@/lib/schedule");
    const body = await readJson<{ days: import("@/lib/schedule").DayPlan[] }>(request);
    return ok(await saveWeeklyTemplate(body.days));
  }
  if (path === "schedule/equipment" && method === "POST") {
    const { saveEquipment } = await import("@/lib/schedule");
    const body = await readJson<{ items: Array<{ id?: string; name: string; location: string; confirmed?: boolean; notes?: string }> }>(request);
    return ok(await saveEquipment(body.items || []));
  }
  if (path === "schedule/sleep" && method === "POST") {
    const body = await readJson<{ start: string; end: string; days: number[] }>(request);
    const { saveSettings } = await import("@/lib/settings");
    await saveSettings({
      postNightSleepStart: body.start,
      postNightSleepEnd: body.end,
      postNightSleepDays: body.days,
    });
    const { scheduleView } = await import("@/lib/schedule");
    return ok(await scheduleView());
  }
  if (path === "smoking/follow-up" && method === "POST") {
    const body = await readJson<{ id: string; outcome: string; followUp: string }>(request);
    await cravingFollowUp(body.id, body.outcome, body.followUp);
    return ok({ ok: true });
  }
  if (path === "energy" && method === "GET") return ok(await energyView());
  if (path === "energy/log" && method === "POST") return ok(await logCaffeine(await readJson(request)));
  if (path === "study" && method === "GET") return ok(await studyView());
  if (path === "study/topic" && method === "POST") {
    const body = await readJson<{ subject: string; topic: string }>(request);
    await saveTopic(body.subject, body.topic);
    return ok(await studyView());
  }
  if (path === "study/session" && method === "POST") return ok(await saveStudySession(await readJson(request)));
  if (path === "study/aid" && method === "POST") {
    const body = await readJson<{ kind: string }>(request);
    return ok(await studyAid(body.kind));
  }
  if (path === "content" && method === "GET") return ok(await contentView());
  if (path === "content" && method === "POST") return ok(await saveContent(await readJson(request)));
  if (path === "content/move" && method === "POST") {
    const body = await readJson<{ id: string; stage: string; link?: string; confirmed?: boolean }>(request);
    return ok(await moveContent(body.id, body.stage, body.link || "", Boolean(body.confirmed)));
  }
  if (path === "sadhana" && method === "GET") return ok(await sadhanaView());
  if (path === "sadhana" && method === "POST") {
    const body = await readJson<{ minutes: number; notes?: string; minimumOnly?: boolean }>(request);
    return ok(await logSadhana(Number(body.minutes), body.notes || "", Boolean(body.minimumOnly)));
  }
  if (path === "social" && method === "GET") return ok(await socialView());
  if (path === "social/complete" && method === "POST") {
    const body = await readJson<{ id: string; reflection: string }>(request);
    await completeSocial(body.id, body.reflection || "");
    return ok(await socialView());
  }
  if (path === "social/speaking" && method === "POST") return ok(await saveSpeaking(await readJson(request)));
  if (path === "social/note" && method === "POST") {
    const body = await readJson<{ kind: string; body: string }>(request);
    await saveSocialNote(body.kind, body.body);
    return ok(await socialView());
  }
  if (path === "social/converse" && method === "POST") {
    const body = await readJson<{ scenario: string; history: Array<{ role: string; content: string }> }>(request);
    return ok(await conversationReply(body.scenario, body.history || []));
  }
  if (path === "coach" && method === "GET") return ok(await coachHistory());
  if (path === "coach" && method === "POST") {
    const body = await readJson<{ question: string; conversationId?: string }>(request);
    return ok(await coachAsk(body.question, body.conversationId));
  }
  if (path === "review" && method === "GET") {
    const report = await weeklyReview(false);
    const { smokingWeekSummary } = await import("@/lib/cigarettes");
    return ok({ ...report, smoking: await smokingWeekSummary() });
  }
  if (path === "review/generate" && method === "POST") {
    const report = await weeklyReview(true);
    const { smokingWeekSummary } = await import("@/lib/cigarettes");
    return ok({ ...report, smoking: await smokingWeekSummary() });
  }
  if (path === "review/complete" && method === "POST") return ok(await markWeeklyReviewed());
  if (path === "analytics" && method === "GET") return ok(await analyticsView());
  if (path === "settings" && method === "GET") return ok(await settingsView());
  if (path === "settings" && method === "POST") return ok(await updateSettings(await readJson(request)));
  if (path === "settings/reset" && method === "POST") {
    const body = await readJson<{ confirm?: string }>(request);
    if (body.confirm !== "RESET SETTINGS") throw Object.assign(new Error("Type RESET SETTINGS to confirm."), { status: 400 });
    return ok(await resetSettingsOnly());
  }
  if (path === "export" && method === "GET") return ok(await exportData());
  if (path === "ai/health" && method === "GET") return ok(await aiHealth());
  if (path === "notifications/pending" && method === "GET") {
    await ensureDay();
    return ok(await noticeInbox());
  }
  if (path === "notifications/ack" && method === "POST") {
    const body = await readJson<{ id: string; action: "yes" | "no" | "snooze" }>(request);
    await acknowledge(body.id, body.action);
    return ok({ ok: true });
  }
  if (path === "notifications/ack-all" && method === "POST") {
    await acknowledgeAll();
    return ok({ ok: true });
  }
  if (path === "push/subscribe" && method === "POST") {
    const body = await readJson<{ endpoint: string; keys: { p256dh: string; auth: string } }>(request);
    await saveSubscription({
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      userAgent: request.headers.get("user-agent") || "",
    });
    return ok({ ok: true });
  }
  if (path === "push/unsubscribe" && method === "POST") {
    const body = await readJson<{ endpoint: string }>(request);
    await removeSubscription(body.endpoint);
    return ok({ ok: true });
  }
  if (path === "push/test" && method === "POST") return ok(await queueTestNotification());
  if (path === "push/ping" && method === "POST") {
    return ok(await sendPush({ title: "NOTIFICATION", body: "LIFE OS ping", url: "/" }));
  }

  throw Object.assign(new Error("Not found."), { status: 404 });
}

async function route(request: Request, ctx: Ctx) {
  try {
    const { slug } = await ctx.params;
    return await handle(request, slug);
  } catch (error) {
    return fail(error);
  }
}

export const GET = route;
export const POST = route;
export const PUT = route;
export const PATCH = route;
export const DELETE = route;
