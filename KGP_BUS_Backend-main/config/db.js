import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const { Pool } = pg;
// Schema initialization and the session search path require a direct connection.
const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const ssl = process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined;
const pool = new Pool({
    ...(connectionString ? { connectionString } : {
        database: process.env.DB_NAME,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        host: process.env.DB_HOST,
        port: process.env.DB_PORT
    }),
    ssl,
    options: '-c search_path=kgp_bus_track',
    max: process.env.VERCEL ? 4 : 10,
    connectionTimeoutMillis: 10000
});

pool.on('error', (error) => {
    console.error('PostgreSQL idle connection error:', error.message);
});

const connectDB = async () => {
    const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await client.query("SELECT pg_advisory_xact_lock(hashtext('kgp_bus_track.schema'))");
        await client.query(schema);
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }

    const { createAdminUser } = await import('./createAdminUser.js');
    await createAdminUser();

    const { initLocationCleanup } = await import('./locationCleanup.js');
    initLocationCleanup();
    console.log('PostgreSQL connected and schema initialized');
};

export { pool, connectDB };
