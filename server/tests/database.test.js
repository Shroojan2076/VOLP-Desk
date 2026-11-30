import test, { afterEach, mock } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL ||= "postgresql://test:test@localhost:5432/testdb";
const { default: pool, queryWithRetry } = await import("../db/database.js");

afterEach(() => mock.restoreAll());

test("queryWithRetry recovers from a transient PostgreSQL connection failure", async () => {
    let calls = 0;
    mock.method(pool, "query", async () => {
        calls++;
        if (calls === 1) {
            const error = new Error("connection terminated due to connection timeout");
            error.code = "08006";
            throw error;
        }
        return { rows: [{ ok: 1 }] };
    });
    const result = await queryWithRetry("SELECT 1", [], { maxAttempts: 2 });
    assert.equal(calls, 2);
    assert.equal(result.rows[0].ok, 1);
});

test("queryWithRetry does not retry non-transient SQL errors", async () => {
    let calls = 0;
    mock.method(pool, "query", async () => {
        calls++;
        const error = new Error("column does not exist");
        error.code = "42703";
        throw error;
    });
    await assert.rejects(() => queryWithRetry("SELECT missing_column", [], { maxAttempts: 3 }));
    assert.equal(calls, 1);
});
