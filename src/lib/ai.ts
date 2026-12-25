import { z } from "zod";
import { query } from "./db";
import { getSettings } from "./settings";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

const breaker = globalThis as unknown as {
  lifeosAi?: { failures: number; openUntil: number };
};

function state() {
  breaker.lifeosAi ??= { failures: 0, openUntil: 0 };
  return breaker.lifeosAi;
}

export type AiResult = {
  text: string;
  model: string;
  provider: "openrouter" | "local";
  fallbackUsed: boolean;
};

function models() {
  return {
    primary: process.env.PRIMARY_MODEL?.trim() || "google/gemma-4-31b-it:free",
    fallback: process.env.FALLBACK_MODEL?.trim() || "nvidia/nemotron-3.5-super-vl:free",
    base: process.env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1",
  };
}

async function logCall(input: {
  purpose: string;
  provider: string;
  model: string;
  latency: number;
  failure?: string;
  ok: boolean;
  promptTokens?: number;
  completionTokens?: number;
}) {
  await query(
    `insert into ai_logs (purpose, provider, model, latency_ms, failure_type, prompt_tokens, completion_tokens, ok)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      input.purpose,
      input.provider,
      input.model,
      input.latency,
      input.failure ?? null,
      input.promptTokens ?? null,
      input.completionTokens ?? null,
      input.ok,
    ],
  ).catch(() => undefined);
}

function retryable(status: number) {
  return status === 408 || status === 429 || status >= 500;
}

async function callModel(model: string, messages: ChatMessage[], timeoutMs: number, json: boolean) {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) throw Object.assign(new Error("missing_key"), { kind: "missing_key" });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetch(`${models().base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
        "X-Title": "LIFE OS",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.4,
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
      signal: controller.signal,
    });
    const latency = Date.now() - started;
    const body = (await response.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    } | null;
    if (!response.ok) {
      const kind = retryable(response.status) ? "retryable" : "provider";
      throw Object.assign(new Error(body?.error?.message || `HTTP ${response.status}`), {
        kind,
        latency,
        status: response.status,
      });
    }
    const text = body?.choices?.[0]?.message?.content?.trim() ?? "";
    if (!text) throw Object.assign(new Error("empty"), { kind: "empty", latency });
    return {
      text,
      latency,
      promptTokens: body?.usage?.prompt_tokens,
      completionTokens: body?.usage?.completion_tokens,
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw Object.assign(new Error("timeout"), { kind: "timeout", latency: Date.now() - started });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function extractJson(text: string) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no_json");
  return JSON.parse(text.slice(start, end + 1)) as unknown;
}

export async function completeChat(input: {
  purpose: string;
  messages: ChatMessage[];
  json?: boolean;
  local: string;
}): Promise<AiResult> {
  const settings = await getSettings();
  const chosen = models();
  const primary = settings.primaryModel || chosen.primary;
  const fallback = settings.fallbackModel || chosen.fallback;
  const timeout = settings.aiTimeoutMs || 25000;

  if (!process.env.OPENROUTER_API_KEY?.trim()) {
    await logCall({
      purpose: input.purpose,
      provider: "local",
      model: "local-rules",
      latency: 0,
      ok: true,
      failure: "missing_key",
    });
    return { text: input.local, model: "local-rules", provider: "local", fallbackUsed: true };
  }

  const circuit = state();
  const tryPrimary = Date.now() >= circuit.openUntil;

  if (tryPrimary) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const result = await callModel(primary, input.messages, timeout, Boolean(input.json));
        if (input.json) extractJson(result.text);
        circuit.failures = 0;
        await logCall({
          purpose: input.purpose,
          provider: "openrouter",
          model: primary,
          latency: result.latency,
          ok: true,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
        });
        return { text: result.text, model: primary, provider: "openrouter", fallbackUsed: false };
      } catch (error) {
        const kind = (error as { kind?: string }).kind || "invalid";
        await logCall({
          purpose: input.purpose,
          provider: "openrouter",
          model: primary,
          latency: (error as { latency?: number }).latency ?? 0,
          ok: false,
          failure: kind,
        });
        if (kind !== "retryable" && kind !== "timeout" && attempt === 0) break;
        if (attempt === 1) break;
      }
    }
    circuit.failures += 1;
    if (circuit.failures >= 3) circuit.openUntil = Date.now() + 60_000;
  }

  try {
    const result = await callModel(fallback, input.messages, timeout, Boolean(input.json));
    if (input.json) extractJson(result.text);
    await logCall({
      purpose: input.purpose,
      provider: "openrouter",
      model: fallback,
      latency: result.latency,
      ok: true,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
    });
    return { text: result.text, model: fallback, provider: "openrouter", fallbackUsed: true };
  } catch (error) {
    await logCall({
      purpose: input.purpose,
      provider: "openrouter",
      model: fallback,
      latency: (error as { latency?: number }).latency ?? 0,
      ok: false,
      failure: (error as { kind?: string }).kind || "fallback_failed",
    });
    return { text: input.local, model: "local-rules", provider: "local", fallbackUsed: true };
  }
}

export async function completeJson<T>(input: {
  purpose: string;
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  local: T;
}): Promise<{ data: T; model: string; provider: string }> {
  const result = await completeChat({
    purpose: input.purpose,
    messages: input.messages,
    json: true,
    local: JSON.stringify(input.local),
  });
  try {
    const parsed = input.schema.parse(extractJson(result.text));
    return { data: parsed, model: result.model, provider: result.provider };
  } catch {
    return { data: input.local, model: "local-rules", provider: "local" };
  }
}

export async function aiHealth() {
  const rows = await query<{ model: string; ok: boolean; created_at: string }>(
    "select model, ok, created_at from ai_logs order by created_at desc limit 12",
  );
  const circuit = state();
  return {
    keyConfigured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    circuitOpen: Date.now() < circuit.openUntil,
    recent: rows,
  };
}

export const SYSTEM_PROMPT = `You are the LIFE OS accountability officer for Dr. Kenil Shah, an ICU physician in India who works irregular shifts on IST.
Be direct and specific. Do not invent progress, earnings, or clinical facts.
Never shame a smoking lapse. One cigarette does not erase the quit attempt.
Never treat a hospital emergency or irregular sleep as a discipline failure.
Never recommend training through significant pain, illness, or unsafe fatigue.
Do not prescribe nicotine doses. Nicotine replacement must follow a clinician-approved plan the user entered.
Distinguish educational study help from clinical decision-making. If unsure, say so.
You cannot change money balances or mark tasks complete. The user must do that.
Keep replies concise enough to read between hospital duties.`;
