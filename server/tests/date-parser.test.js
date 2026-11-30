import test from "node:test";
import assert from "node:assert/strict";
import { parseVOLPDateTime } from "../services/date.js";
import { parseAssignments, parseCourses } from "../services/parser.js";

test("parses observed VOLP timestamps deterministically as IST", () => {
    const cases = [
        ["31/08/2026 00:00 AM", "2026-08-30T18:30:00.000Z"],
        ["20/08/2026 00:00 AM", "2026-08-19T18:30:00.000Z"],
        ["07/10/2026 13:00 PM", "2026-10-07T07:30:00.000Z"],
        ["17/03/2026 23:59 PM", "2026-03-17T18:29:00.000Z"],
        ["09/02/2026 23:00 PM", "2026-02-09T17:30:00.000Z"],
        ["31/08/2026 12:00 AM", "2026-08-30T18:30:00.000Z"],
        ["31/08/2026 12:00 PM", "2026-08-31T06:30:00.000Z"],
        ["31/08/2026 01:30 PM", "2026-08-31T08:00:00.000Z"],
        ["31/08/2026 23:59", "2026-08-31T18:29:00.000Z"]
    ];
    for (const [input, expected] of cases) {
        assert.equal(parseVOLPDateTime(input).toISOString(), expected, input);
    }
});

test("empty values become null and malformed calendar/time values are rejected", () => {
    assert.equal(parseVOLPDateTime(null), null);
    assert.equal(parseVOLPDateTime("   "), null);
    for (const input of [
        "31/02/2026 10:00 AM",
        "29/02/2025 10:00 AM",
        "01/13/2026 10:00 AM",
        "01/01/2026 25:00 PM",
        "01-01-2026 10:00 AM",
        "01/01/2026 10:99"
    ]) assert.throws(() => parseVOLPDateTime(input), undefined, input);
});

test("a malformed assignment does not discard valid assignments in its course", () => {
    const assignments = [
        { ass_id: 1, due_date: "31/08/2026 00:00 AM", grace_date: "01/09/2026 13:00 PM", issubmitted: "false" },
        { ass_id: 2, due_date: "31/02/2026 10:00 AM", grace_date: null },
        { ass_id: 3, due_date: "07/10/2026 13:00 PM", grace_date: null, issubmitted: "true" }
    ];
    const parsed = parseAssignments(assignments, 77, 9);
    assert.equal(parsed.length, 2);
    assert.equal(parsed.stats.total, 3);
    assert.equal(parsed.stats.parsed, 2);
    assert.equal(parsed.stats.skipped, 1);
    assert.equal(parsed[0].submitted, false);
    assert.equal(parsed[1].submitted, true);
});

test("course boolean strings are interpreted semantically", () => {
    const [course] = parseCourses([{
        crsid: 10, code: "CS", course_status: "false",
        allow_assessment: "0", is_archived: "true"
    }], 9);
    assert.equal(course.active, false);
    assert.equal(course.allowAssessment, false);
    assert.equal(course.archived, true);
});
