import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export type QueryResultRow = Record<string, unknown>;

type QueryFn = <T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
) => Promise<T[]>;

const databaseUrl = () => process.env.DATABASE_URL?.trim() ?? "";

const cache = globalThis as unknown as {
  lifeosPool?: pg.Pool;
  lifeosLocal?: Promise<PGlite>;
  lifeosReady?: Promise<void>;
};

function onVercel() {
  return Boolean(process.env.VERCEL);
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  await ensureDb();
  return queryRaw<T>(text, params);
}

export async function queryRaw<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (databaseUrl() !== "") {
    cache.lifeosPool ??= new pg.Pool({
      connectionString: databaseUrl(),
      max: 5,
      ssl: databaseUrl().includes("localhost") ? undefined : { rejectUnauthorized: false },
    });
    const result = await cache.lifeosPool.query(text, params);
    return result.rows as T[];
  }
  const db = await localDb();
  const result = await db.query<T>(text, params);
  return result.rows;
}

export async function withTransaction<T>(fn: (q: QueryFn) => Promise<T>): Promise<T> {
  await ensureDb();
  if (databaseUrl() !== "") {
    cache.lifeosPool ??= new pg.Pool({
      connectionString: databaseUrl(),
      max: 5,
      ssl: databaseUrl().includes("localhost") ? undefined : { rejectUnauthorized: false },
    });
    const client = await cache.lifeosPool.connect();
    try {
      await client.query("begin");
      const q: QueryFn = async (text, params = []) => {
        const result = await client.query(text, params);
        return result.rows as never;
      };
      const value = await fn(q);
      await client.query("commit");
      return value;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  const db = await localDb();
  return db.transaction(async (tx) => {
    const q: QueryFn = async (text, params = []) => {
      const result = await tx.query(text, params);
      return result.rows as never;
    };
    return fn(q);
  });
}

async function localDb(): Promise<PGlite> {
  if (onVercel()) {
    throw new Error("DATABASE_URL is required on Vercel. PGlite is only for local development.");
  }
  cache.lifeosLocal ??= startLocal().catch((error: unknown) => {
    cache.lifeosLocal = undefined;
    throw error;
  });
  return cache.lifeosLocal;
}

async function startLocal(): Promise<PGlite> {
  const dir = process.env.PGLITE_MEMORY === "1" ? undefined : ".pglite";
  const db = new PGlite(dir);
  await db.exec("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  return db;
}

export async function ensureDb(): Promise<void> {
  cache.lifeosReady ??= migrateAndSeed().catch((error: unknown) => {
    cache.lifeosReady = undefined;
    throw error;
  });
  await cache.lifeosReady;
}

async function migrateAndSeed() {
  if (databaseUrl() === "" && onVercel()) {
    throw new Error("DATABASE_URL is required on Vercel.");
  }

  if (databaseUrl() !== "") {
    cache.lifeosPool ??= new pg.Pool({
      connectionString: databaseUrl(),
      max: 5,
      ssl: databaseUrl().includes("localhost") ? undefined : { rejectUnauthorized: false },
    });
  } else {
    await localDb();
  }

  await queryRaw(`create table if not exists schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`);

  const done = new Set(
    (await queryRaw<{ name: string }>("select name from schema_migrations")).map((row) => row.name),
  );
  const dir = path.join(process.cwd(), "migrations");
  const files = (await readdir(dir).catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(path.join(dir, file), "utf8");
    if (databaseUrl() !== "") {
      const client = await cache.lifeosPool!.connect();
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query("insert into schema_migrations (name) values ($1) on conflict do nothing", [file]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      } finally {
        client.release();
      }
    } else {
      const db = await localDb();
      await db.transaction(async (tx) => {
        await tx.exec(sql);
        await tx.query("insert into schema_migrations (name) values ($1) on conflict do nothing", [file]);
      });
    }
  }

  const { seedIfEmpty } = await import("./seed");
  await seedIfEmpty();
}

export function newId() {
  return crypto.randomUUID();
}
