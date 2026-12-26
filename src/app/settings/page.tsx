"use client";

import { FormEvent, useEffect, useState } from "react";
import { Field, Panel, post, useApi } from "@/components/ui";

type SettingsView = {
  profile: { name: string; display_name: string; job: string; timezone: string };
  settings: Record<string, unknown>;
  rules: Array<{ key: string; label: string; amount_paise: number; xp: number }>;
};

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export default function SettingsPage() {
  const { data, reload } = useApi<SettingsView>("/api/settings");
  const [message, setMessage] = useState("");
  const [iosHint, setIosHint] = useState(false);
  const [volume, setVolume] = useState(0.7);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    setIosHint(Boolean(ios && !standalone));
    setVolume(Number(localStorage.getItem("lifeos-vol") || "0.7"));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const form = new FormData(event.currentTarget);
    await post("/api/settings", {
      profile: {
        name: form.get("name"),
        displayName: form.get("displayName"),
        job: form.get("job"),
        timezone: form.get("timezone"),
      },
      settings: {
        monthlyCapPaise: Number(form.get("cap")) * 100,
        rolloverEnabled: form.get("rollover") === "on",
        gymTargetPerWeek: Number(form.get("gym")),
        studyTargetMinutes: Number(form.get("study")),
        contentTargetPerWeek: Number(form.get("content")),
        sadhanaTargetMinutes: Number(form.get("sadhana")),
        sadhanaMinimumMinutes: Number(form.get("sadhanaMin")),
        smokingQuitDate: form.get("quit"),
        energyQuitDate: form.get("energy"),
        quietHoursStart: form.get("quietStart"),
        quietHoursEnd: form.get("quietEnd"),
        notificationIntensity: form.get("intensity"),
        notificationLevel: form.get("noticeLevel"),
        notificationPaused: form.get("noticeLevel") === "off" || form.get("paused") === "on",
        emergencyMode: form.get("emergency") === "on",
        primaryModel: form.get("primary"),
        fallbackModel: form.get("fallback"),
        dailyQuestMorning: form.get("questMorning"),
        dailyQuestDeadline: form.get("questDeadline"),
        dailyQuestReminderMinutes: Number(form.get("questReminder")),
        recoveryQuest: form.get("recovery"),
        restDayLimitPerMonth: Number(form.get("restLimit")),
        dailyQuestItems: String(form.get("questItems") || "")
          .split("\n")
          .map((label) => label.trim())
          .filter(Boolean)
          .map((label, index) => {
            const previous = Array.isArray(data.settings.dailyQuestItems)
              ? (data.settings.dailyQuestItems as Array<{ slug: string; label: string; commitmentSlug: string }>)[index]
              : undefined;
            return previous ? { ...previous, label } : { slug: `custom-${index}`, label, commitmentSlug: "study" };
          }),
        soundVolume: volume,
        smokingDailyTarget: Number(form.get("smokeTarget")),
        energyDailyTarget: Number(form.get("energyTarget")),
        stepsTarget: Number(form.get("stepsTarget")),
        cardioMinutesTarget: Number(form.get("cardioTarget")),
        sleepTargetMinutes: String(form.get("sleepTarget") || "").trim() ? Number(form.get("sleepTarget")) : null,
        savingsRatePercent: Number(form.get("savings")),
        autoAccept: {
          fitness: form.get("auto-fitness") === "on",
          study: form.get("auto-study") === "on",
          content: form.get("auto-content") === "on",
          social: form.get("auto-social") === "on",
          smoking: form.get("auto-smoking") === "on",
          energy: form.get("auto-energy") === "on",
          cardio: form.get("auto-cardio") === "on",
          sleep: form.get("auto-sleep") === "on",
          savings: form.get("auto-savings") === "on",
          daily_quest: form.get("auto-daily") === "on",
        },
      },
      rules: (data?.rules ?? []).map((rule) => ({
        key: rule.key,
        amountPaise: Math.round(Number(form.get(`rule-${rule.key}`)) * 100),
        xp: Number(form.get(`xp-${rule.key}`)),
      })),
    });
    localStorage.setItem("lifeos-vol", String(volume));
    setMessage("Settings saved.");
    await reload();
  }

  async function enablePush() {
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setMessage("This browser does not support web push.");
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setMessage("Notification permission was not granted.");
      return;
    }
    const vapid = await fetch("/api/push/vapid").then((res) => res.json()) as { publicKey: string | null };
    if (!vapid.publicKey) {
      setMessage("VAPID public key is not configured on the server.");
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
    });
    await post("/api/push/subscribe", subscription.toJSON());
    setMessage("Push subscription saved.");
  }

  if (!data) return <p>Loading settings…</p>;
  const s = data.settings;

  return (
    <div className="stack">
      <Panel title="Settings">
        <form className="stack" onSubmit={save}>
          <Field label="Name"><input className="sys-input" name="name" defaultValue={data.profile.name} /></Field>
          <Field label="Display name"><input className="sys-input" name="displayName" defaultValue={data.profile.display_name} /></Field>
          <Field label="Job"><input className="sys-input" name="job" defaultValue={data.profile.job} /></Field>
          <Field label="Timezone"><input className="sys-input" name="timezone" defaultValue={data.profile.timezone} /></Field>
          <Field label="Monthly cap ₹"><input className="sys-input" name="cap" type="number" defaultValue={Number(s.monthlyCapPaise) / 100} /></Field>
          <label className="row"><input type="checkbox" name="rollover" defaultChecked={Boolean(s.rolloverEnabled)} /> Roll unused permission into the next month</label>
          <Field label="Gym target"><input className="sys-input" name="gym" type="number" defaultValue={Number(s.gymTargetPerWeek)} /></Field>
          <Field label="Study minutes"><input className="sys-input" name="study" type="number" defaultValue={Number(s.studyTargetMinutes)} /></Field>
          <Field label="Videos per week"><input className="sys-input" name="content" type="number" defaultValue={Number(s.contentTargetPerWeek)} /></Field>
          <Field label="Sadhana target"><input className="sys-input" name="sadhana" type="number" defaultValue={Number(s.sadhanaTargetMinutes)} /></Field>
          <Field label="Sadhana minimum"><input className="sys-input" name="sadhanaMin" type="number" defaultValue={Number(s.sadhanaMinimumMinutes)} /></Field>
          <Field label="Smoking quit date"><input className="sys-input" name="quit" type="date" defaultValue={String(s.smokingQuitDate)} /></Field>
          <Field label="Energy quit date"><input className="sys-input" name="energy" type="date" defaultValue={String(s.energyQuitDate)} /></Field>
          <Field label="Quiet hours start"><input className="sys-input" name="quietStart" defaultValue={String(s.quietHoursStart)} /></Field>
          <Field label="Quiet hours end"><input className="sys-input" name="quietEnd" defaultValue={String(s.quietHoursEnd)} /></Field>
          <Field label="Notification intensity">
            <select className="sys-select" name="intensity" defaultValue={String(s.notificationIntensity)}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </Field>
          <Field label="Notification level">
            <select className="sys-select" name="noticeLevel" defaultValue={String(s.notificationLevel ?? (s.notificationPaused ? "off" : "all"))}>
              <option value="all">All</option>
              <option value="important">Important only</option>
              <option value="off">Off</option>
            </select>
          </Field>
          <label className="row"><input type="checkbox" name="paused" defaultChecked={Boolean(s.notificationPaused)} /> Pause notifications</label>
          <label className="row"><input type="checkbox" name="emergency" defaultChecked={Boolean(s.emergencyMode)} /> Emergency mode</label>
          <p className="sys-muted">The daily quest deadline defaults to 23:00, before night sleep. Quiet hours default to 23:30–06:00. Craving SOS stays available.</p>
          <Field label="Daily quest morning fallback"><input className="sys-input" name="questMorning" defaultValue={String(s.dailyQuestMorning ?? "07:30")} /></Field>
          <Field label="Daily quest deadline fallback"><input className="sys-input" name="questDeadline" defaultValue={String(s.dailyQuestDeadline ?? "23:59")} /></Field>
          <Field label="Reminder minutes before deadline"><input className="sys-input" name="questReminder" type="number" defaultValue={Number(s.dailyQuestReminderMinutes ?? 60)} /></Field>
          <Field label="Recovery quest"><input className="sys-input" name="recovery" defaultValue={String(s.recoveryQuest ?? "")} /></Field>
          <Field label="Rest day passes per month"><input className="sys-input" name="restLimit" type="number" defaultValue={Number(s.restDayLimitPerMonth ?? 4)} /></Field>
          <Field label="Daily quest items, one label per line">
            <textarea
              className="sys-textarea"
              name="questItems"
              defaultValue={(Array.isArray(s.dailyQuestItems) ? s.dailyQuestItems as Array<{ label: string }> : []).map((item) => item.label).join("\n")}
            />
          </Field>
          <Field label="Daily cigarette taper target"><input className="sys-input" name="smokeTarget" type="number" defaultValue={Number(s.smokingDailyTarget ?? 20)} /></Field>
          <Field label="Energy drinks per day"><input className="sys-input" name="energyTarget" type="number" defaultValue={Number(s.energyDailyTarget ?? 1)} /></Field>
          <Field label="Daily steps"><input className="sys-input" name="stepsTarget" type="number" defaultValue={Number(s.stepsTarget ?? 6000)} /></Field>
          <Field label="Cardio minutes"><input className="sys-input" name="cardioTarget" type="number" defaultValue={Number(s.cardioMinutesTarget ?? 20)} /></Field>
          <Field label="Optional sleep minutes. Leave blank for no sleep target.">
            <input className="sys-input" name="sleepTarget" type="number" defaultValue={s.sleepTargetMinutes == null ? "" : Number(s.sleepTargetMinutes)} />
          </Field>
          <Field label="Savings rate %"><input className="sys-input" name="savings" type="number" defaultValue={Number(s.savingsRatePercent ?? 20)} /></Field>
          <p className="sys-muted">Auto-accept weekly increases. Off by default. Sadhana has no auto-accept and is never suggested.</p>
          {([
            ["auto-fitness", "fitness", "Fitness"],
            ["auto-study", "study", "Study"],
            ["auto-content", "content", "Content"],
            ["auto-social", "social", "Social"],
            ["auto-smoking", "smoking", "Smoking"],
            ["auto-energy", "energy", "Energy drinks"],
            ["auto-cardio", "cardio", "Steps and cardio"],
            ["auto-sleep", "sleep", "Sleep"],
            ["auto-savings", "savings", "Savings"],
            ["auto-daily", "daily_quest", "Daily quest"],
          ] as const).map(([name, key, label]) => (
            <label className="row" key={name}>
              <input type="checkbox" name={name} defaultChecked={Boolean((s.autoAccept as Record<string, boolean> | undefined)?.[key])} />
              {label}
            </label>
          ))}
          <Field label="Primary model"><input className="sys-input" name="primary" defaultValue={String(s.primaryModel)} /></Field>
          <Field label="Fallback model"><input className="sys-input" name="fallback" defaultValue={String(s.fallbackModel)} /></Field>
          <Field label={`Volume ${volume}`}>
            <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))} />
          </Field>
          {data.rules.map((rule) => (
            <div className="row" key={rule.key}>
              <span style={{ minWidth: 160 }}>{rule.label}</span>
              <input className="sys-input" style={{ width: 90 }} name={`rule-${rule.key}`} type="number" defaultValue={rule.amount_paise / 100} />
              <input className="sys-input" style={{ width: 70 }} name={`xp-${rule.key}`} type="number" defaultValue={rule.xp} />
            </div>
          ))}
          <button className="sys-btn primary" type="submit">Save settings</button>
        </form>
        {message ? <p>{message}</p> : null}
      </Panel>
      <Panel title="Notifications">
        {iosHint ? (
          <p>On iPhone, add LIFE OS to the Home Screen first: Share, then Add to Home Screen. Open it from that icon, then enable notifications. iOS 16.4 or later is required.</p>
        ) : (
          <p className="sys-muted">Install the app, then enable notifications. Android Chrome can subscribe from the browser or the installed app.</p>
        )}
        <div className="row">
          <button className="sys-btn primary" type="button" onClick={() => void enablePush()}>Enable notifications</button>
          <button className="sys-btn" type="button" onClick={() => void post<{ push: { sent: number; reason: string } }>("/api/push/test").then((result) => {
            setMessage(`Test queued. Push sent: ${result.push.sent}. ${result.push.reason}`);
          })}>Send test notification</button>
          <button className="sys-btn" type="button" onClick={() => void post("/api/auth/logout").then(() => { window.location.href = "/login"; })}>Lock</button>
        </div>
      </Panel>
      <Panel title="Data">
        <a className="sys-btn" href="/api/export">Export JSON</a>
        <form className="stack" style={{ marginTop: 12 }} onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void post("/api/settings/reset", { confirm: form.get("confirm") }).then(() => setMessage("Settings reset. History was kept."));
        }}>
          <Field label="Type RESET SETTINGS"><input className="sys-input" name="confirm" /></Field>
          <button className="sys-btn danger" type="submit">Reset settings</button>
        </form>
      </Panel>
    </div>
  );
}
