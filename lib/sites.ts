/* Site names for display (Rosie 2026-12-02: "show suburb names instead of LOC numbers, across the dashboard").
   Labels only: grouping and filtering stay on LOC # (one site), and no data value changes.
   A suburb with one site reads as the suburb. A suburb with several sites numbers them in LOC order across the
   whole dataset (e.g. "Glenhaven 1", "Glenhaven 2"), so the same site carries the same name on every page. */
import type { Row } from './types';

const NAME = new Map<string, string>();

export function registerSites(rows: Row[]) {
  NAME.clear();
  const subOf = new Map<string, string>();
  for (const r of rows) {
    const loc = r.d['LOC #'], sub = (r.d['Suburb'] ?? '').trim();
    if (loc && sub && !subOf.has(loc)) subOf.set(loc, sub);
  }
  const bySub = new Map<string, string[]>();
  for (const [loc, sub] of subOf) bySub.set(sub, [...(bySub.get(sub) ?? []), loc]);
  for (const [sub, locs] of bySub) {
    locs.sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    locs.forEach((loc, i) => NAME.set(loc, locs.length > 1 ? `${sub} ${i + 1}` : sub));
  }
}

export const siteName = (loc: string) => (!loc || loc === '0' ? 'No site code' : NAME.get(loc) ?? 'Suburb not recorded');
