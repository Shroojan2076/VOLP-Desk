import express from "express";
import { allUsersSync } from "../../sync/sync.js";

const router = express.Router();
let isSyncInProgress = false;
let lastSync = null;

function isVolpAvailable() {
    const hour = Number(new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23"
    }).format(new Date()));
    return hour >= 7;
}

function authorized(req) {
    const expected = process.env.CRON_SECRET;
    const supplied = req.headers["x-cron-secret"] || req.query.secret;
    return Boolean(expected && supplied && supplied === expected);
}

router.get("/", (req, res) => {
    if (!authorized(req)) return res.status(401).json({ success: false, error: "Unauthorized cron trigger." });

    if (!isVolpAvailable()) {
        return res.status(200).json({
            success: true, status: "maintenance_window",
            message: "VOLP maintenance window (12:00 AM–07:00 AM IST); synchronization skipped."
        });
    }

    if (isSyncInProgress) {
        return res.status(200).json({
            success: true, status: "already_running",
            message: "A synchronization run is already in progress."
        });
    }

    // Set the guard synchronously before returning, preventing two requests
    // from racing before the deferred task begins.
    isSyncInProgress = true;
    const startedAt = new Date().toISOString();
    res.status(202).json({
        success: true, status: "sync_started", startedAt,
        message: "Synchronization accepted. Check server logs for the final run summary."
    });

    setImmediate(async () => {
        try {
            lastSync = await allUsersSync();
            console.log("[VOLP Sync] Run finished:", JSON.stringify(lastSync));
        } catch (error) {
            lastSync = {
                status: "FAILED", startedAt, finishedAt: new Date().toISOString(),
                errors: [{ message: error.message }]
            };
            console.error("[VOLP Sync] Run failed:", error);
        } finally {
            isSyncInProgress = false;
        }
    });
});

router.get("/status", (req, res) => {
    if (!authorized(req)) return res.status(401).json({ success: false, error: "Unauthorized cron trigger." });
    return res.status(200).json({
        running: isSyncInProgress,
        lastRun: lastSync
    });
});

export default router;
