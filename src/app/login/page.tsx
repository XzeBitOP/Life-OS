"use client";

import { FormEvent, useState } from "react";

export default function LoginPage() {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode }),
    });
    const json = await res.json().catch(() => ({}));
    setPending(false);
    if (!res.ok) {
      setError(json.error || "Access denied.");
      return;
    }
    const next = new URLSearchParams(window.location.search).get("next") || "/";
    window.location.href = next;
  }

  return (
    <main className="sys-shell" style={{ display: "grid", placeItems: "center", paddingBottom: 24 }}>
      <form className="sys-panel stack" onSubmit={onSubmit} style={{ width: "min(420px, 100%)" }}>
        <div className="sys-kicker">LIFE OS</div>
        <h1 className="sys-title">Access</h1>
        <p className="sys-muted">Single-user system. Enter the passcode.</p>
        <input
          className="sys-input"
          type="password"
          autoComplete="current-password"
          value={passcode}
          onChange={(event) => setPasscode(event.target.value)}
          placeholder="Passcode"
        />
        {error ? <p className="sys-red">{error}</p> : null}
        <button className="sys-btn primary" disabled={pending} type="submit">
          {pending ? "Checking" : "Enter"}
        </button>
      </form>
    </main>
  );
}
