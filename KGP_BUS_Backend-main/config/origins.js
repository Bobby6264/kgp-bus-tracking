import 'dotenv/config';

const origins = new Set((process.env.ALLOWED_ORIGINS || process.env.FRONTEND_URL_LOCAL || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, '')));

export const isAllowedOrigin = (origin) => !origin || origins.has(origin);
