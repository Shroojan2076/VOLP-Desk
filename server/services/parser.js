import { parseVOLPDateTime } from "./date.js";

function parseBoolean(value, fallback = false) {
    if (value === null || value === undefined) return fallback;
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    if (typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        if (["true", "1", "yes", "y", "active"].includes(normalized)) return true;
        if (["false", "0", "no", "n", "inactive", ""].includes(normalized)) return false;
    }
    return fallback;
}

function parseNumber(value, fallback = null) {
    if (value === null || value === undefined || value === "") return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function parseOneAssignment(item, courseId, userId) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new Error("Assignment is not an object");
    }
    if (item.ass_id === null || item.ass_id === undefined || item.ass_id === "") {
        throw new Error("Assignment is missing ass_id");
    }

    let dueDate;
    let graceDate;
    try {
        dueDate = parseVOLPDateTime(item.due_date);
    } catch (error) {
        throw new Error("Invalid due_date: " + error.message);
    }
    try {
        graceDate = parseVOLPDateTime(item.grace_date);
    } catch (error) {
        throw new Error("Invalid grace_date: " + error.message);
    }

    return {
        userId,
        assignmentId: item.ass_id,
        courseId,
        marks: parseNumber(item.weightage, 0),
        submitted: parseBoolean(item.issubmitted),
        question: item.question ?? null,
        dueDate,
        graceDate,
        graded: parseBoolean(item.graded),
        evaluated: parseBoolean(item.isevaluated),
        score: parseNumber(item.obtained_marks),
        submissionFile: item.submitted_answer_file_name ?? null,
        submissionPath: item.submitted_answer_file_path ?? null
    };
}

/**
 * Returns an array for backwards compatibility. Non-enumerable stats expose
 * rejected-record counts to the sync orchestrator without changing DB payloads.
 */
export function parseAssignments(assignments, courseId, userId) {
    if (!Array.isArray(assignments)) {
        console.warn("[Parser] Expected assignments array for course " + courseId);
        const empty = [];
        Object.defineProperty(empty, "stats", {
            value: { total: 0, parsed: 0, skipped: 0, errors: [] }
        });
        return empty;
    }

    const parsed = [];
    const errors = [];
    assignments.forEach((item, index) => {
        try {
            parsed.push(parseOneAssignment(item, courseId, userId));
        } catch (error) {
            const failure = {
                index,
                assignmentId: item?.ass_id ?? null,
                reason: error.message
            };
            errors.push(failure);
            console.warn("[Parser] Skipping malformed assignment", {
                courseId, userId, ...failure
            });
        }
    });

    Object.defineProperty(parsed, "stats", {
        value: {
            total: assignments.length,
            parsed: parsed.length,
            skipped: errors.length,
            errors
        }
    });
    return parsed;
}

export function parseCourses(courses, userId) {
    if (!Array.isArray(courses)) {
        console.warn("[Parser] Expected courses array for user " + userId);
        return [];
    }

    const parsed = [];
    const errors = [];
    courses.forEach((item, index) => {
        try {
            if (!item || typeof item !== "object" || Array.isArray(item) ||
                item.crsid === null || item.crsid === undefined) {
                throw new Error("Invalid course record or missing crsid");
            }
            parsed.push({
                userId,
                courseId: item.crsid,
                courseOfferingLearnerId: item.colid ?? null,
                code: item.code ?? String(item.crsid),
                name: item.course?.course_name ?? item.code ?? "Unnamed Course",
                description: item.description ?? null,
                professor: item.inst ?? null,
                lastSeen: item.lastseen ?? null,
                progress: parseNumber(item.progress, 0),
                active: parseBoolean(item.course_status),
                allowAssessment: parseBoolean(item.allow_assessment),
                archived: parseBoolean(item.is_archived)
            });
        } catch (error) {
            errors.push({ index, reason: error.message });
            console.warn("[Parser] Skipping malformed course at index " + index + ": " + error.message);
        }
    });
    Object.defineProperty(parsed, "stats", { value: { total: courses.length, parsed: parsed.length, skipped: errors.length, errors } });
    return parsed;
}

export function parseUsers(users) {
    if (!Array.isArray(users)) {
        console.warn("[Parser] Expected users array");
        return [];
    }

    const parsed = [];
    const errors = [];
    users.forEach((item, index) => {
        if (!item || typeof item !== "object" || item.id === null || item.id === undefined) {
            errors.push({ index, reason: "Invalid user record or missing id" });
            console.warn("[Parser] Skipping malformed user at index " + index);
            return;
        }
        parsed.push({
            id: item.id,
            email: item.email,
            password: item.password_hash,
            firstName: item.first_name ?? null,
            lastName: item.last_name ?? null,
            isActive: parseBoolean(item.is_active),
            createdAt: item.created_at ?? null,
            updatedAt: item.updated_at ?? null
        });
    });
    Object.defineProperty(parsed, "stats", { value: { total: users.length, parsed: parsed.length, skipped: errors.length, errors } });
    return parsed;
}

export { parseBoolean, parseNumber };
