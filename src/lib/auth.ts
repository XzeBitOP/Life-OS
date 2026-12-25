import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createSessionToken, SESSION_COOKIE, verifySessionToken } from "./session";

export { SESSION_COOKIE, createSessionToken, verifySessionToken };

const MAX_AGE_SEC = 60 * 60 * 24 * 30;

export function passcodeConfigured() {
  return Boolean(process.env.APP_PASSCODE?.trim() || process.env.APP_PASSCODE_HASH?.trim());
}

export function verifyPasscode(input: string) {
  const hash = process.env.APP_PASSCODE_HASH?.trim();
  if (hash) {
    const [scheme, salt, digest] = hash.split("$");
    if (scheme !== "scrypt" || !salt || !digest) return false;
    const actual = scryptSync(input, salt, 32).toString("hex");
    const a = Buffer.from(actual, "hex");
    const b = Buffer.from(digest, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  }
  const expected = process.env.APP_PASSCODE ?? "";
  if (!expected) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    timingSafeEqual(Buffer.alloc(32), Buffer.alloc(32));
    return false;
  }
  return timingSafeEqual(a, b);
}

export async function isAuthenticated() {
  const jar = await cookies();
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value);
}

export async function requireAuth() {
  if (!(await isAuthenticated())) {
    throw Object.assign(new Error("Unauthorized"), { status: 401 });
  }
}

export function sessionCookie(token: string) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SEC,
  };
}

export function clearSessionCookie() {
  return {
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };
}

export function hashPasscode(passcode: string) {
  const salt = randomBytes(16).toString("hex");
  const digest = scryptSync(passcode, salt, 32).toString("hex");
  return `scrypt$${salt}$${digest}`;
}
