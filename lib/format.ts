import type { Format } from './config';

const NF = new Map<number, Intl.NumberFormat>();
export function vi(n: number, d = 0): string {
  if (!Number.isFinite(n)) return '—';
  let f = NF.get(d);
  if (!f) {
    f = new Intl.NumberFormat('en-AU', { minimumFractionDigits: d, maximumFractionDigits: d });
    NF.set(d, f);
  }
  return f.format(n);
}

export function money(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return 'A$' + vi(n / 1e6, 2) + 'M';
  if (a >= 1e4) return 'A$' + vi(n / 1e3, 1) + 'k';
  return 'A$' + vi(n, a < 1000 ? 2 : 0);
}
export const pct = (n: number, d = 1): string => (Number.isFinite(n) ? vi(n * 100, d) + '%' : '—');
export const xx = (n: number): string => (Number.isFinite(n) ? vi(n, 2) + 'x' : '—');

export function fmt(format: Format, n: number): string {
  if (format === 'money') return money(n);
  if (format === 'pct') return pct(n);
  if (format === 'x') return xx(n);
  if (format === 'dec') return vi(n, 2);
  return vi(Math.round(n));
}

/* ── Ngày ─────────────────────────────────────────────────────────────────
   Ngày luôn là chuỗi ISO 'yyyy-mm-dd' và tính bằng UTC. new Date('05/02/2026') đọc thành 2 tháng 5. */
export const DAY = 86_400_000;
export function isoToUtc(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
export const utcToIso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const isoAt = (from: string, t: number): string => utcToIso(isoToUtc(from) + t * DAY);
export const ddmm = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const ddmmyyyy = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/* ── Sydney local time (handles daylight saving) ─────────────────────────── */
const WDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const p2 = (n: number): string => String(n).padStart(2, '0');
function sydOffsetMs(at: number = Date.now()): number {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(at));
  const g = (t: string) => Number(parts.find((x) => x.type === t)?.value ?? 0);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute')) - Math.floor(at / 60000) * 60000;
}
export const nowVN = (): Date => new Date(Date.now() + sydOffsetMs());
export function greetVN(d: Date = nowVN()): string {
  const h = d.getUTCHours();
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 18) return 'Good afternoon';
  return 'Good evening';
}
export const todayVN = (d: Date = nowVN()): string =>
  `${WDAY[d.getUTCDay()]}, ${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
export const clockVN = (d: Date = nowVN()): string => `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
export const clockOf = (iso: string): string => clockVN(new Date(new Date(iso).getTime() + sydOffsetMs(new Date(iso).getTime())));
