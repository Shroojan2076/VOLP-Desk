import test from "node:test";
import assert from "node:assert/strict";
import { deriveSyncStatus } from "../sync/status.js";

const base = {
    users: { total: 1, succeeded: 1, partial: 0, failed: 0 },
    courses: { total: 4, succeeded: 4, partial: 0, failed: 0 },
    assignments: { skippedMalformed: 0, failedToSave: 0 }
};

test("reports SUCCESS when every record is processed", () => {
    assert.equal(deriveSyncStatus(structuredClone(base)), "SUCCESS");
});

test("reports PARTIAL_SUCCESS when one course or assignment is incomplete", () => {
    const summary = structuredClone(base);
    summary.courses.partial = 1;
    summary.courses.succeeded = 3;
    assert.equal(deriveSyncStatus(summary), "PARTIAL_SUCCESS");

    const malformed = structuredClone(base);
    malformed.assignments.skippedMalformed = 2;
    assert.equal(deriveSyncStatus(malformed), "PARTIAL_SUCCESS");
});

test("reports FAILED when no user could be synchronized", () => {
    const summary = structuredClone(base);
    summary.users.succeeded = 0;
    summary.users.failed = 1;
    summary.courses.succeeded = 0;
    assert.equal(deriveSyncStatus(summary), "FAILED");
});

test("reports PARTIAL_SUCCESS when one user fails but another succeeds", () => {
    const summary = structuredClone(base);
    summary.users.failed = 1;
    summary.users.total = 2;
    assert.equal(deriveSyncStatus(summary), "PARTIAL_SUCCESS");
});

test("a failed user-list query remains FAILED after finalization", () => {
    const summary = {
        status: "FAILED",
        users: { total: 0, succeeded: 0, partial: 0, failed: 0 },
        courses: { total: 0, succeeded: 0, partial: 0, failed: 0 },
        assignments: { skippedMalformed: 0, failedToSave: 0 }
    };
    assert.equal(deriveSyncStatus(summary), "FAILED");
});

test("malformed course records produce partial success when other courses sync", () => {
    const summary = structuredClone(base);
    summary.courses.skippedMalformed = 1;
    assert.equal(deriveSyncStatus(summary), "PARTIAL_SUCCESS");
});
