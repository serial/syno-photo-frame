import type { ErrorEntry } from '../../shared/types.js';

type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const MAX_ERRORS = 25;

const recent: ErrorEntry[] = [];

/** Entfernt Freigabe-Passphrasen, Session-IDs und Passwörter aus Logtexten. */
export function redact(text: string): string {
  return text
    .replace(/(\/mo\/sharing\/)[A-Za-z0-9_-]+/g, '$1***')
    .replace(/((?:passphrase|_sharing_id|sharing_id|password|passwd|sharing_sid)=)[^&\s"]+/gi, '$1***')
    .replace(/("(?:passphrase|password|sharing_link)"\s*:\s*")[^"]*/gi, '$1***');
}

function format(args: unknown[]): string {
  return redact(
    args
      .map((a) => {
        if (a instanceof Error) return a.message;
        if (typeof a === 'string') return a;
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      })
      .join(' '),
  );
}

function threshold(): number {
  const lvl = (process.env.LOG_LEVEL || 'info') as Level;
  return ORDER[lvl] ?? ORDER.info;
}

function write(level: Level, args: unknown[]) {
  if (ORDER[level] < threshold()) return;
  const msg = format(args);
  // systemd/journald versieht Zeilen selbst mit Zeitstempel; lokal hilft er trotzdem.
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${msg}`;
  if (level === 'error' || level === 'warn') {
    console.error(line);
    recent.unshift({ at: new Date().toISOString(), message: `[${level}] ${msg}` });
    if (recent.length > MAX_ERRORS) recent.length = MAX_ERRORS;
  } else {
    console.log(line);
  }
}

export const log = {
  debug: (...a: unknown[]) => write('debug', a),
  info: (...a: unknown[]) => write('info', a),
  warn: (...a: unknown[]) => write('warn', a),
  error: (...a: unknown[]) => write('error', a),
  recentErrors: (): ErrorEntry[] => [...recent],
};
