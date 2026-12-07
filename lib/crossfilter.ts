/* Click-to-filter: clicking a bar adds a selection that filters every other chart, the cards and the other pages.
   One selection per chart (a new click in the same chart replaces it, the same click removes it); selections from
   different charts combine with AND. The chart that owns a selection keeps all its bars and highlights the chosen one. */
import type { Row } from './types';
import { causeGroup, handledPath, incGroup, incType } from './causes';

export type XF = { chart: string; id: string; label: string; conds: [string, string][] };
export type XCtx = {
  xf: XF[];
  rowsFor: (chart: string) => Row[];
  sel: (chart: string) => XF | undefined;
  toggle: (x: XF) => void;
};

const val = (r: Row, c: string): string => (r.d[c] !== undefined ? r.d[c] : r.m[c] !== undefined && r.m[c] !== null ? String(r.m[c])
  : c === 'Month' ? r.date.slice(0, 7) : c === 'Date' ? r.date
  : c === 'Week' ? (() => { const d = new Date(r.date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); })()
  : c === 'Cause group' ? causeGroup(r.d['Root Cause'] ?? '', r.d['Contributing Cause'] ?? '')
  : c === 'Incident group' ? incGroup(r.d['Incident Category'] ?? '')
  : c === 'Incident type' ? incType(r.d['Contributing Cause'] ?? '')
  : c === 'How handled' ? handledPath(r)
  : ''); // virtual columns: 'Month' (yyyy-mm), 'Week' (its Monday), 'Date' (yyyy-mm-dd), 'Cause group' (grouped contributing cause)

export function applyXF(rows: Row[], xf: XF[], exceptChart?: string): Row[] {
  const cs = xf.filter((x) => x.chart !== exceptChart).flatMap((x) => x.conds);
  if (!cs.length) return rows;
  return rows.filter((r) => cs.every(([c, v]) => val(r, c) === v));
}

export function toggleXF(list: XF[], x: XF): XF[] {
  const cur = list.find((s) => s.chart === x.chart);
  const rest = list.filter((s) => s.chart !== x.chart);
  return cur && cur.id === x.id ? rest : [...rest, x];
}

/* Segment vs whole bar (Rosie 2026-12-07): clicking a bar's label selects the whole bar (id = rowId); clicking one
   segment selects only that segment (id = rowId:segment). Rows other than the selected one fade; inside the selected
   row, the other segments fade. */
export function xfDim(x: XCtx | undefined, chart: string) {
  const id = x?.sel(chart)?.id;
  /* Rosie 2026-12-07: what is selected must stand out, never fade. An item stays lit when it is the selection,
     contains it (a bar whose segment is picked) or sits inside it (sites of a picked area). Ids nest with ':'. */
  const lit = (a: string) => !id || id === a || id.startsWith(a + ':') || a.startsWith(id + ':');
  const row = (rowId: string) => !lit(rowId);
  const seg = (rowId: string, k: string) => !lit(`${rowId}:${k}`);
  return { row, seg };
}
