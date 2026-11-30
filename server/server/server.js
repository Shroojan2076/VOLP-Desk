import express from "express";
import rateLimit from "express-rate-limit";
import reSyncRouter from "./routes/resync.js";
import authRouter from "./routes/auth.js";
import fetchRouter from "./routes/fetch.js";
import NotifyRouter from "./routes/notify.js";
import pool from "../db/database.js";
import { runMigrations } from "../db/migrations.js";
import { config } from "dotenv";
import cors from "cors";

config();

const requiredEnv = ["DATABASE_URL", "JWT_SECRET", "CRON_SECRET"];
const missingEnv = requiredEnv.filter(key => !process.env[key]?.trim());
if (missingEnv.length) {
    throw new Error("[Startup] Missing required environment variables: " + missingEnv.join(", "));
}
if (process.env.JWT_SECRET.length < 32) {
    throw new Error("[Startup] JWT_SECRET must contain at least 32 characters.");
}
if (process.env.CRON_SECRET.length < 24) {
    throw new Error("[Startup] CRON_SECRET must contain at least 24 characters.");
}

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(express.json({ limit: "1mb" }));
app.use(cors());

app.get("/api/health", async (req, res) => {
    try {
        await pool.query("SELECT 1");
        res.status(200).json({
            status: "online",
            database: "connected",
            host: req.get("host") || "localhost",
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error("[Health] Database readiness check failed:", error.message);
        res.status(503).json({
            status: "degraded",
            database: "unavailable",
            timestamp: new Date().toISOString()
        });
    }
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many authentication attempts. Please try again after 15 minutes." }
});

const fetchLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 150,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many requests. Please slow down." }
});

app.use("/api/auth", authLimiter, authRouter);
app.use("/api/fetch", fetchLimiter, fetchRouter);
app.use("/api/resync", reSyncRouter);
app.use("/api/notify", NotifyRouter);

let server;
let shuttingDown = false;

async function start() {
    await runMigrations();
    await pool.query("SELECT 1");
    server = app.listen(port, () => {
        console.log("[Startup] Server listening on port " + port + ".");
        console.log("[Startup] Database migrations verified; readiness checks enabled.");
    });
}

async function gracefulShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log("[Lifecycle] Received " + signal + "; draining HTTP and database connections.");
    const forceExit = setTimeout(() => {
        console.error("[Lifecycle] Shutdown timed out after 10 seconds.");
        process.exit(1);
    }, 10000);
    forceExit.unref();

    try {
        if (server) await new Promise(resolve => server.close(resolve));
        await pool.end();
        clearTimeout(forceExit);
        console.log("[Lifecycle] Shutdown completed.");
        process.exit(0);
    } catch (error) {
        console.error("[Lifecycle] Shutdown failed:", error.message);
        process.exit(1);
    }
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

start().catch(async error => {
    console.error("[Startup] Application startup failed:", error);
    try { await pool.end(); } catch {}
    process.exit(1);
});
