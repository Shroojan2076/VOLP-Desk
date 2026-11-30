import pool from "./database.js";

const migrations = [
    {
        version: 1,
        name: "create_core_schema",
        sql: `
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                email VARCHAR(255) NOT NULL UNIQUE,
                password_hash VARCHAR(255) NOT NULL,
                first_name VARCHAR(100),
                last_name VARCHAR(100),
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS courses (
                id SERIAL PRIMARY KEY,
                user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                course_id INT NOT NULL,
                course_offering_learner_id INT,
                code VARCHAR(255) NOT NULL,
                name VARCHAR(255) NOT NULL,
                description TEXT,
                professor VARCHAR(255),
                last_seen TIMESTAMPTZ,
                progress NUMERIC(5, 2) DEFAULT 0.0,
                active BOOLEAN DEFAULT TRUE,
                allow_assessment BOOLEAN DEFAULT TRUE,
                archived BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                last_synced_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_user_course UNIQUE (user_id, course_id)
            );

            CREATE TABLE IF NOT EXISTS assignments (
                id SERIAL PRIMARY KEY,
                user_id INT NOT NULL,
                assignment_id INT NOT NULL,
                course_id INT NOT NULL,
                marks NUMERIC(5, 2),
                submitted BOOLEAN DEFAULT FALSE,
                question TEXT,
                due_date TIMESTAMPTZ,
                grace_date TIMESTAMPTZ,
                graded BOOLEAN DEFAULT FALSE,
                evaluated BOOLEAN DEFAULT FALSE,
                score NUMERIC(5, 2),
                submission_file VARCHAR(255),
                submission_path TEXT,
                created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                last_synced_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_user_assignment UNIQUE (user_id, assignment_id),
                CONSTRAINT fk_assignment_course FOREIGN KEY (user_id, course_id)
                    REFERENCES courses(user_id, course_id) ON DELETE CASCADE,
                CONSTRAINT fk_assignment_user FOREIGN KEY (user_id)
                    REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_assignments_pending_deadlines
                ON assignments (due_date ASC) WHERE submitted = FALSE;
            CREATE INDEX IF NOT EXISTS idx_assignments_user_course
                ON assignments (user_id, course_id);
        `
    },
    {
        version: 2,
        name: "add_auth_failure_tracking",
        sql: `
            ALTER TABLE users
                ADD COLUMN IF NOT EXISTS auth_failure_count INT NOT NULL DEFAULT 0;
            ALTER TABLE users
                ADD COLUMN IF NOT EXISTS auth_error_message TEXT DEFAULT NULL;
            UPDATE users SET auth_failure_count = 0 WHERE auth_failure_count IS NULL;
        `
    }
];

/**
 * Apply ordered, transactional migrations. The advisory lock prevents two
 * Render instances from applying the same migration concurrently.
 */
export async function runMigrations() {
    const client = await pool.connect();
    try {
        await client.query("SELECT pg_advisory_lock($1)", [734219806]);
        await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);

        const appliedResult = await client.query("SELECT version FROM schema_migrations");
        const applied = new Set(appliedResult.rows.map(row => Number(row.version)));

        for (const migration of migrations) {
            if (applied.has(migration.version)) continue;

            console.log("[Migrations] Applying", migration.version, migration.name);
            await client.query("BEGIN");
            try {
                await client.query(migration.sql);
                await client.query(
                    "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
                    [migration.version, migration.name]
                );
                await client.query("COMMIT");
                console.log("[Migrations] Applied", migration.version, migration.name);
            } catch (error) {
                await client.query("ROLLBACK");
                throw new Error("Migration " + migration.version + " (" + migration.name + ") failed: " + error.message, { cause: error });
            }
        }
        console.log("[Migrations] Database schema is up to date.");
    } finally {
        try {
            await client.query("SELECT pg_advisory_unlock($1)", [734219806]);
        } catch (error) {
            console.warn("[Migrations] Could not release advisory lock:", error.message);
        }
        client.release();
    }
}
