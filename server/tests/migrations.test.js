import test, { afterEach, mock } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL ||= "postgresql://test:test@localhost:5432/testdb";
const { default: pool } = await import("../db/database.js");
const { runMigrations } = await import("../db/migrations.js");

afterEach(() => mock.restoreAll());

test("versioned migrations are applied once and are idempotent", async () => {
    const applied = new Set();
    const statements = [];
    const client = {
        async query(sql, values = []) {
            statements.push(String(sql).trim().slice(0, 80));
            if (String(sql).includes("SELECT version FROM schema_migrations")) {
                return { rows: [...applied].map(version => ({ version })) };
            }
            if (String(sql).includes("INSERT INTO schema_migrations")) {
                applied.add(values[0]);
            }
            return { rows: [] };
        },
        release() {}
    };
    mock.method(pool, "connect", async () => client);

    await runMigrations();
    assert.deepEqual([...applied].sort(), [1, 2]);
    const firstRunCount = statements.filter(sql => sql.startsWith("BEGIN")).length;

    await runMigrations();
    const totalBeginCount = statements.filter(sql => sql.startsWith("BEGIN")).length;
    assert.equal(firstRunCount, 2);
    assert.equal(totalBeginCount, firstRunCount);
});
