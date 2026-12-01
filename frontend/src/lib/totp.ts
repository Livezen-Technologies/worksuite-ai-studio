import qrcode from 'qrcode-generator';

/**
 * Helpers for adding an authenticator app. Everything here runs in the browser: the QR code is drawn locally from
 * the otpauth:// URI, so the secret never goes to a QR service or anywhere else.
 */

/** The set-up key in groups of four, the way authenticator apps print it ("ABCD EFGH …"). */
export const groupKey = (secret: string) => secret.replace(/\s+/g, '').match(/.{1,4}/g)?.join(' ') ?? '';

/** QR modules for `text` as one SVG path (error correction M, a 4-module quiet zone). */
export function qrPath(text: string): { size: number; d: string } {
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return { size: n + 8, d };
}

/** Milliseconds to add to this device's clock to get the server's, from a `server_time` (Unix seconds) just received. */
export const clockOffset = (serverTime: unknown, now = Date.now()): number => {
  const t = Number(serverTime);
  return Number.isFinite(t) && t > 0 ? t * 1000 - now : 0;
};

/** Seconds left in the current code window (1…period), on the server's clock. */
export const secondsLeft = (now: number, offsetMs: number, period = 30): number => {
  const s = Math.floor((now + offsetMs) / 1000);
  return period - (s % period);
};

/** The server's time now as HH:MM:SS on this device's time zone, to set beside the phone's clock. */
export const serverClock = (now: number, offsetMs: number): string =>
  new Date(now + offsetMs).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Phones say "Set automatically" in different places; one line each for the two that matter. */
export const CLOCK_HELP = 'iPhone: Settings › General › Date & Time › Set Automatically. Android: Settings › System › Date & time › Set time automatically.';
