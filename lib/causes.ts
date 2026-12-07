/* Contributing cause, grouped for display (Rosie 2026-11-27).
   Labels only: the data file keeps every original value and no count changes. Same-meaning labels are merged
   (e.g. three "failed to arm / disarm" labels, three "access assistance" labels), and the catch-all labels
   (Miscellaneous, Misc, Other, Not recorded, "Misc - No cause apparent") read "Not specified" inside a cause that
   has its own meaning (Human, Device, Environment, Site). Inside the Miscellaneous and Not recorded root causes,
   "Misc - No cause apparent" stays as "No cause apparent", because that is what those alarms are. */

import type { Row } from './types';

const CATCH_ALL = new Set(['Miscellaneous', 'Misc', 'Other', 'Not recorded', '', 'Misc - No cause apparent']);

const MERGE: [RegExp, string][] = [
  [/failed to arm/i, 'Failed to arm / disarm site'], // staff, cleaner and contractor labels; the tooltip lists them
  [/^Likely cause - /i, 'Likely staff, contractor or tech on site'],
  [/^(Door left open|Gauge House door left open|Gate left open)/i, 'Door or gate left open / unlocked'],
  [/^Access Assistance Request/i, 'Access assistance request'],
  [/^Known faulty zone/i, 'Known faulty zone'],
  [/^(Communication Trouble|SEC System - Communication Fault|Offline)$/i, 'Communication fault / offline'],
  [/^(Fauna|Pestilence)$/i, 'Animals and pests'],
  [/^Maintenance - (Door|Gate)/i, 'Maintenance: door or gate'],
  [/Obstructed \/ interfered with/i, 'Obstructed / interfered with'],
  [/^(Misc - Closing Advice|Miscellaneous Notification)$/i, 'Notification or closing advice'],
  [/^Non Specific Device fault$/i, 'Device fault (unspecified)'],
];

export function causeGroup(root: string, raw: string): string {
  const c = (raw ?? '').trim();
  if (CATCH_ALL.has(c)) {
    if ((root === 'Miscellaneous' || root === 'Not recorded' || !root) && c === 'Misc - No cause apparent') return 'No cause apparent';
    return 'Not specified';
  }
  for (const [re, label] of MERGE) if (re.test(c)) return label;
  return c;
}

/* Incident category, grouped for display (Rosie 2026-11-27). Labels only; the data keeps every original value. */
export const INC_GROUPS: { k: string; col: string; test: (c: string) => boolean }[] = [
  { k: 'Human', col: '#E8590C', test: (c) => c === 'HUMAN' },
  { k: 'Miscellaneous', col: 'var(--series-1)', test: (c) => c === 'Miscellaneous' },
  { k: 'Policy breach', col: '#7C3AED', test: (c) => c.startsWith('Policy') },
  { k: 'Environment', col: '#0D9488', test: (c) => c === 'ENVIRONMENT' },
  { k: 'Damage or break-in', col: '#D97706', test: (c) => /fence|graffiti|window|break|amenit/i.test(c) },
  { k: 'Not recorded', col: 'var(--fill4)', test: () => true },
];
export const incGroup = (c: string) => INC_GROUPS.find((g) => g.test(c || 'Not recorded'))!.k;

/* What counts as an incident on the dashboard (Rosie 2026-12-06): Incident = 1 AND a contributing cause that is either
   a security event or a site left unsecured. Everything else (MW Tasking / Special Request, no cause apparent, staff on
   site, weather, failed to arm, likely staff, accidental damage, not recorded, other) is left out of every incident count.
   A filter only: the data file keeps the values. */
export const TASKING_CAUSE = 'MW Tasking / Special Request';
export const SECURITY_CAUSES = ['Trespass - Unauthorised Entry', 'Malicious/Vandalism Damage', 'Suspicious Activity', 'Theft'];
export const UNSECURED_CAUSES = ['Door left open/unlocked', 'Gauge House door left open/unsecured', 'Gate left open/unlocked - Manual',
  'Unsecured MW Truck/s', 'Unsecured MW Vehicle/s', 'Depot Roller Door open/unsecured'];
const COUNTED = new Set([...SECURITY_CAUSES, ...UNSECURED_CAUSES]);
export const isIncident = (r: Row) => (r.m['Incident'] ?? 0) > 0 && COUNTED.has((r.d['Contributing Cause'] ?? '').trim());

/* Incident type, the one split used on every page (Rosie 2026-12-07): security event or site left unsecured,
   from the contributing cause (same rule as isIncident). Labels only. */
export const INC_TYPES: { k: 'Security' | 'Site left unsecured'; col: string }[] = [
  { k: 'Security', col: '#8E1B1B' },
  { k: 'Site left unsecured', col: '#F4B740' },
];
export const incType = (contributing: string): 'Security' | 'Site left unsecured' => (SECURITY_CAUSES.includes((contributing ?? '').trim()) ? 'Security' : 'Site left unsecured');

/* How an incident was found and handled (Operations chart 4, Rosie 2026-12-07). '' for a row that is not an incident. */
export function handledPath(r: Row): string {
  if (!isIncident(r)) return '';
  if ((r.m['Alarm Record'] ?? 0) > 0) {
    if (!((r.m['Alarm Dispatch'] ?? 0) > 0)) return 'No patrol sent';
    if (!((r.m['KPI Measured'] ?? 0) > 0)) return 'Patrol sent, no KPI result';
    return (r.m['KPI Met'] ?? 0) > 0 ? 'Patrol on site within target' : 'Patrol arrived after target';
  }
  return r.d['Work Type'] === 'Tasking' ? 'Routine patrol' : r.d['Work Type'] === 'Call/other' ? 'Call or other report' : 'Not recorded';
}

/* Alarm cause as the SRC records it (Root Cause), grouped as on Ops chart 2; shared with the Filters drawer (Rosie 2026-12-07) */
export const ALARM_CAUSES: { k: string; col: string }[] = [
  { k: 'HUMAN', col: '#E8590C' }, { k: 'ENVIRONMENT', col: '#0D9488' }, { k: 'DEVICE', col: '#7C3AED' },
  { k: 'SITE', col: '#D97706' }, { k: 'Miscellaneous', col: 'var(--series-1)' }, { k: 'Other or not recorded', col: 'var(--fill4)' },
];
export const alarmCause = (r: Row) => { const c = r.d['Root Cause']; return ALARM_CAUSES.some((o) => o.k === c) ? c : 'Other or not recorded'; };
export const causeLabel = (k: string) => (k === k.toUpperCase() ? k.charAt(0) + k.slice(1).toLowerCase() : k);
