import fs from 'node:fs';
import path from 'node:path';

// Lokale .env laden (Node 22 kann das selbst). Produktiv kommt die Umgebung von systemd.
if (fs.existsSync('.env')) {
  process.loadEnvFile('.env');
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function optionalInt(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : undefined;
}

export const env = {
  isProduction: process.env.NODE_ENV === 'production',
  port: optionalInt(process.env.PORT),
  host: process.env.HOST || undefined,
  adminPassword: process.env.ADMIN_PASSWORD || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  allowedClientNetworks: list(process.env.ALLOWED_CLIENT_NETWORKS),
  trustProxy: process.env.TRUST_PROXY || '',
  logLevel: (process.env.LOG_LEVEL || 'info') as 'debug' | 'info' | 'warn' | 'error',
};
