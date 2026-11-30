import { login, getCourses, getAssignments } from "../api/api.js";
import { fetchAllUsers } from "../db/fetchFromDatabase.js";
import { saveAssignment, saveCourse, recordAuthFailure, resetAuthFailure } from "../db/saveToDatabase.js";
import { parseAssignments, parseCourses, parseUsers } from "../services/parser.js";
import { config } from "dotenv";
import { deriveSyncStatus } from "./status.js";
config();

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const jitter = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function createSummary() {
    return {
        status: "SUCCESS", startedAt: new Date().toISOString(), finishedAt: null,
        users: { total: 0, succeeded: 0, partial: 0, failed: 0, skippedMalformed: 0 },
        courses: { total: 0, succeeded: 0, partial: 0, failed: 0, skippedMalformed: 0 },
        assignments: { fetched: 0, parsed: 0, skippedMalformed: 0, saved: 0, failedToSave: 0 },
        errors: []
    };
}

function finalizeSummary(summary) {
    summary.finishedAt = new Date().toISOString();
    summary.status = deriveSyncStatus(summary);
    return summary;
}

export async function allUsersSync() {
    const summary = createSummary();
    console.log("[Sync] Starting synchronization.");
    let users;
    try {
        const rawUsers = await fetchAllUsers();
        users = parseUsers(rawUsers);
        summary.users.total = rawUsers.length;
        summary.users.skippedMalformed = users.stats?.skipped ?? 0;
    } catch (error) {
        summary.errors.push({ scope: "database.fetch_users", message: error.message });
        summary.status = "FAILED";
        return finalizeSummary(summary);
    }

    for (const [index, user] of users.entries()) {
        try {
            const result = await singleUserSync(user);
            if (result.status === "SUCCESS") summary.users.succeeded++;
            else if (result.status === "FAILED") summary.users.failed++;
            else summary.users.partial++;
            summary.courses.total += result.courses.total;
            summary.courses.succeeded += result.courses.succeeded;
            summary.courses.partial += result.courses.partial;
            summary.courses.failed += result.courses.failed;
            summary.courses.skippedMalformed += result.courses.skippedMalformed || 0;
            for (const key of Object.keys(summary.assignments)) {
                summary.assignments[key] += result.assignments[key] || 0;
            }
            summary.errors.push(...result.errors.map(error => ({ user: user.email, ...error })));
        } catch (error) {
            summary.users.failed++;
            summary.errors.push({ scope: "user.sync", email: user.email, userId: user.id, message: error.message });
            console.error("[Sync] User failed:", user.email, error.message);
        }
        if (index < users.length - 1) await delay(jitter(500, 1000));
    }

    finalizeSummary(summary);
    console.log("[Sync] Finished:", JSON.stringify(summary));
    return summary;
}

export async function singleUserSync(user, existingAuth = null) {
    const result = {
        status: "SUCCESS",
        courses: { total: 0, succeeded: 0, partial: 0, failed: 0, skippedMalformed: 0 },
        assignments: { fetched: 0, parsed: 0, skippedMalformed: 0, saved: 0, failedToSave: 0 },
        errors: []
    };

    let auth;
    try {
        auth = existingAuth || await login(user.email, user.password);
    } catch (error) {
        if (user.id) await recordAuthFailure(user.id, error.message);
        throw new Error("VOLP authentication request failed: " + error.message, { cause: error });
    }
    if (!auth || auth.status !== 200) {
        if (user.id) await recordAuthFailure(user.id, "VOLP authentication failed: " + (auth?.status ?? "unknown"));
        throw new Error("VOLP authentication failed for " + user.email);
    }
    if (user.id) await resetAuthFailure(user.id);

    const courseResult = await courseSync(auth, user.id);
    result.courses = courseResult.courses;
    result.assignments = courseResult.assignments;
    result.errors = courseResult.errors;
    const courseIssues = result.courses.failed || result.courses.partial || result.courses.skippedMalformed ||
        result.assignments.skippedMalformed || result.assignments.failedToSave || result.errors.length;
    if (courseIssues) {
        result.status = result.courses.succeeded + result.courses.partial > 0
            ? "PARTIAL_SUCCESS" : "FAILED";
    }
    return result;
}

export async function courseSync(auth, userId) {
    const result = {
        courses: { total: 0, succeeded: 0, partial: 0, failed: 0 },
        assignments: { fetched: 0, parsed: 0, skippedMalformed: 0, saved: 0, failedToSave: 0 },
        errors: []
    };

    let rawCourses;
    try {
        rawCourses = await getCourses(auth);
    } catch (error) {
        result.errors.push({ scope: "volp.fetch_courses", message: error.message, userId });
        result.courses.failed++;
        return result;
    }

    const courses = parseCourses(rawCourses, userId);
    result.courses.total = rawCourses.length;
    result.courses.skippedMalformed = courses.stats?.skipped ?? 0;
    for (const [index, course] of courses.entries()) {
        try {
            await saveCourse(course);
        } catch (error) {
            result.courses.failed++;
            result.errors.push({ scope: "database.save_course", message: error.message, userId, courseId: course.courseId });
            continue;
        }

        await delay(jitter(300, 600));
        const assignmentResult = await assignmentSync(course, auth, userId);
        for (const key of Object.keys(result.assignments)) {
            result.assignments[key] += assignmentResult.assignments[key] || 0;
        }
        result.errors.push(...assignmentResult.errors);
        if (assignmentResult.failed || assignmentResult.assignments.failedToSave ||
            assignmentResult.assignments.skippedMalformed) result.courses.partial++;
        else result.courses.succeeded++;

        if (index < courses.length - 1) await delay(jitter(100, 250));
    }
    return result;
}

export async function assignmentSync(course, auth, userId) {
    const result = {
        failed: false,
        assignments: { fetched: 0, parsed: 0, skippedMalformed: 0, saved: 0, failedToSave: 0 },
        errors: []
    };
    let rawAssignments;
    try {
        rawAssignments = await getAssignments(course, auth);
    } catch (error) {
        result.failed = true;
        result.errors.push({ scope: "volp.fetch_assignments", message: error.message, userId, courseId: course.courseId });
        return result;
    }

    result.assignments.fetched = rawAssignments.length;
    const assignments = parseAssignments(rawAssignments, course.courseId, userId);
    result.assignments.parsed = assignments.length;
    result.assignments.skippedMalformed = assignments.stats?.skipped ?? 0;

    for (const assignment of assignments) {
        try {
            await saveAssignment(assignment);
            result.assignments.saved++;
        } catch (error) {
            result.assignments.failedToSave++;
            result.errors.push({
                scope: "database.save_assignment", message: error.message,
                userId, courseId: course.courseId, assignmentId: assignment.assignmentId
            });
        }
    }
    return result;
}
