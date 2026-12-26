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
  const [noticeCount, setNoticeCount] = useState(0);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inbox, setInbox] = useState<Popup[]>([]);
  const [bannerHidden, setBannerHidden] = useState(false);
  const [titlePopup, setTitlePopup] = useState<string | null>(null);
  const [levelUp, setLevelUp] = useState<LevelUp | null>(null);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.7);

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
    const data = (await res.json()) as { count?: number; items: Popup[] };
    const items = data.items ?? [];
    setInbox(items);
    setNoticeCount(data.count ?? items.length);
    setPopup(items[0] ?? null);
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
        void loadPopup();
      }
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      clearInterval(timer);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [loadPopup]);

  useEffect(() => {
    if (!popup || bannerHidden || titlePopup || levelUp) return;
    const timer = window.setTimeout(() => setBannerHidden(true), 8000);
    return () => window.clearTimeout(timer);
  }, [popup, bannerHidden, titlePopup, levelUp]);

  async function dismissNotices() {
    await fetch("/api/notifications/ack-all", { method: "POST" });
    setPopup(null);
    setNoticeCount(0);
    setInbox([]);
    setBannerHidden(true);
    setInboxOpen(false);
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
          <div className="row">
            {noticeCount > 0 ? (
              <button className="notice-badge" type="button" onClick={() => setInboxOpen((value) => !value)}>
                SYSTEM: {noticeCount} notice{noticeCount === 1 ? "" : "s"}
              </button>
            ) : null}
            <button className="sys-btn" type="button" onClick={toggleMute}>
              {muted ? "Unmute" : "Mute"}
            </button>
          </div>
        </div>
        {titlePopup ? (
          <div className="notice-banner" role="status">
            <p>New title unlocked: {titlePopup}</p>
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
        ) : null}
        {levelUp && !titlePopup ? (
          <div className="notice-banner" role="status">
            <p>Level up your quest? {levelUp.subject}: {levelUp.current_value} → {levelUp.proposed_value}</p>
            <div className="row">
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
        ) : null}
        {popup && !bannerHidden && !titlePopup && !levelUp ? (
          <div className="notice-banner" role="status">
            <p>{noticeCount > 1 ? `SYSTEM: ${noticeCount} notices` : popup.title}</p>
            <p className="sys-muted">{noticeCount > 1 ? "Open the notice badge to read them. This banner will clear on its own." : popup.body}</p>
            <button className="sys-btn" type="button" onClick={() => void dismissNotices()}>Dismiss</button>
          </div>
        ) : null}
        {inboxOpen ? (
          <div className="notice-banner">
            {inbox.map((item) => (
              <p key={item.id}><strong>{item.title}.</strong> {item.body}</p>
            ))}
            <button className="sys-btn" type="button" onClick={() => void dismissNotices()}>Clear notices</button>
          </div>
        ) : null}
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
