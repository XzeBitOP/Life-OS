"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { playSound } from "./sound";

const PRIMARY = [
  { href: "/", label: "Status" },
  { href: "/quests", label: "Quests" },
  { href: "/economy", label: "Earn" },
  { href: "/coach", label: "Coach" },
];

const ALL = [
  ...PRIMARY,
  { href: "/schedule", label: "Schedule" },
  { href: "/shifts", label: "Shifts" },
  { href: "/body", label: "Body" },
  { href: "/smoke", label: "Smoke" },
  { href: "/energy", label: "Energy" },
  { href: "/study", label: "Study" },
  { href: "/studio", label: "Studio" },
  { href: "/sadhana", label: "Sadhana" },
  { href: "/social", label: "Social" },
  { href: "/sos", label: "SOS" },
  { href: "/review", label: "Review" },
  { href: "/analytics", label: "Analytics" },
  { href: "/settings", label: "Settings" },
];

type Popup = { id: string; title: string; body: string; level: number };
type LevelUp = {
  id: string;
  area: string;
  subject: string;
  action: string;
  current_value: string;
  proposed_value: string;
  reason: string;
};

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [more, setMore] = useState(false);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [titlePopup, setTitlePopup] = useState<string | null>(null);
  const [levelUp, setLevelUp] = useState<LevelUp | null>(null);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.7);

  const chime = useCallback(() => {
    void playSound("chime", volume, muted);
  }, [muted, volume]);

  useEffect(() => {
    const storedMute = localStorage.getItem("lifeos-mute");
    const storedVol = localStorage.getItem("lifeos-vol");
    if (storedMute) setMuted(storedMute === "1");
    if (storedVol) setVolume(Number(storedVol));
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  const loadPopup = useCallback(async () => {
    const res = await fetch("/api/notifications/pending");
    if (!res.ok) return;
    const data = (await res.json()) as { items: Popup[] };
    if (data.items?.[0]) {
      setPopup((current) => current ?? data.items[0]);
    }
  }, []);

  useEffect(() => {
    void loadPopup();
    const timer = setInterval(() => {
      void loadPopup();
      void fetch("/api/progression/pending")
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { items?: LevelUp[] } | null) => {
          if (data?.items?.[0]) setLevelUp((current) => current ?? data.items![0]);
        })
        .catch(() => undefined);
    }, 30000);
    void fetch("/api/progression/pending")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: LevelUp[] } | null) => {
        if (data?.items?.[0]) setLevelUp(data.items[0]);
      })
      .catch(() => undefined);
    void fetch("/api/titles")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { pending?: Array<{ name: string }> } | null) => {
        if (data?.pending?.[0]) setTitlePopup(data.pending.map((item) => item.name).join(", "));
      })
      .catch(() => undefined);
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "system-notification") {
        setPopup({
          id: event.data.tag || "push",
          title: event.data.title || "NOTIFICATION",
          body: event.data.body || "",
          level: 1,
        });
      }
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      clearInterval(timer);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [loadPopup]);

  useEffect(() => {
    if (popup || levelUp) chime();
  }, [popup, levelUp, chime]);

  async function ack(action: "yes" | "no" | "snooze") {
    if (!popup) return;
    if (!popup.id.startsWith("lifeos") && popup.id !== "push" && popup.id.length > 8) {
      await fetch("/api/notifications/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: popup.id, action }),
      });
    }
    setPopup(null);
    if (action === "yes") window.location.href = "/quests";
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    localStorage.setItem("lifeos-mute", next ? "1" : "0");
  }

  return (
    <>
      <nav className="desktop-nav" aria-label="Modules">
        <div className="sys-kicker" style={{ marginBottom: 12 }}>LIFE OS</div>
        {ALL.map((item) => (
          <Link key={item.href} href={item.href} className={pathname === item.href ? "active" : ""}>
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="sys-shell">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <div className="sys-kicker">System online</div>
          <button className="sys-btn" type="button" onClick={toggleMute}>
            {muted ? "Unmute" : "Mute"}
          </button>
        </div>
        {children}
      </div>
      <nav className="nav-bottom" aria-label="Primary">
        {PRIMARY.map((item) => (
          <Link key={item.href} href={item.href} className={pathname === item.href ? "active" : ""}>
            {item.label}
          </Link>
        ))}
        <button type="button" className={more ? "active" : ""} onClick={() => setMore((value) => !value)}>
          More
        </button>
      </nav>
      {more && (
        <div className="drawer">
          <div className="sys-title" style={{ marginBottom: 12 }}>Modules</div>
          {ALL.filter((item) => !PRIMARY.some((primary) => primary.href === item.href)).map((item) => (
            <Link key={item.href} href={item.href} onClick={() => setMore(false)}>
              {item.label}
            </Link>
          ))}
        </div>
      )}
      {pathname !== "/sos" && (
        <Link href="/sos" className="sos-fab" aria-label="Craving SOS">
          SOS
        </Link>
      )}
      {titlePopup && (
        <div className="modal-back" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-head">
              <div className="bang">!</div>
              <h2 className="sys-title">Title</h2>
            </div>
            <p>New title unlocked.</p>
            <p className="sys-title" style={{ fontSize: "1rem" }}>{titlePopup}</p>
            <div className="modal-actions">
              <button
                className="sys-btn primary"
                type="button"
                onClick={() => {
                  void playSound("level", volume, muted);
                  void fetch("/api/titles/announce", { method: "POST" });
                  setTitlePopup(null);
                }}
              >
                Accept
              </button>
            </div>
          </div>
        </div>
      )}
      {levelUp && !titlePopup && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-labelledby="level-title">
          <div className="modal">
            <div className="modal-head">
              <div className="bang">!</div>
              <h2 id="level-title" className="sys-title">LEVEL UP</h2>
            </div>
            <p>Level up your quest?</p>
            <p><strong>{levelUp.subject}</strong></p>
            <p>{levelUp.current_value} → {levelUp.proposed_value}</p>
            <p className="sys-muted">{levelUp.reason}</p>
            <div className="modal-actions">
              <button
                className="sys-btn primary"
                type="button"
                onClick={() => {
                  void playSound("level", volume, muted);
                  void fetch("/api/progression/decide", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: levelUp.id, accept: true }),
                  }).then(() => fetch("/api/progression/pending"))
                    .then((res) => res.json())
                    .then((data: { items?: LevelUp[] }) => setLevelUp(data.items?.[0] ?? null));
                }}
              >
                Accept
              </button>
              <button
                className="sys-btn"
                type="button"
                onClick={() => {
                  void fetch("/api/progression/decide", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: levelUp.id, accept: false }),
                  }).then(() => fetch("/api/progression/pending"))
                    .then((res) => res.json())
                    .then((data: { items?: LevelUp[] }) => setLevelUp(data.items?.[0] ?? null));
                }}
              >
                Not yet
              </button>
            </div>
          </div>
        </div>
      )}
      {popup && !titlePopup && !levelUp && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-labelledby="notice-title">
          <div className="modal">
            <div className="modal-head">
              <div className="bang">!</div>
              <h2 id="notice-title" className="sys-title">{popup.title || "NOTIFICATION"}</h2>
            </div>
            <p>{popup.body}</p>
            <p className="sys-muted">Will you accept this quest?</p>
            <div className="modal-actions">
              <button className="sys-btn" type="button" onClick={() => void ack("yes")}>Yes</button>
              <button className="sys-btn" type="button" onClick={() => void ack("snooze")}>Later</button>
              <button className="sys-btn" type="button" onClick={() => void ack("no")}>No</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function useSystemSound() {
  return {
    quest: () => {
      const muted = localStorage.getItem("lifeos-mute") === "1";
      const volume = Number(localStorage.getItem("lifeos-vol") || "0.7");
      void playSound("quest", volume, muted);
    },
    level: () => {
      const muted = localStorage.getItem("lifeos-mute") === "1";
      const volume = Number(localStorage.getItem("lifeos-vol") || "0.7");
      void playSound("level", volume, muted);
    },
    chime: () => {
      const muted = localStorage.getItem("lifeos-mute") === "1";
      const volume = Number(localStorage.getItem("lifeos-vol") || "0.7");
      void playSound("chime", volume, muted);
    },
  };
}
