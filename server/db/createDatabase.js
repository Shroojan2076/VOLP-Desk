import pool from "./database.js";
import { runMigrations } from "./migrations.js";

try {
    await runMigrations();
    console.log("[Database] Schema initialization completed.");
} catch (error) {
    console.error("[Database] Schema initialization failed:", error);
    process.exitCode = 1;
} finally {
    await pool.end();
}
