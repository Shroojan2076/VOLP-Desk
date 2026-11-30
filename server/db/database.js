import { config } from "dotenv";
import { Pool } from "pg";

config();

if (!process.env.DATABASE_URL) {
    throw new Error("[Database] DATABASE_URL is required.");
}

const databaseUrl = new URL(process.env.DATABASE_URL);
const isLocal = ["localhost", "127.0.0.1", "::1"].includes(databaseUrl.hostname);
const sslMode = process.env.PGSSLMODE || databaseUrl.searchParams.get("sslmode");
const ssl = isLocal || sslMode === "disable"
    ? false
    : { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== "false" };

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Math.max(2, Number.parseInt(process.env.PG_POOL_MAX || "8", 10)),
    min: Math.max(0, Number.parseInt(process.env.PG_POOL_MIN || "0", 10)),
    idleTimeoutMillis: Number.parseInt(process.env.PG_IDLE_TIMEOUT_MS || "30000", 10),
    connectionTimeoutMillis: Number.parseInt(process.env.PG_CONNECTION_TIMEOUT_MS || "10000", 10),
    statement_timeout: Number.parseInt(process.env.PG_STATEMENT_TIMEOUT_MS || "30000", 10),
    query_timeout: Number.parseInt(process.env.PG_QUERY_TIMEOUT_MS || "35000", 10),
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
    allowExitOnIdle: false,
    ssl: ssl || undefined
});

pool.on("error", error => {
    console.error("[PostgreSQL] Idle pooled connection error:", {
        message: error.message,
        code: error.code
    });
});

const TRANSIENT_CODES = new Set([
    "08000", "08003", "08006", "08001", "08004", "08007",
    "08P01", "40001", "40P01", "53300", "57P01", "57P02",
    "57P03", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT",
    "EPIPE", "EHOSTUNREACH", "ENETUNREACH"
]);

export function isTransientDatabaseError(error) {
    return Boolean(error && (
        TRANSIENT_CODES.has(error.code) ||
        String(error.code || "").startsWith("08") ||
        /connection terminated|connection timeout|socket hang up|server closed the connection/i.test(error.message || "")
    ));
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Retry bounded, idempotent DB statements on transient connection failures.
 * Do not use this helper for non-idempotent writes unless the operation is
 * protected by a unique key/upsert or transaction-level idempotency.
 */
export async function queryWithRetry(text, values = [], options = {}) {
    const maxAttempts = options.maxAttempts ?? 3;
    let lastError;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await pool.query(text, values);
        } catch (error) {
            lastError = error;
            if (!isTransientDatabaseError(error) || attempt === maxAttempts) throw error;
            const backoff = Math.min(250 * (2 ** (attempt - 1)), 2000) + Math.floor(Math.random() * 150);
            console.warn("[PostgreSQL] Transient query failure; retrying", {
                attempt, maxAttempts, code: error.code, delayMs: backoff
            });
            await wait(backoff);
        }
    }
    throw lastError;
}

export default pool;
