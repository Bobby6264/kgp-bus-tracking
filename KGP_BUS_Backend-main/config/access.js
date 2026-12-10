import 'dotenv/config';

const configuredEmails = process.env.PRIVATE_ACCOUNT_EMAILS;
const allowedEmails = new Set((configuredEmails || '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean));

export const privateAccess = configuredEmails !== undefined;
export const isAllowedAccount = (email) =>
    typeof email === 'string' && (!privateAccess || allowedEmails.has(email.trim().toLowerCase()));
