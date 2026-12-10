import bcrypt from 'bcrypt';
import { pool } from './db.js';

export async function createAdminUser() {
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;
    if (!email && !password) return;
    if (!email || !password || password.length < 12 || Buffer.byteLength(password) > 72) {
        throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters and at most 72 bytes.');
    }

    const existing = await pool.query('SELECT role FROM users WHERE email = $1', [email]);
    if (existing.rows[0]?.role === 'admin') return;
    if (existing.rows.length) throw new Error('ADMIN_EMAIL is already in use by a non-admin account.');

    const hash = await bcrypt.hash(password, 12);
    const created = await pool.query(
        'INSERT INTO users (username, email, password, role) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING RETURNING id',
        ['admin', email, hash, 'admin']
    );
    if (created.rowCount) console.log('Bootstrap admin created');
    else throw new Error('ADMIN_EMAIL was registered during bootstrap. Check the account before restarting.');
}
