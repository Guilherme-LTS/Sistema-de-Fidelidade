import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "../../config/env.js";
import { logger } from "../logger/logger.js";
import * as schema from "./schema.js";

const { Pool } = pg;

// Pool administrativo para migrações e operações do admin
export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined,
  max: 15,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

// Evita crash do processo em quedas transitórias de conexões ociosas no Supabase Pooler
pool.on("error", (err) => {
  logger.warn({ err: err.message }, "[DB Pool] Erro transitório em conexão ociosa (pool)");
});

export const db = drizzle(pool, { schema });

// Pool da aplicação com fallback para o APP_DATABASE_URL ou DATABASE_URL
export const appPool = new Pool({
  connectionString: env.APP_DATABASE_URL || env.DATABASE_URL,
  ssl: env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined,
  max: 15,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

appPool.on("error", (err) => {
  logger.warn({ err: err.message }, "[DB Pool] Erro transitório em conexão ociosa (appPool)");
});

export const appDb = drizzle(appPool, { schema });
