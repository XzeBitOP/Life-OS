const encoder = new TextEncoder();

export const SESSION_COOKIE = "lifeos_session";
const MAX_AGE_MS = 60 * 60 * 24 * 30 * 1000;

function secret() {
  return process.env.SESSION_SECRET?.trim() || process.env.APP_PASSCODE?.trim() || "";
}

function b64url(bytes: ArrayBuffer | Uint8Array) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromB64url(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function sign(payload: string) {
  const keyMaterial = secret();
  if (!keyMaterial) throw new Error("SESSION_SECRET or APP_PASSCODE must be set.");
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(keyMaterial),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return b64url(signature);
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function createSessionToken() {
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(8)));
  const payload = b64url(encoder.encode(JSON.stringify({ v: 1, iat: Date.now(), nonce })));
  return `${payload}.${await sign(payload)}`;
}

export async function verifySessionToken(token: string | undefined | null) {
  if (!token || !token.includes(".") || !secret()) return false;
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return false;
  const expected = await sign(payload);
  if (!safeEqual(mac, expected)) return false;
  try {
    const json = new TextDecoder().decode(fromB64url(payload));
    const data = JSON.parse(json) as { iat?: number };
    if (!data.iat || Date.now() - data.iat > MAX_AGE_MS) return false;
    return true;
  } catch {
    return false;
  }
}
