export function deriveSyncStatus(summary) {
    const hasHardFailures =
        (summary.users?.failed || 0) > 0 ||
        (summary.courses?.failed || 0) > 0 ||
        (summary.assignments?.failedToSave || 0) > 0;
    const hasPartialResults =
        (summary.users?.partial || 0) > 0 ||
        (summary.courses?.partial || 0) > 0 ||
        (summary.assignments?.skippedMalformed || 0) > 0;

    if (!hasHardFailures && !hasPartialResults) return "SUCCESS";
    return (summary.users?.succeeded || 0) + (summary.users?.partial || 0) > 0
        ? "PARTIAL_SUCCESS"
        : "FAILED";
}
