import { NextResponse } from "next/server";

export function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(error: unknown) {
  const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
  const message = error instanceof Error ? error.message : "Something went wrong.";
  if (status >= 500) console.error(error);
  return NextResponse.json(
    { error: status >= 500 ? "The system could not complete that action." : message },
    { status: status || 500 },
  );
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw Object.assign(new Error("Send a JSON body."), { status: 400 });
  }
}
