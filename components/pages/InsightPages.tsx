/* Custom pages for the patrol capacity story (not part of the skill template).
   Every number is computed from the rows read from the Google Sheet / CSV, after the date and provider filters. */
'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { fmt, isoAt, pct, vi } from '@/lib/format';
import type { Layout } from '@/lib/tokens';
import { siteName } from '@/lib/sites';
import type { Row } from '@/lib/types';
import { ChartCard } from '../ChartCard';
import { RankBars } from '../charts/RankBars';
import { Icon } from '../Icon';
import { changeOf, MIN_N } from '../KpiBand';
import { causeGroup, incType, INC_TYPES, isIncident } from '@/lib/causes';
import { xfDim, type XCtx, type XF } from '@/lib/crossfilter';

/* ── helpers ─────────────────────────────────────────────────────────────── */
const sum = (rows: Row[], c: string): number => rows.reduce((a, r) => a + (r.m[c] ?? 0), 0);
const ratio = (n: number, d: number): number => (d ? n / d : NaN);
const share = (rows: Row[]) => ratio(sum(rows, 'Contractor Alarm'), sum(rows, 'Alarm Dispatch'));
/* contractor invoice cost of alarm dispatches only (excludes contractor tasking jobs) */
const alarmCost = (rows: Row[]) => rows.reduce((a, r) => a + ((r.m['Contractor Alarm'] ?? 0) > 0 ? (r.m['Invoice Amount (ex GST)'] ?? 0) : 0), 0);
const sla = (rows: Row[]) => ratio(sum(rows, 'KPI Met'), sum(rows, 'KPI Measured'));
const median = (v: number[]): number => {
  const a = v.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY3 = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/* SR2 nominal roster: Sat, Sun, Mon 12:00–24:00 · Tue–Fri 16:00–04:00 next day (so 00–04 on Wed–Sat). */
const sr2On = (dayIdx: number, h: number): boolean =>
  ([5, 6, 0].includes(dayIdx) && h >= 12) || ([1, 2, 3, 4].includes(dayIdx) && h >= 16) || ([2, 3, 4, 5].includes(dayIdx) && h < 4);
const colorScale = (v: number): string =>
  Number.isFinite(v) ? `color-mix(in srgb, var(--brand) ${Math.round(8 + v * 82)}%, var(--card))` : 'var(--sub)';
/* label width from the real font, so a bar never starts under its label (Rosie 2026-12-07: more gap) */
let _cv: CanvasRenderingContext2D | null = null;
const textW = (t: string, size: number, weight = 600) => {
  if (typeof document !== 'undefined') { _cv = _cv ?? document.createElement('canvas').getContext('2d');
    if (_cv) { _cv.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`; return _cv.measureText(t).width; } }
  return t.length * size * 0.58;
};
const LAB_GAP = 14;
const PROV_COLOR: Record<string, string> = { Internal: 'var(--series-1)', Patis: 'var(--series-2)', Ozy: 'var(--series-3)' };

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'bad' | 'good' }) {
  return (
    <div style={{ background: 'var(--sub)', borderRadius: 10, padding: '12px 14px', flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 12, color: 'var(--ink3)' }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 600, color: tone === 'bad' ? 'var(--bad)' : 'var(--ink)', lineHeight: 1.3 }}>{value}</div>
      {note && <div style={{ fontSize: 11.5, color: 'var(--ink3)' }}>{note}</div>}
    </div>
  );
}

function SimpleTable({ head, rows, onRow, rowFaded }: { head: string[]; rows: ReactNode[][]; onRow?: (i: number) => (() => void) | undefined; rowFaded?: (i: number) => boolean }) {
  return (
    <div className="tscroll">
      <table>
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} onClick={onRow?.(i)} style={{ cursor: onRow ? 'pointer' : undefined, opacity: rowFaded?.(i) ? 0.4 : 1 }}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

type P = { rows: Row[]; L: Layout; x?: XCtx };
/* click-to-filter helpers: onClick for an item, and whether it is faded because another item in the same chart is selected */
const pick = (x: XCtx | undefined, chart: string, id: string, label: string, conds: XF['conds']) => (x ? () => x.toggle({ chart, id, label, conds }) : undefined);
const faded = (x: XCtx | undefined, chart: string, id: string) => xfDim(x, chart).row(id); // one rule on every page

/* ── Page 2 · When contractors go ────────────────────────────────────────── */
export function WhenPage({ rows, L }: P) {
  const alarms = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const grid = DAYS.map((d) => Array.from({ length: 24 }, (_, h) => {
    const cell = alarms.filter((r) => r.d['Weekday'] === d && (r.m['Hour'] ?? -1) === h);
    return { n: cell.length, c: sum(cell, 'Contractor Alarm'), v: share(cell) };
  }));
  const W = L.innerW - 28, cw = (W - 46) / 24, ch = 24, top = 18;
  const byWin = ['04:00-05:59', '16:00-17:59', 'Other hours'].map((k) => {
    const rs = alarms.filter((r) => r.d['Handover Window'] === k);
    return { k, v: share(rs), n: rs.length };
  });
  const bySr2 = ['SR2 on', 'SR2 off'].map((k) => {
    const rs = alarms.filter((r) => r.d['SR2 Status'] === k);
    return { k, v: share(rs), n: rs.length };
  });
  const cj = rows.filter((r) => (r.m['Contractor Job'] ?? 0) > 0);
  const busy = sum(cj, 'Internal Busy At Start');
  return (
    <>
      <div id="row2">
        <ChartCard width={L.innerW} title="Contractor share of alarm dispatches by hour and weekday"
                   sub="Darker = more alarms attended by a contractor · outlined cells = SR2 rostered on · hover for counts">
          <div className="plot">
            <svg width={W} height={top + 7 * ch + 6}>
              {Array.from({ length: 24 }, (_, h) => (
                <text key={h} x={46 + h * cw + cw / 2} y={12} fontSize={10.5} textAnchor="middle" style={{ fill: 'var(--label3)' }}>{String(h).padStart(2, '0')}</text>
              ))}
              {grid.map((row, di) => (
                <g key={di}>
                  <text x={0} y={top + di * ch + ch / 2 + 4} fontSize={11.5} style={{ fill: 'var(--label2)' }}>{DAY3[di]}</text>
                  {row.map((c, h) => (
                    <g key={h}>
                      <title>{`${DAY3[di]} ${String(h).padStart(2, '0')}:00 · ${c.n ? pct(c.v, 0) : 'no alarms'} · ${c.c} of ${c.n} by contractor`}</title>
                      <rect x={46 + h * cw + 1} y={top + di * ch + 1} width={cw - 2} height={ch - 2} rx={3}
                            style={{ fill: c.n ? colorScale(c.v) : 'var(--sub)', stroke: sr2On(di, h) ? 'var(--ink)' : 'none', strokeWidth: sr2On(di, h) ? 1.2 : 0 }} />
                      {c.n >= 3 && cw > 30 && (
                        <text x={46 + h * cw + cw / 2} y={top + di * ch + ch / 2 + 4} fontSize={10} textAnchor="middle"
                              style={{ fill: c.v > 0.55 ? '#fff' : 'var(--label2)' }}>{Math.round(c.v * 100)}</text>
                      )}
                    </g>
                  ))}
                </g>
              ))}
            </svg>
          </div>
        </ChartCard>
      </div>
      <div id="row3">
        <ChartCard width={L.c} title="Contractor share by handover window" sub="SR2 ends 04:00, SR1 changes 06:00 and 18:00">
          <div className="plot">
            <RankBars w={L.p3c.w} h={L.p3c.h} pl={100} pr={150}
                      items={byWin.map((g, i) => ({ k: g.k, name: g.k, v: g.v, lab: `${pct(g.v)} · ${vi(g.n)} alarms`, color: i === 0 ? 'var(--bad)' : 'var(--series-2)' }))} />
          </div>
        </ChartCard>
        <ChartCard width={L.d} title="Is it because internal cars were busy?" sub="Recorded alarm and tasking jobs only, so busy time is a lower bound">
          <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
            <Stat label="Contractor jobs with both internal cars busy" value={pct(ratio(busy, cj.length))} note={`${vi(busy)} of ${vi(cj.length)} contractor jobs`} />
            {bySr2.map((g) => <Stat key={g.k} label={`Contractor share, ${g.k}`} value={pct(g.v)} note={`${vi(g.n)} alarm dispatches`} />)}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--ink2)', marginTop: 14, lineHeight: 1.55 }}>
            {(() => {
              const b = ratio(busy, cj.length), on = bySr2[0].v, off = bySr2[1].v;
              const busyTxt = b < 0.25 ? `In ${pct(b)} of contractor jobs both internal cars were already on a recorded job, so busy cars explain only a small part of contractor use.`
                : `In ${pct(b)} of contractor jobs both internal cars were already busy, so workload explains a meaningful part of contractor use.`;
              const srTxt = on >= off ? `The contractor share is not lower when SR2 is rostered on (${pct(on)} vs ${pct(off)}), so missing SR2 hours do not explain it either.`
                : `The contractor share is lower when SR2 is rostered on (${pct(on)} vs ${pct(off)}) in this period.`;
              return `${busyTxt} ${srTxt}`;
            })()}
          </div>
        </ChartCard>
      </div>
    </>
  );
}

/* ── Page 3 · Response and KPI ───────────────────────────────────────────── */
/* KPI uses each site's own response target (from the source 'Response Time' field):
   most sites 90 min by day / 45 min at night, some sites a fixed 60, 75, 90, 100 or 120 min all day.
   Response = on site − dispatch + 5 min, so KPI is met when travel + 5 ≤ target. */
function DayNightBars({ w, h, groups, colorOf, onGroup, onCell, isFaded, countLabel, fmtV, maxV, tipV }: { w: number; h: number; groups: { k: string; cells: { v: number; n: number }[] }[]; colorOf: (k: string) => string; countLabel?: string;
  fmtV?: (v: number) => string; maxV?: number; tipV?: (v: number, n: number) => string;
  onGroup?: (gi: number) => (() => void) | undefined; onCell?: (gi: number, j: number) => (() => void) | undefined; isFaded?: (gi: number, j: number) => boolean }) {
  const gut = countLabel ? 72 : 0, gw = (w - gut) / Math.max(1, groups.length), bw = Math.min(34, gw / 2 - 10), base = h - 52;
  return (
    <svg width={w} height={h}>
      {[0, 0.5, 1].map((t) => <line key={t} x1={countLabel ? 72 : 0} x2={w} y1={base - t * (base - 20)} y2={base - t * (base - 20)} style={{ stroke: 'var(--line2)' }} />)}
      {groups.map((g, i) => g.cells.map((c, j) => {
        const v = Number.isFinite(c.v) ? c.v : 0, bh = (v / (maxV ?? 1)) * (base - 20), x = gut + i * gw + gw / 2 + (j === 0 ? -bw - 3 : 3);
        const fill = j === 0 ? colorOf(g.k) : `color-mix(in srgb, ${colorOf(g.k)} 50%, var(--card))`;
        return (
          <g key={`${i}${j}`} onClick={onCell?.(i, j)} style={{ cursor: onCell ? 'pointer' : undefined, opacity: isFaded?.(i, j) ? 0.35 : 1 }}>
            <title>{`${g.k} · ${j === 0 ? 'Day' : 'Night'} · ${c.n ? (tipV ? tipV(c.v, c.n) : `${pct(c.v)} of ${c.n} (KPI met + not met)`) : 'no KPI result'}`}</title>
            {c.n > 0 && <rect x={x} y={base - bh} width={bw} height={bh} rx={4} style={{ fill }} />}
            <text x={x + bw / 2} y={base - bh - 5} fontSize={11} textAnchor="middle" style={{ fill: 'var(--ink)' }}>{c.n ? (fmtV ? fmtV(v) : `${Math.round(v * 100)}%`) : '–'}</text>
            <text x={x + bw / 2} y={base + 13} fontSize={10} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{j === 0 ? 'Day' : 'Night'}</text>
            <text x={x + bw / 2} y={base + 26} fontSize={10.5} fontWeight={600} textAnchor="middle" style={{ fill: 'var(--ink2)' }}>{vi(c.n)}</text>
          </g>
        );
      }))}
      {countLabel && <text x={0} y={base + 26} fontSize={10.5} fontWeight={600} style={{ fill: 'var(--ink2)' }}>{countLabel}</text>}
      {groups.map((g, i) => <text key={g.k} x={gut + i * gw + gw / 2} y={h - 3} fontSize={11.5} fontWeight={600} textAnchor="middle" onClick={onGroup?.(i)} style={{ fill: 'var(--ink)', cursor: onGroup ? 'pointer' : undefined }}>{g.k}</text>)}
    </svg>
  );
}

const targetMin = (r: Row): number => {
  const t = r.d['Site Response Target'];
  if (t === '90 day / 45 night') return r.d['Shift'] === 'Day' ? 90 : 45;
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : NaN;
};

/* dispatched alarms in a row set, and how many of them have no KPI result (so chart totals + this = all dispatches) */
const dispSplit = (rs: Row[]) => { const d = rs.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0); const m2 = d.filter((r) => (r.m['KPI Measured'] ?? 0) > 0).length; return { disp: d.length, nores: d.length - m2 }; };

/* note under the KPI-by-target title: dispatched alarms that are not in the chart (no KPI result) */
const noSlaNote = (rs: Row[], short = false): string | undefined => {
  const n = rs.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0 && !(r.m['KPI Measured'] ?? 0)).length;
  return n ? `${vi(n)} dispatched ${n === 1 ? 'alarm has' : 'alarms have'} no KPI result${short ? '' : ' (patrol cancelled or no on-site time, times out of order or no site target)'}` : undefined;
};

/* KPI met by site response target, day vs night — one component for Overview and Response (same chart id, so a
   click on either page is the same selection). */
function TargetChart({ rows, x, w, h }: { rows: Row[]; x?: XCtx; w: number; h: number }) {
  const cell = (rs: Row[]) => ({ v: sla(rs), n: rs.length });
  const dn = (rs: Row[]) => ['Day', 'Night'].map((sft) => cell(rs.filter((r) => r.d['Shift'] === sft)));
  const TARGETS = ['90 day / 45 night', '60 all day', '75 all day', '90 all day', '100 all day', '120 all day'];
  const aT = measured(x ? x.rowsFor('rs-target') : rows);
  const byTarget = TARGETS.map((k) => ({ k: k === '90 day / 45 night' ? '90 / 45 min' : k.replace(' all day', ' min'), full: k, cells: dn(aT.filter((r) => r.d['Site Response Target'] === k)) }))
    .filter((t) => t.cells.some((c) => c.n > 0));
  const SH = ['Day', 'Night'];
  const tgtGroup = (gi: number) => pick(x, 'rs-target', `t:${byTarget[gi].full}`, `Target ${byTarget[gi].k}`, [['Site Response Target', byTarget[gi].full]]);
  const tgtCell = (gi: number, j: number) => pick(x, 'rs-target', `t:${byTarget[gi].full}:${SH[j]}`, `Target ${byTarget[gi].k} · ${SH[j]}`, [['Site Response Target', byTarget[gi].full], ['Shift', SH[j]]]);
  const tgtFaded = (gi: number, j: number) => {
    const s2 = x?.sel('rs-target'); if (!s2) return false;
    const g = `t:${byTarget[gi].full}`; return !(s2.id === g || s2.id === `${g}:${SH[j]}`);
  };
  const tColor = (k: string) => (k.startsWith('60') ? 'var(--bad)' : 'var(--series-1)');
  return <DayNightBars w={w} h={h} groups={byTarget} colorOf={tColor} countLabel="No. of alarms" onGroup={x ? tgtGroup : undefined} onCell={x ? tgtCell : undefined} isFaded={tgtFaded} />;
}

/* KPI met by provider, day vs night (Rosie 2026-11-27): same bars as the site-target chart, one group per provider */
function ProviderKpiChart({ rows, x, w, h }: { rows: Row[]; x?: XCtx; w: number; h: number }) {
  const cell = (rs: Row[]) => ({ v: sla(rs), n: rs.length });
  const SH = ['Day', 'Night'];
  const aP = measured(x ? x.rowsFor('mg-pkpi') : rows);
  const groups = ['Internal', 'Patis', 'Ozy'].map((k) => ({ k, full: k, cells: SH.map((sft) => cell(aP.filter((r) => r.d['Provider'] === k && r.d['Shift'] === sft))) }))
    .filter((g) => g.cells.some((c) => c.n > 0));
  const onGroup = (gi: number) => pick(x, 'mg-pkpi', `p:${groups[gi].k}`, groups[gi].k, [['Provider', groups[gi].k]]);
  const onCell = (gi: number, j: number) => pick(x, 'mg-pkpi', `p:${groups[gi].k}:${SH[j]}`, `${groups[gi].k} · ${SH[j]}`, [['Provider', groups[gi].k], ['Shift', SH[j]]]);
  const isFaded = (gi: number, j: number) => { const s2 = x?.sel('mg-pkpi'); if (!s2) return false; const g = `p:${groups[gi].k}`; return !(s2.id === g || s2.id === `${g}:${SH[j]}`); };
  return <DayNightBars w={w} h={h} groups={groups} colorOf={(k) => PROV_COLOR[k]} countLabel="No. of alarms" onGroup={x ? onGroup : undefined} onCell={x ? onCell : undefined} isFaded={isFaded} />;
}

/* Patrol dispatches by hour of call, stacked by provider, SR1 changeovers marked. Count view: all alarm dispatches. */
function HourlyDispatch({ rows, x, W, H, show }: { rows: Row[]; x?: XCtx; W: number; H: number; show: Record<string, boolean> }) {
  const provs = ['Internal', 'Patis', 'Ozy'].filter((k) => show[k]);
  const hourRows = (x ? x.rowsFor('hour') : rows).filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  if (!show.Total && !provs.length) return <div className="cs" style={{ padding: 20 }}>Switch on at least one of Total, Internal, Patis or Ozy.</div>;
  const byH = Array.from({ length: 24 }, (_, h) => {
    const rs = hourRows.filter((r) => (r.m['Hour'] ?? -1) === h);
    return { h, total: rs.length, by: Object.fromEntries(['Internal', 'Patis', 'Ozy'].map((k) => [k, rs.filter((r) => r.d['Provider'] === k).length])) as Record<string, number> };
  });
  const peak = Math.max(1, ...byH.map((b) => (show.Total ? b.total : provs.reduce((a2, k) => a2 + b.by[k], 0))));
  const st = (() => { const rough = peak / 4, p10 = Math.pow(10, Math.floor(Math.log10(rough || 1))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p10 >= rough) return m * p10; return 10 * p10; })();
  const topV = Math.ceil((peak * 1.08) / st) * st;
  const l = 34, bb = (W - l) / 24, yb = H - 18, top = 16;
  const yv = (v: number) => yb - (v / topV) * (yb - top);
  return (
    <svg width={W} height={H}>
      {Array.from({ length: Math.round(topV / st) + 1 }, (_, i) => i * st).map((v) => (
        <g key={v}><line x1={l} x2={W} y1={yv(v)} y2={yv(v)} style={{ stroke: 'var(--line2)' }} />
          <text x={l - 5} y={yv(v) + 4} fontSize={10} textAnchor="end" style={{ fill: 'var(--ink3)' }}>{vi(v)}</text></g>
      ))}
      {byH.map((b) => {
        let acc = 0;
        const bx = l + b.h * bb + 1.5, bwid = Math.max(2, bb - 3), id = `h:${b.h}`, lab = `${String(b.h).padStart(2, '0')}:00–${String(b.h).padStart(2, '0')}:59`;
        return (
          <g key={b.h} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'hour', id) ? 0.35 : 1 }} onClick={pick(x, 'hour', id, lab, [['Hour', String(b.h)]])}>
            <title>{`${lab} · total ${b.total} · Internal ${b.by.Internal} · Patis ${b.by.Patis} · Ozy ${b.by.Ozy}`}</title>
            {show.Total && <rect x={bx} y={yv(b.total)} width={bwid} height={yb - yv(b.total)} rx={2} style={{ fill: 'var(--sub2)' }} />}
            {provs.map((k) => { const v = b.by[k]; const y0 = yv(acc), y1 = yv(acc + v); acc += v;
              return <rect key={k} x={bx + (show.Total ? 2 : 0)} y={y1} width={Math.max(1, bwid - (show.Total ? 4 : 0))} height={Math.max(0, y0 - y1)} style={{ fill: PROV_COLOR[k] }} />; })}
            {(() => { const v = show.Total ? b.total : acc; return v > 0 && bb >= 18 ? (
              <text x={bx + bwid / 2} y={yv(v) - 3} fontSize={9} textAnchor="middle" style={{ fill: 'var(--ink2)' }}>{v}</text>) : null; })()}
            <text x={bx + bwid / 2} y={H - 4} fontSize={9.5} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{String(b.h).padStart(2, '0')}</text>
          </g>
        );
      })}
      {[6, 18].map((h) => <g key={h}><line x1={l + h * bb} x2={l + h * bb} y1={top - 10} y2={yb} style={{ stroke: 'var(--ink)', strokeWidth: 1.4 }} />
        <text x={l + h * bb + 4} y={top - 3} fontSize={10} fontWeight={600} style={{ fill: 'var(--ink)' }}>{`${String(h).padStart(2, '0')}:00 SR1 changeover`}</text></g>)}
    </svg>
  );
}

/* KPI not met by provider, areas listed North → East → South → West under each provider; providers ordered by KPI not met */
function GroupedBars({ w, h, groups, x }: { w: number; h: number; groups: { p: string; total: number; rows: { ar: string; nm: number; met: number }[] }[]; x?: XCtx }) {
  const nRows = groups.reduce((a, g2) => a + g2.rows.length, 0), gap = 10;
  const rh = Math.min(26, (h - gap * Math.max(0, groups.length - 1)) / Math.max(1, nRows)), bh = Math.min(16, rh * 0.62);
  const pl = 150, pr = 120, iw = Math.max(20, w - pl - pr);
  const max = Math.max(1, ...groups.flatMap((g2) => g2.rows.map((r) => r.nm)));
  let y = 0;
  return (
    <svg width={w} height={h}>
      {groups.map((g2, gi) => {
        const y0 = y; y += g2.rows.length * rh + gap;
        return (
          <g key={g2.p}>
            <text x={0} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{g2.p}</text>
            {gi > 0 && <line x1={0} x2={w} y1={y0 - gap / 2} y2={y0 - gap / 2} style={{ stroke: 'var(--line2)' }} />}
            {g2.rows.map((r, i) => {
              const yy = y0 + i * rh, id = `pa:${g2.p}:${r.ar}`;
              return (
                <g key={r.ar} onClick={pick(x, 'rs-pa', id, `${g2.p} · ${r.ar}`, [['Provider', g2.p], ['Operating Area', r.ar]])}
                   style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'rs-pa', id) ? 0.35 : 1 }}>
                  <title>{`${g2.p} · ${r.ar} · ${r.nm} KPI not met · ${r.met} KPI met`}</title>
                  <rect x={0} y={yy} width={w} height={rh} style={{ fill: 'transparent' }} />
                  <text x={pl - 10} y={yy + rh / 2 + 4} fontSize={11.5} textAnchor="end" style={{ fill: 'var(--label)' }}>{r.ar}</text>
                  <rect x={pl} y={yy + (rh - bh) / 2} width={iw} height={bh} rx={4} style={{ fill: 'var(--fill4)' }} />
                  <rect x={pl} y={yy + (rh - bh) / 2} width={Math.max(r.nm ? 3 : 0, (r.nm / max) * iw)} height={bh} rx={4} style={{ fill: PROV_COLOR[g2.p] ?? 'var(--series-5)' }} />
                  <text x={pl + iw + 8} y={yy + rh / 2 + 4} fontSize={11} style={{ fill: 'var(--label2)' }}>{`${r.nm} not met · ${r.met} met`}</text>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

/* 24 bars by hour of call with SR1 changeovers; used for KPI met % and for median response time */
function HourMetricBars({ W, H, data, max, tick, lab, tip, x }: { W: number; H: number; data: { h: number; v: number; n: number }[]; max: number;
  tick: (v: number) => string; lab: (v: number) => string; tip: (d: { h: number; v: number; n: number }) => string; x?: XCtx }) {
  const l = 34, bb = (W - l) / 24, yb = H - 18, top = 16;
  const yv = (v: number) => yb - (v / max) * (yb - top);
  return (
    <svg width={W} height={H}>
      {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t}><line x1={l} x2={W} y1={yv(t * max)} y2={yv(t * max)} style={{ stroke: 'var(--line2)' }} />
        <text x={l - 5} y={yv(t * max) + 4} fontSize={10} textAnchor="end" style={{ fill: 'var(--ink3)' }}>{tick(t * max)}</text></g>)}
      {data.map((b) => {
        const bx = l + b.h * bb + 2, bw = Math.max(2, bb - 4), v = Number.isFinite(b.v) ? b.v : 0;
        const id = `h:${b.h}`, hl = `${String(b.h).padStart(2, '0')}:00–${String(b.h).padStart(2, '0')}:59`;
        return (
          <g key={b.h} onClick={pick(x, 'hour', id, hl, [['Hour', String(b.h)]])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'hour', id) ? 0.35 : 1 }}>
            <title>{`${hl} · ${b.n ? tip(b) : 'no result'}`}</title>
            <rect x={bx - 2} y={top} width={bb} height={yb - top} style={{ fill: 'transparent' }} />
            {b.n > 0 && <rect x={bx} y={yv(v)} width={bw} height={yb - yv(v)} rx={2} style={{ fill: 'var(--series-1)' }} />}
            {b.n > 0 && bb >= 22 && <text x={bx + bw / 2} y={yv(v) - 3} fontSize={9} textAnchor="middle" style={{ fill: 'var(--ink2)' }}>{lab(v)}</text>}
            <text x={bx + bw / 2} y={H - 4} fontSize={9.5} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{String(b.h).padStart(2, '0')}</text>
          </g>
        );
      })}
      {[6, 18].map((h) => <g key={h}><line x1={l + h * bb} x2={l + h * bb} y1={top - 10} y2={yb} style={{ stroke: 'var(--ink)', strokeWidth: 1.4 }} />
        <text x={l + h * bb + 4} y={top - 3} fontSize={10} fontWeight={600} style={{ fill: 'var(--ink)' }}>{`${String(h).padStart(2, '0')}:00 SR1 changeover`}</text></g>)}
    </svg>
  );
}
const niceMax = (v: number) => { const rough = Math.max(1, v) / 4, p10 = Math.pow(10, Math.floor(Math.log10(rough))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p10 >= rough) return m * p10 * 4; return 40 * p10; };
const VIEWS: { k: 'sla-time' | 'rt-time' | 'sla-hour' | 'rt-hour' | 'disp'; o: string; t: string }[] = [
  { k: 'rt-time', o: 'Response time over time', t: 'Median response time over time' },
  { k: 'rt-hour', o: 'Response time by hour', t: 'Median response time by hour of call' },
  { k: 'sla-time', o: 'KPI met over time', t: 'KPI met over time' },
  { k: 'sla-hour', o: 'KPI met by hour', t: 'KPI met by hour of call' },
  { k: 'disp', o: 'Dispatches by hour', t: 'Patrol dispatches by hour of call' },
];
const respMin = (rs: Row[]) => median(rs.map((r) => r.m['Response (min)']).filter((v): v is number => Number.isFinite(v)));

export function ResponsePage({ rows, L, x, grain, onGrain, from, range }: P & {
  grain: _Grain; onGrain: (g: _Grain) => void; from: string; range: [number, number];
}) {
  const [show, setShow] = useState<Record<string, boolean>>({ All: true, Internal: false, Patis: false, Ozy: false });
  const [view, setView] = useState<'sla-time' | 'rt-time' | 'sla-hour' | 'rt-hour' | 'disp'>('rt-time');
  const [dShow, setDShow] = useState<Record<string, boolean>>({ Total: true, Internal: true, Patis: true, Ozy: true });
  const a = rows.filter((r) => (r.m['KPI Measured'] ?? 0) > 0);
  const provs = ['Internal', 'Patis', 'Ozy'];

  /* 1 · KPI over time: same periods and axis rule as the Overview trend */
  const g: _Grain = grain === 'day' ? 'week' : grain;
  const { periods, partialOnly, edgeDays, axis } = periodAxis(a, g, from, range, L.p2a.w);
  const keyOf = (r: Row) => (g === 'week' ? String(_weekKey(r.t, from)) : r.date.slice(0, 7));
  const byKey = new Map<string, Row[]>();
  for (const r of a) { const k = keyOf(r); const l = byKey.get(k); if (l) l.push(r); else byKey.set(k, [r]); }
  const line = (pick: (r: Row) => boolean, name: string, color: string, width?: number) => {
    const rs = periods.map((p) => (byKey.get(String(p.k)) ?? []).filter(pick));
    const rt = view === 'rt-time';
    return { name, color, width, values: rs.map((x) => (x.length ? (rt ? respMin(x) : sla(x)) : NaN)), notes: rs.map((x) => `${vi(x.length)} alarms`) };
  };
  const series = [
    ...(show.All ? [line(() => true, 'All providers', 'var(--ink)', 2.6)] : []),
    ...provs.filter((p) => show[p]).map((p) => line((r) => r.d['Provider'] === p, p, PROV_COLOR[p])),
  ];

  /* 3 · KPI not met: provider × area, by number of alarms */
  const missed = a.filter((r) => !(r.m['KPI Met'] ?? 0));
  const aPA = measured(x ? x.rowsFor('rs-pa') : rows);
  const areas = [...new Set(aPA.map((r) => r.d['Operating Area']))];
  const combos = provs.flatMap((p) => areas.map((ar) => {
    const m = aPA.filter((r) => r.d['Provider'] === p && r.d['Operating Area'] === ar);
    const nm = m.filter((r) => !(r.m['KPI Met'] ?? 0)).length;
    return { k: `${p} · ${ar}`, p, ar, x: nm, n: m.length };
  })).filter((c) => c.n > 0).sort((u, v) => v.x - u.x || v.n - u.n);

  const AREA_ORDER = ['North', 'East', 'South', 'West'];
  const paGroups = provs.map((p) => {
    const rs2 = combos.filter((c) => c.p === p).sort((u, v) => (AREA_ORDER.indexOf(u.ar) + 99 * +(AREA_ORDER.indexOf(u.ar) < 0)) - (AREA_ORDER.indexOf(v.ar) + 99 * +(AREA_ORDER.indexOf(v.ar) < 0)));
    return { p, total: rs2.reduce((a2, c) => a2 + c.x, 0), rows: rs2.map((c) => ({ ar: c.ar, nm: c.x, met: c.n - c.x })) };
  }).filter((g2) => g2.rows.length).sort((u, v) => v.total - u.total);
  /* 4 · KPI not met: minutes past the site's target */
  const lateRows = measured(x ? x.rowsFor('rs-late') : rows);
  const metN = lateRows.filter((r) => (r.m['KPI Met'] ?? 0) > 0).length;
  const over = lateRows.filter((r) => !(r.m['KPI Met'] ?? 0)).map((r) => (r.m['Response (min)'] ?? NaN) - targetMin(r)).filter(Number.isFinite);
  const OB: [string, number, number][] = [['Up to 10 min', 0, 10], ['10–20 min', 10, 20], ['20–30 min', 20, 30], ['30–60 min', 30, 60], ['Over 60 min', 60, 1e9]];
  const byOver = OB.map(([k, lo, hi]) => ({ k, n: over.filter((v) => v > lo && v <= hi).length }));
  const medOver = median(over);

  /* KPI by hour of call, with SR1 changeovers (06:00, 18:00) */
  const hRows = measured(x ? x.rowsFor('hour') : rows);
  const byHour = Array.from({ length: 24 }, (_, h) => { const rs = hRows.filter((r) => (r.m['Hour'] ?? -1) === h); return { h, v: sla(rs), n: rs.length, nm: rs.filter((r) => !(r.m['KPI Met'] ?? 0)).length, rt: respMin(rs) }; });
  /* median response time by provider, day vs night */
  const pRows = measured(x ? x.rowsFor('rs-prt') : rows);
  const prGroups = provs.map((p) => ({ k: p, cells: ['Day', 'Night'].map((sh) => { const rs = pRows.filter((r) => r.d['Provider'] === p && r.d['Shift'] === sh); return { v: respMin(rs), n: rs.length }; }) }));
  const prMax = niceMax(Math.max(1, ...prGroups.flatMap((g2) => g2.cells.map((c) => (Number.isFinite(c.v) ? c.v : 0)))) * 1.1);

  /* alarm dispatches without a KPI result, by provider and reason (source closure text) */
  const SHORT: Record<string, string> = {
    'No on-site time · closure: Patrol Cancelled': 'No on-site · Patrol Cancelled',
    'No on-site time · closure: Device Restored within 10 secs': 'No on-site · Restored in 10 s',
    'No on-site time · other closure': 'No on-site · other closure',
    'Times out of order': 'Times out of order', 'Time under review': 'Time under review',
  };
  const nrRows = (x ? x.rowsFor('rs-nores') : rows).filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0 && !(r.m['KPI Measured'] ?? 0));
  const nres = (() => { const m = new Map<string, { p: string; r: string; n: number }>();
    for (const r of nrRows) { const k = `${r.d['Provider']}|${r.d['No KPI Result Reason']}`; const c = m.get(k); if (c) c.n++; else m.set(k, { p: r.d['Provider'], r: r.d['No KPI Result Reason'], n: 1 }); }
    return [...m.values()].sort((a2, b2) => b2.n - a2.n); })();

  return (
    <>
      <div id="row2">
        <ChartCard width={L.a + 40} title="Median response time by provider" sub={(() => { const d = dispSplit(x ? x.rowsFor('rs-prt') : rows); return `Dispatch to on site + 5 min · no response time: ${vi(d.nores)} of ${vi(d.disp)}`; })()}>
          <div className="plot"><DayNightBars w={L.a + 40 - 28} h={L.p2a.h} groups={prGroups} colorOf={(k) => PROV_COLOR[k]} countLabel="No. of alarms" maxV={prMax}
            fmtV={(v) => `${vi(v)}m`} tipV={(v, n) => `median ${vi(v)} min over ${vi(n)} alarms`}
            onGroup={x ? (gi) => pick(x, 'rs-prt', `p:${provs[gi]}`, provs[gi], [['Provider', provs[gi]]]) : undefined}
            onCell={x ? (gi, j) => pick(x, 'rs-prt', `p:${provs[gi]}:${['Day', 'Night'][j]}`, `${provs[gi]} · ${['Day', 'Night'][j]}`, [['Provider', provs[gi]], ['Shift', ['Day', 'Night'][j]]]) : undefined}
            isFaded={(gi, j) => { const s2 = x?.sel('rs-prt'); if (!s2) return false; const gid = `p:${provs[gi]}`; return !(s2.id === gid || s2.id === `${gid}:${['Day', 'Night'][j]}`); }} /></div>
        </ChartCard>
        <ChartCard width={L.b - 40} title={VIEWS.find((v) => v.k === view)?.t ?? ''}
                   sub={view === 'disp' ? `All alarm dispatches by hour of call and provider` : view.endsWith('hour') ? `${vi(hRows.length)} alarm dispatches measured` : `Per ${g} · ${vi(a.length)} dispatches ${view === 'rt-time' ? 'measured' : 'with a KPI result'}${partialOnly ? ` · partial ${g}` : edgeDays ? ` · ${edgeDays} edge days not shown` : ''}`}
                   right={<div style={{ display: 'flex', gap: 8 }}>
                     <select className="vsel" value={view} aria-label="Chart view" onChange={(e) => setView(e.target.value as typeof view)}>
                       {VIEWS.map((v) => <option key={v.k} value={v.k}>{v.o}</option>)}
                     </select>
                     {view === 'disp' && <div className="seg sm">
                       {['Total', 'Internal', 'Patis', 'Ozy'].map((k) => (
                         <button key={k} className={dShow[k] ? 'on' : undefined} onClick={() => setDShow((v) => ({ ...v, [k]: !v[k] }))}>{k}</button>
                       ))}
                     </div>}
                     {view.endsWith('time') && <div className="seg sm">
                       {['All', ...provs].map((k) => (
                         <button key={k} className={show[k] ? 'on' : undefined} onClick={() => setShow((v) => ({ ...v, [k]: !v[k] }))}>{k}</button>
                       ))}
                     </div>}
                     {view.endsWith('time') && <div className="seg sm">
                       {(['week', 'month'] as const).map((x) => <button key={x} className={g === x ? 'on' : undefined} onClick={() => onGrain(x)}>{x === 'week' ? 'Week' : 'Month'}</button>)}
                     </div>}
                   </div>}>
          <div className="plot">
            {view === 'disp' ? <HourlyDispatch rows={rows} x={x} W={L.b - 40 - 28} H={L.p2b.h} show={dShow} /> : view === 'sla-hour' ? <HourMetricBars W={L.b - 40 - 28} H={L.p2b.h} data={byHour} max={1} x={x} tick={(v) => `${Math.round(v * 100)}%`} lab={(v) => `${Math.round(v * 100)}`}
                tip={(b) => `KPI met ${pct(b.v)} · ${vi(byHour[b.h].n - byHour[b.h].nm)} met · ${vi(byHour[b.h].nm)} not met`} />
            : view === 'rt-hour' ? <HourMetricBars W={L.b - 40 - 28} H={L.p2b.h} data={byHour.map((b) => ({ h: b.h, v: b.rt, n: b.n }))} x={x}
                max={niceMax(Math.max(1, ...byHour.map((b) => (Number.isFinite(b.rt) ? b.rt : 0))) * 1.08)} tick={(v) => `${vi(v)}m`} lab={(v) => vi(v)}
                tip={(b) => `median response ${vi(b.v)} min · ${vi(b.n)} alarms`} />
            : series.length ? (
              <_TrendChart w={L.b - 40 - 28} h={L.p2b.h} labels={axis.labels} fmt={view === 'rt-time' ? (v) => `${vi(v)} min` : (v) => (Math.abs(v * 100 - Math.round(v * 100)) < 1e-9 ? `${Math.round(v * 100)}%` : pct(v))} pos={axis.pos} tickAt={axis.tickAt} yMax={view === 'rt-time' ? undefined : 1} series={series} />
            ) : <div className="cs" style={{ padding: 20 }}>Switch on at least one of All, Internal, Patis or Ozy.</div>}
          </div>
        </ChartCard>
      </div>
      <div id="row3">
        <ChartCard width={L.c} title="KPI not met by provider and area" sub={(() => { const d = dispSplit(x ? x.rowsFor('rs-pa') : rows); return `${vi(d.disp)} alarm dispatches · ${vi(d.nores)} have no KPI result (not in the chart)`; })()}>
          <div className="plot">
            <GroupedBars w={L.p3c.w} h={L.p3c.h} groups={paGroups} x={x} />
          </div>
        </ChartCard>
        <ChartCard width={L.d} title="Arrival against the site's target"
                   sub={(() => { const d = dispSplit(x ? x.rowsFor('rs-late') : rows); return `${vi(d.disp)} alarm dispatches · ${vi(metN)} with KPI met · ${vi(d.nores)} have no KPI result`; })()}>
          <div className="plot">
            <RankBars w={L.p3d.w} h={L.p3d.h} pl={150} pr={150}
                      items={byOver.map((b, i) => ({ k: b.k, name: `${b.k} after target`, v: b.n, lab: `${vi(b.n)} alarm${b.n === 1 ? '' : 's'} · ${pct(ratio(b.n, over.length))}`, color: i === OB.length - 1 ? 'var(--bad)' : 'var(--series-2)', onClick: pick(x, 'rs-late', `lb:${b.k}`, `${b.k} after target`, [['Minutes Past Band', b.k]]), faded: faded(x, 'rs-late', `lb:${b.k}`) }))} />
          </div>
        </ChartCard>
      </div>
    </>
  );
}

/* ── Page 4 · Internal capacity ─────────────────────────────────────────── */
export function CapacityPage({ rows, L, x }: P) {
  const types = ['Alarm', 'Tasking', 'Call/other', 'Unknown'];
  const col: Record<string, string> = { Alarm: 'var(--series-1)', Tasking: 'var(--series-2)', 'Call/other': 'var(--series-3)', Unknown: 'var(--series-5)' };
  const prof = useMemo(() => {
    const byType: Record<string, number[]> = Object.fromEntries(types.map((t) => [t, Array(24).fill(0)]));
    for (const r of rows) {
      if (r.d['Provider'] !== 'Internal') continue;
      const mins = r.m['Busy Minutes'] ?? 0, st = r.d['Dispatched At'];
      if (!mins || !st) continue;
      const t = types.includes(r.d['Work Type']) ? r.d['Work Type'] : 'Unknown';
      let h = Number(st.slice(11, 13)), mm = Number(st.slice(14, 16)), left = mins;
      while (left > 0) {
        const take = Math.min(left, 60 - mm);
        byType[t][h] += take / 60;
        left -= take; mm = 0; h = (h + 1) % 24;
      }
    }
    return byType;
  }, [rows]);
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const roster = Array(24).fill(0);
  if (dates.length) {
    for (let d = new Date(dates[0] + 'T00:00:00Z'); d <= new Date(dates[dates.length - 1] + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
      const di = (d.getUTCDay() + 6) % 7;
      for (let h = 0; h < 24; h++) roster[h] += 1 + (sr2On(di, h) ? 1 : 0);
    }
  }
  const tot = Array.from({ length: 24 }, (_, h) => types.reduce((a, t) => a + prof[t][h], 0));
  const busyAll = tot.reduce((a, b) => a + b, 0), rosterAll = roster.reduce((a, b) => a + b, 0);
  const W = L.innerW - 28, H = L.p2b.h, pl = 40, pb = 22, bw = (W - pl) / 24;
  const ymax = Math.max(...roster, ...tot, 1);
  const y = (v: number) => (H - pb) - (v / ymax) * (H - pb - 8);
  const typeRows = x ? x.rowsFor('cap-type') : rows;
  const byType = types.map((t) => ({ k: t, v: sum(typeRows.filter((r) => r.d['Provider'] === 'Internal' && (types.includes(r.d['Work Type']) ? r.d['Work Type'] : 'Unknown') === t), 'Internal Busy Hours') }));
  return (
    <>
      <div id="row2">
        <ChartCard width={L.innerW} title="Internal car-hours recorded by hour of day vs rostered car-hours"
                   sub="Bars = recorded alarm, tasking and call work · line = car-hours on roster (SR1 always, SR2 per nominal roster) · the gap is time not recorded in the DAR">
          <div className="plot">
            <svg width={W} height={H}>
              {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                <g key={f}><line x1={pl} x2={W} y1={y(ymax * f)} y2={y(ymax * f)} style={{ stroke: 'var(--line2)' }} />
                  <text x={pl - 6} y={y(ymax * f) + 4} fontSize={10} textAnchor="end" style={{ fill: 'var(--label3)' }}>{vi(ymax * f)}</text></g>
              ))}
              {Array.from({ length: 24 }, (_, h) => {
                let acc = 0;
                return (
                  <g key={h}>
                    <title>{`${String(h).padStart(2, '0')}:00 · recorded ${vi(tot[h], 1)} h of ${vi(roster[h])} rostered car-hours (${pct(ratio(tot[h], roster[h]))})`}</title>
                    {types.map((t) => {
                      const v = prof[t][h]; const y0 = y(acc), y1 = y(acc + v); acc += v;
                      return <rect key={t} x={pl + h * bw + 3} y={y1} width={bw - 6} height={Math.max(0, y0 - y1)} style={{ fill: col[t] }} />;
                    })}
                    <text x={pl + h * bw + bw / 2} y={H - 6} fontSize={10.5} textAnchor="middle" style={{ fill: 'var(--label3)' }}>{String(h).padStart(2, '0')}</text>
                  </g>
                );
              })}
              <polyline fill="none" style={{ stroke: 'var(--ink)', strokeWidth: 1.6, strokeDasharray: '4 3' }}
                        points={roster.map((v, h) => `${pl + h * bw + bw / 2},${y(v)}`).join(' ')} />
            </svg>
          </div>
        </ChartCard>
      </div>
      <div id="row3">
        <ChartCard width={L.c} title="Total hours spent (internal patrol) by work type" sub="Recorded travel and on-site time of internal cars">
          <div className="plot">
            <RankBars w={L.p3c.w} h={L.p3c.h} pl={90} pr={100}
                      items={byType.map((g) => ({ k: g.k, name: g.k, v: g.v, lab: `${vi(g.v)} h`, color: col[g.k], onClick: pick(x, 'cap-type', `wt:${g.k}`, `Work type ${g.k}`, [['Work Type', g.k]]), faded: faded(x, 'cap-type', `wt:${g.k}`) }))} />
          </div>
        </ChartCard>
        <ChartCard width={L.d} title="How busy are internal cars?" sub="Recorded alarm, tasking and call jobs only">
          <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
            <Stat label="Total hours spent (internal patrol)" value={`${vi(busyAll)} h`} note={`of ${vi(rosterAll)} rostered car-hours`} />
            <Stat label="Share of rostered time recorded" value={pct(ratio(busyAll, rosterAll))} note="alarm + tasking + calls" />
            <Stat label="Recorded per day" value={`${vi(ratio(busyAll, Math.max(1, dates.length)), 1)} h`} note="against 36 car-hours a day" />
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--ink2)', marginTop: 12 }}>
            <b style={{ color: 'var(--ink)' }}>Hours with the lowest share of rostered time recorded</b>:&nbsp;
            {Array.from({ length: 24 }, (_, h) => ({ h, spare: roster[h] - tot[h], util: ratio(tot[h], roster[h]) }))
              .sort((a, b) => a.util - b.util).slice(0, 5)
              .map((x) => `${String(x.h).padStart(2, '0')}:00 (${pct(x.util, 0)} recorded)`).join(' · ')}
            .
          </div>
        </ChartCard>
      </div>
    </>
  );
}

/* ── Page 5 · What if ───────────────────────────────────────────────────── */
const WINDOWS: { k: string; label: string; test: (r: Row) => boolean }[] = [
  { k: 'early', label: '04:00–05:59 (after SR2 ends)', test: (r) => r.d['Handover Window'] === '04:00-05:59' },
  { k: 'night', label: 'Night, 18:00–05:59', test: (r) => r.d['Shift'] === 'Night' },
  { k: 'sr2off', label: 'Hours when SR2 is off', test: (r) => r.d['SR2 Status'] === 'SR2 off' },
  { k: 's60', label: 'Sites with a 60-minute target', test: (r) => r.d['Site Response Target'] === '60 all day' },
  { k: 'all', label: 'All hours', test: () => true },
];
export function WhatIfPage({ rows, L }: P) {
  const [win, setWin] = useState('early');
  const [move, setMove] = useState(50);
  const w = WINDOWS.find((x) => x.k === win)!;
  const alarms = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const inWin = alarms.filter(w.test);
  const con = inWin.filter((r) => (r.m['Contractor Alarm'] ?? 0) > 0);
  const intl = inWin.filter((r) => r.d['Provider'] === 'Internal');
  const moved = Math.round((con.length * move) / 100);
  const costPerJob = ratio(sum(con, 'Invoice Amount (ex GST)'), con.length);
  const saved = moved * (Number.isFinite(costPerJob) ? costPerJob : 0);
  const intMeasured = sum(intl, 'KPI Measured');
  const ownRate = intMeasured >= 10;
  const conSla = sla(con), intSla = sla(ownRate ? intl : alarms.filter((r) => r.d['Provider'] === 'Internal'));
  const signed = (x: number) => `${x >= 0 ? '+' : '−'}${vi(Math.abs(x), 2)}`;
  const measuredShare = ratio(sum(con, 'KPI Measured'), con.length);
  const extraMet = moved * (Number.isFinite(measuredShare) ? measuredShare : 0) * ((intSla || 0) - (conSla || 0));
  const met = sum(alarms, 'KPI Met'), meas = sum(alarms, 'KPI Measured');
  const slaNow = ratio(met, meas), slaNew = ratio(met + extraMet, meas);
  const intBusy = median(alarms.filter((r) => r.d['Provider'] === 'Internal').map((r) => r.m['Busy Minutes']).filter((v) => v > 0));
  const extraHours = (moved * (Number.isFinite(intBusy) ? intBusy : 0)) / 60;
  const days = new Set(rows.map((r) => r.date)).size || 1;
  const shareNow = share(alarms), shareNew = ratio(sum(alarms, 'Contractor Alarm') - moved, alarms.length);
  return (
    <>
      <div id="row2">
        <ChartCard width={L.innerW} title="If internal cars took more contractor alarms, what changes?"
                   sub="Pick the hours or sites to cover and the share of their contractor alarms that move to an internal car">
          <div style={{ display: 'flex', gap: 24, alignItems: 'center', margin: '4px 0 14px' }}>
            <label style={{ fontSize: 13, color: 'var(--ink2)' }}>Cover&nbsp;
              <select value={win} onChange={(e) => setWin(e.target.value)} style={{ fontSize: 13, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--card)', color: 'var(--ink)' }}>
                {WINDOWS.map((x) => <option key={x.k} value={x.k}>{x.label}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 13, color: 'var(--ink2)', display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>Contractor alarms moved to internal
              <input type="range" min={0} max={100} step={10} value={move} onChange={(e) => setMove(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--brand)' }} />
              <b style={{ minWidth: 44, color: 'var(--ink)' }}>{move}%</b>
            </label>
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <Stat label="Contractor alarms in scope" value={vi(con.length)} note={`of ${vi(inWin.length)} alarm dispatches · ${vi(moved)} would move`} />
            <Stat label="Contractor cost saved" value={fmt('money', saved)} note={`at ${fmt('money', costPerJob)} per job · ${fmt('money', (saved / days) * 365)} a year`} />
            <Stat label="KPI met" value={`${pct(slaNow)} → ${pct(slaNew)}`} note={`${signed((slaNew - slaNow) * 100)} pp · contractor ${pct(conSla)} vs internal ${pct(intSla)}${ownRate ? ` (${vi(intMeasured)} internal alarms in scope)` : ' (overall internal rate, fewer than 10 internal alarms in scope)'}`} />
            <Stat label="Contractor share of alarms" value={`${pct(shareNow)} → ${pct(shareNew)}`} note="all hours in the selected period" />
            <Stat label="Extra internal time" value={`${vi(extraHours, 1)} h`} note={`${vi((extraHours / days) * 60, 0)} min a day at ${vi(intBusy)} min per alarm`} />
          </div>
        </ChartCard>
      </div>
      <div id="row3">
        <ChartCard width={L.innerW} title="Assumptions behind the numbers" sub="Indicative, from the selected period. Not a forecast">
          <ul style={{ fontSize: 13, color: 'var(--ink2)', lineHeight: 1.75, paddingLeft: 18, margin: '6px 0 0' }}>
            <li>Cost saved uses the average invoice per contractor alarm in the chosen hours. Internal officer cost is not included because cars and officers are already rostered.</li>
            <li>KPI change assumes a moved alarm reaches the internal KPI rate in the same scope, measured against each site's own response target. If fewer than 10 internal alarms were measured in that scope, the overall internal rate is used.</li>
            <li>Extra internal time uses the median busy minutes of an internal alarm job. Recorded internal work fills a small part of rostered time, so it fits within current cover, but this needs Chris to confirm.</li>
            <li>Digital patrol on Noggin removes the head office run-sheet trip, which should cut internal travel time further. The size of that saving is not in the data yet.</li>
          </ul>
        </ChartCard>
      </div>
    </>
  );
}

/* ── Page 6 · Known false alarms ─────────────────────────────────────────── */
export function FaultsPage({ rows, L, x }: P) {
  const fa = rows.filter((r) => (r.m['Known False Alarm'] ?? 0) > 0);
  const kfa = (rs: Row[]) => rs.filter((r) => (r.m['Known False Alarm'] ?? 0) > 0);
  const siteCount = (rs: Row[]) => { const m = new Map<string, Row[]>(); for (const r of kfa(rs)) { const k = r.d['LOC #']; m.set(k, [...(m.get(k) ?? []), r]); } return [...m].map(([k, l]) => ({ k, n: l.length, rep: sum(l, 'Fault Repeat 30d') })).sort((a, b) => b.n - a.n); };
  const sitesC = siteCount(x ? x.rowsFor('f-site') : rows);
  const typeC = (() => { const m = new Map<string, number>(); for (const r of kfa(x ? x.rowsFor('f-type') : rows)) m.set(r.d['Fault Type'] || 'Not specified', (m.get(r.d['Fault Type'] || 'Not specified') ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 7); })();
  const bySite = new Map<string, Row[]>();
  for (const r of fa) { const k = r.d['LOC #']; bySite.set(k, [...(bySite.get(k) ?? []), r]); }
  const sites = [...bySite].map(([k, rs]) => ({
    k, n: rs.length, disp: rs.filter((r) => (r.m['Patrol Job'] ?? 0) > 0).length, rep: sum(rs, 'Fault Repeat 30d'),
    area: rs[0].d['Operating Area'], last: rs.map((r) => r.date).sort().slice(-1)[0],
    types: [...new Set(rs.map((r) => r.d['Fault Type']))].slice(0, 2).join(', '),
  })).sort((a, b) => b.n - a.n);
  const byType = new Map<string, number>();
  for (const r of fa) byType.set(r.d['Fault Type'] || 'Not specified', (byType.get(r.d['Fault Type'] || 'Not specified') ?? 0) + 1);
  const types = [...byType].sort((a, b) => b[1] - a[1]).slice(0, 7);
  const disp = fa.filter((r) => (r.m['Patrol Job'] ?? 0) > 0).length;
  return (
    <>
      <div id="row2">
        <ChartCard width={L.c} title="Sites with the most known false alarms" sub={`${vi(fa.length)} known false alarms · ${vi(disp)} dispatched · ${vi(sum(fa, 'Fault Repeat 30d'))} repeat within 30 days`}>
          <div className="plot">
            <RankBars w={L.p3c.w} h={L.p3c.h} pl={70} pr={150}
                      items={sitesC.slice(0, 7).map((s, i) => ({ k: s.k, name: `${siteName(s.k)}`, v: s.n, lab: `${s.n} alarms · ${s.rep} repeats`, color: i < 3 ? 'var(--bad)' : 'var(--series-2)', onClick: pick(x, 'f-site', `s:${s.k}`, `${siteName(s.k)}`, [['LOC #', s.k]]), faded: faded(x, 'f-site', `s:${s.k}`) }))} />
          </div>
        </ChartCard>
        <ChartCard width={L.d} title="Known false alarms by fault type" sub="Known false alarm = a known device fault (MW definition)">
          <div className="plot">
            <RankBars w={L.p3d.w} h={L.p3d.h} pl={210} pr={70}
                      items={typeC.map(([k, v], i) => ({ k, name: k.length > 30 ? k.slice(0, 29) + '…' : k, v, lab: vi(v), color: i === 0 ? 'var(--focus)' : 'var(--series-3)', onClick: pick(x, 'f-type', `ft:${k}`, k, [['Fault Type', k]]), faded: faded(x, 'f-type', `ft:${k}`) }))} />
          </div>
        </ChartCard>
      </div>
      <div id="row3">
        <ChartCard width={L.innerW} title="Site list for the Alarm Faults Officer" sub="Sorted by number of known false alarms · site codes only">
          <SimpleTable head={['Site (SAC)', 'Area', 'Known false alarms', 'Repeats within 30 days', 'Dispatched', 'Fault type', 'Last seen']}
                       rows={sites.slice(0, 40).map((s) => [`${siteName(s.k)}`, s.area, vi(s.n), vi(s.rep), vi(s.disp), s.types, s.last])} />
        </ChartCard>
      </div>
    </>
  );
}

/* ── Page · Sites ─────────────────────────────────────────────────────────── */
/* Sites are shown by SAC + suburb only, no site name (Rosie, 2026-11-21). SAC 0 = no site code in the source (mixed locations). */
type SiteAgg = { sac: string; suburb: string; area: string; target: string; meas: number; met: number; notMet: number; late: number; prov: string };
function siteAgg(rs: Row[]): SiteAgg[] {
  const m = new Map<string, Row[]>();
  for (const r of rs) { const k = r.d['LOC #']; const l = m.get(k); if (l) l.push(r); else m.set(k, [r]); }
  return [...m].map(([sac, l]) => {
    const meas = measured(l), nm = meas.filter((r) => !(r.m['KPI Met'] ?? 0));
    const pc = new Map<string, number>(); for (const r of meas) pc.set(r.d['Provider'], (pc.get(r.d['Provider']) ?? 0) + 1);
    const prov = [...pc].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).slice(0, 2).join(' · ');
    return {
      sac, suburb: sac === '0' ? 'Various (no site code)' : l[0].d['Suburb'] || '', area: l[0].d['Operating Area'] || '',
      target: l[0].d['Site Response Target'] || '', meas: meas.length, met: meas.length - nm.length, notMet: nm.length,
      late: median(nm.map((r) => r.m['Minutes Past Target']).filter((v): v is number => Number.isFinite(v))), prov,
    };
  });
}
const short = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

export function SitesPage({ rows, L, x }: P) {
  const top = siteAgg(x ? x.rowsFor('st-site') : rows).filter((g) => g.notMet > 0).sort((a, b) => b.notMet - a.notMet || b.meas - a.meas);
  const subRows = measured(x ? x.rowsFor('st-suburb') : rows).filter((r) => !(r.m['KPI Met'] ?? 0));
  const bySub = (() => { const m = new Map<string, number>(); for (const r of subRows) m.set(r.d['Suburb'], (m.get(r.d['Suburb']) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 8); })();
  const list = siteAgg(x ? x.rowsFor('st-site') : rows).filter((g) => g.meas > 0).sort((a, b) => b.notMet - a.notMet || b.meas - a.meas);
  const siteClick = (g: SiteAgg) => pick(x, 'st-site', `s:${g.sac}`, g.sac === '0' ? 'No site code' : `${siteName(g.sac)}`, [['LOC #', g.sac]]);
  const notMetAll = measured(rows).filter((r) => !(r.m['KPI Met'] ?? 0)).length;
  return (
    <>
      <div id="row2">
        <ChartCard width={L.c + 60} title="Sites with the most KPI not met" sub={`Number of alarm dispatches with KPI not met and KPI met · click a site to filter`}>
          <div className="plot">
            <RankBars w={L.p3c.w + 60} h={L.p3c.h} pl={190} pr={130}
                      items={top.slice(0, 8).map((g) => ({ k: g.sac, name: g.sac === '0' ? 'No site code' : siteName(g.sac), v: g.notMet,
                        lab: `${vi(g.notMet)} not met · ${vi(g.met)} met`, color: g.target.startsWith('60') ? 'var(--bad)' : 'var(--series-2)',
                        onClick: siteClick(g), faded: faded(x, 'st-site', `s:${g.sac}`) }))} />
          </div>
        </ChartCard>
        <ChartCard width={L.d - 60} title="KPI not met by suburb" sub={`${vi(subRows.length)} alarms with KPI not met · top suburbs`}>
          <div className="plot">
            <RankBars w={L.p3d.w - 60} h={L.p3d.h} pl={130} pr={110}
                      items={bySub.map(([k, n]) => ({ k, name: short(k, 20), v: n, lab: `${vi(n)} · ${pct(ratio(n, subRows.length))}`, color: 'var(--series-1)',
                        onClick: pick(x, 'st-suburb', `sb:${k}`, k, [['Suburb', k]]), faded: faded(x, 'st-suburb', `sb:${k}`) }))} />
          </div>
        </ChartCard>
      </div>
      <div id="row3">
        <ChartCard width={L.innerW} title="Site list" sub={`Most KPI not met first · ${vi(notMetAll)} alarm dispatches with KPI not met · click a row to filter`}>
          <SimpleTable head={['Site', 'Area', 'Site response target', 'KPI met', 'KPI not met', 'KPI met %', 'Median minutes past target (KPI not met)', 'Provider']}
                       rows={list.slice(0, 60).map((g) => [siteName(g.sac), g.area, g.target, vi(g.met), vi(g.notMet),
                         pct(ratio(g.met, g.meas)), Number.isFinite(g.late) ? `${vi(g.late)} min` : '–', g.prov])}
                       onRow={(i) => siteClick(list[i])} rowFaded={(i) => faded(x, 'st-site', `s:${list[i].sac}`)} />
        </ChartCard>
      </div>
    </>
  );
}

/* ── Page 1 · Overview (story version) ───────────────────────────────────── */
import { byGrain as _byGrain, weekKey as _weekKey, weekStart as _weekStart } from '@/lib/aggregate';
import { metric as _metric } from '@/lib/config';
import { GrainSeg as _GrainSeg } from '../ChartCard';
import { TrendChart as _TrendChart } from '../charts/TrendChart';
import type { Grain as _Grain } from '@/lib/types';

/* One period + x-axis rule for every trend chart: Mon–Sun weeks or calendar months, complete periods only
   (a partial one only when nothing is complete), labels clipped to the dates that have data. */
function periodAxis(rows: Row[], grain: _Grain, from: string, range: [number, number], plotW: number) {
  /* periods: complete ones only, so a 2-day edge week does not look like a fall. If none is complete
     (e.g. a 7-day filter that does not start on Monday), show the partial one with its day count. */
  const coverage = (x: { k: number | string }, g: _Grain = grain): [number, number] => {
    let a: number, b: number;
    if (g === 'day') { a = b = x.k as number; }
    else if (g === 'week') { a = _weekStart(x.k as number, from); b = a + 6; }
    else {
      const [yy, mo] = String(x.k).split('-').map(Number);
      a = Math.round((Date.UTC(yy, mo - 1, 1) - Date.parse(from + 'T00:00:00Z')) / 864e5);
      b = Math.round((Date.UTC(yy, mo, 0) - Date.parse(from + 'T00:00:00Z')) / 864e5);
    }
    return [Math.max(0, Math.min(b, range[1]) - Math.max(a, range[0]) + 1), b - a + 1];
  };
  const allPeriods = _byGrain(rows, grain, from);
  const complete = allPeriods.filter((x) => { const [have, need] = coverage(x); return have === need; });
  const periods = complete.length ? complete : allPeriods;
  const partialOnly = !complete.length && allPeriods.length > 0;
  const edgeDays = complete.length ? allPeriods.filter((x) => !complete.includes(x)).reduce((a, x) => a + coverage(x)[0], 0) : 0;
  /* x axis, one rule for every grain and period length:
     · one point → centred, labelled under it · 2+ months → equal-width months, label mid-month
     · shorter → points evenly spread, every point (or every k-th) labelled with its dates */
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const base = Date.parse(from + 'T00:00:00Z');
  const dOf = (t: number) => new Date(base + t * 864e5);
  const startT = (x: { k: number | string }) => (grain === 'week' ? _weekStart(x.k as number, from) : grain === 'day' ? (x.k as number)
    : Math.round((Date.UTC(+String(x.k).slice(0, 4), +String(x.k).slice(5, 7) - 1, 1) - base) / 864e5));
  const nameOf = (x: { k: number | string }): string => {
    const d = dOf(startT(x));
    if (grain === 'month') return `${MON[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
    if (grain === 'day') return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
    const s0 = Math.max(startT(x), range[0]), s1 = Math.min(startT(x) + 6, range[1]);
    const d2 = dOf(s0), e = dOf(s1);
    if (s0 === s1) return `${d2.getUTCDate()} ${MON[d2.getUTCMonth()]}`;
    return d2.getUTCMonth() === e.getUTCMonth() ? `${d2.getUTCDate()}–${e.getUTCDate()} ${MON[e.getUTCMonth()]}`
      : `${d2.getUTCDate()} ${MON[d2.getUTCMonth()]}–${e.getUTCDate()} ${MON[e.getUTCMonth()]}`;
  };
  const axis = (() => {
    const labels = periods.map((x) => { const [have, need] = coverage(x); return have < need ? `${nameOf(x)} (${have} of ${need} days)` : nameOf(x); });
    const n = periods.length;
    if (n <= 1) return { labels, pos: undefined, tickAt: labels.map((l) => ({ p: 0.5, label: l })) };
    const spanDays = startT(periods[n - 1]) - startT(periods[0]);
    if (grain === 'month' || spanDays >= 56) {
      if (grain === 'month') return { labels, pos: undefined, tickAt: labels.map((l, i) => ({ p: i / (n - 1), label: l })) };
      const mid = (x: { k: number | string }) => startT(x) + (grain === 'week' ? 3 : 0);
      const mpos = (t: number) => { const d = dOf(t); const dim = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); return d.getUTCFullYear() * 12 + d.getUTCMonth() + (d.getUTCDate() - 1) / dim; };
      const m0 = Math.floor(mpos(mid(periods[0]))), m1 = Math.floor(mpos(mid(periods[n - 1]))) + 1;
      return {
        labels, pos: periods.map((x) => (mpos(mid(x)) - m0) / (m1 - m0)),
        tickAt: Array.from({ length: m1 - m0 }, (_, i) => ({ p: (i + 0.5) / (m1 - m0), label: `${MON[(m0 + i) % 12]} ${String(Math.floor((m0 + i) / 12)).slice(2)}` })),
      };
    }
    const maxTicks = Math.max(2, Math.floor(plotW / (grain === 'week' ? 90 : 52)));
    const step = Math.max(1, Math.ceil(n / maxTicks));
    return { labels, pos: undefined, tickAt: labels.map((l, i) => ({ p: i / (n - 1), label: l })).filter((_, i) => i % step === 0) };
  })();
  return { coverage, allPeriods, periods, partialOnly, edgeDays, MON, dOf, startT, nameOf, axis };
}

export function OverviewStory({ rows, L, x, grain, onGrain, from, range }: P & {
  param: string; grain: _Grain; onGrain: (g: _Grain) => void; from: string; range: [number, number];
}) {
  const [series, setSeries] = useState<'alarms_sro' | 'alarm_dispatches'>('alarms_sro');
  const param = series;
  const [show, setShow] = useState<Record<string, boolean>>({ Total: true, Internal: true, Patis: true, Ozy: true });
  const received = sum(rows, 'Alarm Record'), handled = sum(rows, 'SRO Alarm'), disp = sum(rows, 'Alarm Dispatch');
  const dispRows = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const provRows = (x ? x.rowsFor('ov-prov') : rows).filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const provDisp = provRows.length;
  const byProv = ['Internal', 'Patis', 'Ozy'].map((k) => ({ k, n: provRows.filter((r) => r.d['Provider'] === k).length }));
  const restored = received - handled;
  const steps = [
    { k: 'Total alarms received in the period', n: received, extra: '', tip: `${vi(received)} alarm events in the selected period` },
    { k: 'Handled by SROs', n: handled, extra: '',
      tip: `${vi(handled)} alarms handled by SROs · ${vi(restored)} alarms closed under the protocol (single zone, restored within 10 seconds), no SRO action needed` },
    { k: 'Patrol dispatched', n: disp, extra: ` (${pct(ratio(disp, handled))})`,
      tip: `${vi(disp)} of the ${vi(handled)} alarms handled by SROs needed a patrol (${pct(ratio(disp, handled))})` },
  ];
  /* row 2 widths: the funnel card ends where the 2nd KPI card ends; the trend card takes the rest */
  const wA = Math.round((2 * (L.innerW - 48)) / 5 + 12), wB = L.innerW - 14 - wA;
  const fw = wA - 28, barW = fw - 150;
  /* trend: complete periods only, so a 2-day last week does not look like a drop to zero */
  const pm = _metric(param);
  const { coverage, periods, partialOnly, edgeDays, MON, dOf, axis } = periodAxis(rows, grain, from, range, wB - 28);

  const hours = Array.from({ length: 24 }, (_, h) => {
    const rs = dispRows.filter((r) => (r.m['Hour'] ?? -1) === h);
    return { h, v: share(rs), n: rs.length };
  });
  const avg = share(dispRows);
  const HW = L.c - 28, HH = L.p3c.h, hb = (HW - 34) / 24, hmax = 1;
  const hy = (v: number) => (HH - 20) - (v / hmax) * (HH - 34);
  /* monthly / weekly table: colour only the three columns that matter */
  const tPeriods = _byGrain(rows, grain === 'day' ? 'week' : grain, from);
  const cols: { k: string; head: string; f: (r: Row[]) => number; fmt: (v: number) => string; heat?: 'bad' | 'good' }[] = [
    { k: 'h', head: 'Handled by SROs', f: (r) => sum(r, 'SRO Alarm'), fmt: (v) => vi(v) },
    { k: 'd', head: 'Dispatched', f: (r) => sum(r, 'Alarm Dispatch'), fmt: (v) => vi(v) },
    { k: 's', head: 'Contractor share', f: (r) => share(r), fmt: (v) => pct(v), heat: 'bad' },
    { k: 'c', head: 'Contractor cost', f: (r) => alarmCost(r), fmt: (v) => fmt('money', v), heat: 'bad' },
    { k: 'l', head: 'KPI met', f: (r) => sla(r), fmt: (v) => pct(v), heat: 'good' },
  ];
  const byPeriod = new Map<string, Row[]>();
  for (const r of rows) {
    const key = grain === 'month' ? r.date.slice(0, 7) : String(_weekKey(r.t, from));
    byPeriod.set(key, [...(byPeriod.get(key) ?? []), r]);
  }
  const tg: _Grain = grain === 'day' ? 'week' : grain;
  const tab = tPeriods.map((p) => {
    const [have, need] = coverage(p, tg);
    let lab = p.label;
    if (tg === 'week') {
      const ws = Math.max(_weekStart(p.k as number, from), range[0]), we = Math.min(_weekStart(p.k as number, from) + 6, range[1]);
      const d = dOf(ws), e = dOf(we);
      lab = ws === we ? `${d.getUTCDate()} ${MON[d.getUTCMonth()]}` : d.getUTCMonth() === e.getUTCMonth() ? `${d.getUTCDate()}–${e.getUTCDate()} ${MON[e.getUTCMonth()]}`
        : `${d.getUTCDate()} ${MON[d.getUTCMonth()]}–${e.getUTCDate()} ${MON[e.getUTCMonth()]}`;
    } else lab = `${MON[+String(p.k).slice(5, 7) - 1]} ${String(p.k).slice(2, 4)}`;
    return { label: lab, note: have < need ? `${have} of ${need} days` : '', rs: byPeriod.get(String(p.k)) ?? [] };
  });
  const vals = cols.map((c) => tab.map((t) => c.f(t.rs)).filter(Number.isFinite));
  const heat = (ci: number, v: number) => {
    const c = cols[ci]; if (!c.heat || !Number.isFinite(v)) return undefined;
    const a = vals[ci], mn = Math.min(...a), mx = Math.max(...a); if (mx === mn) return undefined;
    const t = (v - mn) / (mx - mn);
    return c.heat === 'bad' ? { background: `color-mix(in srgb, var(--bad) ${Math.round(6 + t * 30)}%, transparent)` }
      : { background: `color-mix(in srgb, var(--bad) ${Math.round(6 + (1 - t) * 30)}%, transparent)` };
  };
  return (
    <>
      <div id="row2">
        <ChartCard width={wA} title="Alarms received, handled and dispatched" sub="How many alarms needed a patrol, and who went">
          <svg width={fw} height={L.p2a.h}>
            {steps.map((s, i) => {
              const y = 4 + i * 42, bw = Math.max(4, (s.n / (received || 1)) * barW);
              return (
                <g key={s.k} style={{ cursor: 'default' }}>
                  <title>{s.tip}</title>
                  <text x={0} y={y + 12} fontSize={12.5} fontWeight={600} style={{ fill: 'var(--ink)' }}>{s.k}</text>
                  <rect x={0} y={y + 19} width={bw} height={14} rx={4} style={{ fill: i === 2 ? 'var(--brand)' : 'var(--sub2)' }} />
                  <text x={bw + 8} y={y + 31} fontSize={13} fontWeight={600} style={{ fill: 'var(--ink)' }}>
                    {vi(s.n)}<tspan fontSize={11.5} fontWeight={500} style={{ fill: 'var(--ink3)' }}>{s.extra}</tspan>
                  </text>
                  <rect x={0} y={y} width={fw} height={38} style={{ fill: 'transparent' }} />
                </g>
              );
            })}
            {(() => {
              /* who attended the dispatched alarms: share of dispatches, KPI met % (alarm dispatches with a KPI result),
                 contractor cost. Click a provider to filter. */
              const y = 4 + 3 * 42 + 6, rh = 19, cN = 66, cBar = fw - cN - 205, cS = fw - 78, cC = fw;
              return (
                <g>
                  <text x={0} y={y + 10} fontSize={12.5} fontWeight={600} style={{ fill: 'var(--ink)' }}>Who attended the dispatched alarms</text>
                  <text x={cS} y={y + 24} fontSize={10} textAnchor="end" style={{ fill: 'var(--ink3)' }}>KPI met</text>
                  <text x={cC} y={y + 24} fontSize={10} textAnchor="end" style={{ fill: 'var(--ink3)' }}>Cost</text>
                  {byProv.map((p, i) => {
                    const yy = y + 30 + i * rh, sh = ratio(p.n, provDisp), id = `p:${p.k}`;
                    const pr = provRows.filter((r) => r.d['Provider'] === p.k);
                    return (
                      <g key={p.k} onClick={pick(x, 'ov-prov', id, p.k, [['Provider', p.k]])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'ov-prov', id) ? 0.35 : 1 }}>
                        <title>{`${p.k} · ${vi(p.n)} alarm dispatches (${pct(sh)}) · KPI met ${pct(sla(pr))} · contractor cost ${fmt('money', sum(pr, 'Invoice Amount (ex GST)'))}`}</title>
                        <rect x={0} y={yy - 2} width={fw} height={rh} style={{ fill: 'transparent' }} />
                        <rect x={0} y={yy + 2} width={9} height={9} rx={2} style={{ fill: PROV_COLOR[p.k] }} />
                        <text x={14} y={yy + 11} fontSize={11.5} style={{ fill: 'var(--ink)' }}>{p.k}</text>
                        <rect x={cN} y={yy + 1} width={cBar} height={11} rx={3} style={{ fill: 'var(--fill4)' }} />
                        <rect x={cN} y={yy + 1} width={Math.max(2, (Number.isFinite(sh) ? sh : 0) * cBar)} height={11} rx={3} style={{ fill: PROV_COLOR[p.k] }} />
                        <text x={cN + cBar + 6} y={yy + 11} fontSize={11} style={{ fill: 'var(--ink2)' }}>{`${vi(p.n)} · ${pct(sh, 0)}`}</text>
                        <text x={cS} y={yy + 11} fontSize={11.5} fontWeight={600} textAnchor="end" style={{ fill: 'var(--ink)' }}>{pct(sla(pr))}</text>
                        <text x={cC} y={yy + 11} fontSize={11.5} textAnchor="end" style={{ fill: 'var(--ink)' }}>{p.k === 'Internal' ? '–' : fmt('money', sum(pr, 'Invoice Amount (ex GST)'))}</text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}
          </svg>
        </ChartCard>
        <ChartCard width={wB} title={series === 'alarms_sro' ? 'Alarm response volume over time' : 'Patrol dispatches (for alarm response) over time'}
                   sub={partialOnly ? `The period covers part of a ${grain} only` : edgeDays ? `Complete ${grain}s only, ${edgeDays} edge days not shown` : undefined}
                   right={<div style={{ display: 'flex', gap: 8 }}>
                     <div className="seg sm">
                       <button className={series === 'alarms_sro' ? 'on' : undefined} onClick={() => setSeries('alarms_sro')}>Alarm volume</button>
                       <button className={series === 'alarm_dispatches' ? 'on' : undefined} onClick={() => setSeries('alarm_dispatches')}>Patrol dispatches</button>
                     </div>
                     <_GrainSeg grain={grain} onGrain={onGrain} />
                   </div>}>
          <div className="plot">
            <_TrendChart w={wB - 28} h={L.p2b.h + (partialOnly || edgeDays ? 0 : 17)} labels={axis.labels} fmt={(v) => fmt(pm.format, v)} pos={axis.pos} tickAt={axis.tickAt}
                         series={[{ name: pm.label, color: 'var(--series-1)', area: true, values: periods.map((x) => x.v[param] ?? 0) }]} />
          </div>
        </ChartCard>
      </div>
      <div id="row3">
        <ChartCard width={L.d + 40} title="KPI met by site response target" sub={noSlaNote(x ? x.rowsFor('rs-target') : rows)}>
          <div className="plot"><TargetChart rows={rows} x={x} w={L.d + 40 - 28} h={L.p3d.h} /></div>
        </ChartCard>
        <ChartCard width={L.c - 40} title={`Performance by ${grain === 'day' ? 'week' : grain}`}>
          <div className="tscroll">
            <table className="ptable" style={{ tableLayout: 'fixed', width: '100%' }}>
              <thead><tr><th>{grain === 'month' ? 'Month' : 'Week'}</th>{cols.map((c) => <th key={c.k}>{c.head}</th>)}</tr></thead>
              <tbody>
                {tab.map((t) => (
                  <tr key={t.label}>
                    <td>{t.label}{t.note && <div style={{ fontSize: 10.5, color: 'var(--ink3)', lineHeight: 1.2 }}>{t.note}</div>}</td>
                    {cols.map((c, ci) => { const v = c.f(t.rs); return <td key={c.k}>{c.heat ? <span className="heat" style={heat(ci, v)}>{c.fmt(v)}</span> : c.fmt(v)}</td>; })}
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td>Total</td>{cols.map((c) => <td key={c.k}>{c.fmt(c.f(rows))}</td>)}</tr></tfoot>
            </table>
          </div>
        </ChartCard>
      </div>
    </>
  );
}

/* ── Page · Management (Rosie 2026-11-27) ────────────────────────────────────
   How the operation is running: alarms received → handled by SROs → dispatched, and who went (from Overview);
   volume over time or by hour of day, alarms and/or dispatches on one chart; patrol workload by area (Internal vs
   Patis vs Ozy, with KPI met); KPI met by site response target or the top sites by alarms. */
/* Management row 3 (Rosie 2026-11-27): operating areas ranked by alarms received, each bar split by the alarm cause
   the SRC recorded (Root Cause), and how many of those alarms became security incidents */
const CAUSES: { k: string; col: string }[] = [
  { k: 'HUMAN', col: '#E8590C' }, { k: 'ENVIRONMENT', col: '#0D9488' }, { k: 'DEVICE', col: '#7C3AED' },
  { k: 'SITE', col: '#D97706' }, { k: 'Miscellaneous', col: 'var(--series-1)' }, { k: 'Other or not recorded', col: 'var(--fill4)' },
];
const causeOf = (r: Row) => { const c = r.d['Root Cause']; return CAUSES.some((o) => o.k === c) ? c : 'Other or not recorded'; };
const causeName = (k: string) => (k === k.toUpperCase() ? k.charAt(0) + k.slice(1).toLowerCase() : k);
function AlarmsByArea({ rows, w, h, x }: { rows: Row[]; w: number; h: number; x?: XCtx }) {
  /* drill-down (Rosie 2026-11-27): inside Human or Miscellaneous, the contributing causes the SRC recorded */
  const [view, setView] = useState<string>('area');
  const al = rows.filter((r) => (r.m['Alarm Record'] ?? 0) > 0);
  const areas = ['North', 'East', 'South', 'West'].map((a) => {
    const rs = al.filter((r) => r.d['Operating Area'] === a);
    return { a, n: rs.length, inc: rs.filter((r) => isIncident(r)).length, parts: CAUSES.map((c) => rs.filter((r) => causeOf(r) === c.k).length) };
  }).filter((o) => o.n > 0).sort((p, q) => q.n - p.n);
  const top = areas[0];
  const title = '3 · Where? Alarms by area and cause';
  /* grouped contributing causes inside the picked root cause; every group listed (scroll), largest first */
  const drill = view === 'area' ? null : (() => {
    const rs = al.filter((r) => (r.d['Root Cause'] || 'Not recorded') === view);
    const g = new Map<string, Row[]>();
    for (const r of rs) { const k = causeGroup(r.d['Root Cause'] ?? '', r.d['Contributing Cause'] ?? ''); const l = g.get(k); if (l) l.push(r); else g.set(k, [r]); }
    const list = [...g.entries()].map(([k, v]) => {
      const raw = new Map<string, number>(); for (const r of v) { const c = r.d['Contributing Cause'] || 'Not recorded'; raw.set(c, (raw.get(c) ?? 0) + 1); }
      return { k, n: v.length, inc: v.filter((r) => isIncident(r)).length, raw: [...raw].sort((a, b) => b[1] - a[1]) };
    }).sort((a, b) => (a.k === 'Not specified' ? 1 : b.k === 'Not specified' ? -1 : b.n - a.n));
    return { total: rs.length, list };
  })();
  const dTitle = `3 · What? Inside ${causeName(view)} alarms`;
  const causesHere = [...new Set(al.map((r) => r.d['Root Cause'] || 'Not recorded'))].sort((a, b) => al.filter((r) => r.d['Root Cause'] === b).length - al.filter((r) => r.d['Root Cause'] === a).length);
  const views = (
    <label className="mgsel" title="Pick a cause to see what sits inside it">
      <select value={view} onChange={(e) => setView(e.target.value)}>
        <option value="area">By area</option>
        <optgroup label="Inside a cause">{causesHere.map((k) => <option key={k} value={k}>{causeName(k)}</option>)}</optgroup>
      </select>
    </label>
  );
  if (drill) {
    const H2 = h - 4, mx2 = Math.max(1, ...drill.list.map((o) => o.n));
    const col = CAUSES.find((c) => c.k === view)?.col ?? 'var(--ink3)';
    return (
      <ChartCard width={w} title={dTitle} right={views}>
        <div className="mgd" style={{ height: H2 }}>
          <div className="mgd-head"><span>{`Contributing cause · ${vi(drill.total)} ${causeName(view).toLowerCase()} alarms`}</span><span /><span>Alarms</span><span className="r">Incidents</span></div>
          <div className="mgd-list">
            {drill.list.map((o, i) => {
              const id = `d:${view}:${o.k}`;
              return (
                <div key={o.k} className="mgd-row" onClick={pick(x, 'mg-cause', id, `${causeName(view)} · ${o.k}`, [['Root Cause', view], ['Cause group', o.k]])}
                     style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'mg-cause', id) ? 0.35 : 1 }}
                     title={`${o.k}: ${vi(o.n)} of ${vi(drill.total)} (${pct(ratio(o.n, drill.total), 0)}) · ${vi(o.inc)} became incidents${o.raw.length > 1 || o.raw[0]?.[0] !== o.k ? `\nRecorded as: ${o.raw.map(([c, v]) => `${c} (${vi(v)})`).join(', ')}` : ''}\nClick to filter`}>
                  <span className={`mgd-l${i === 0 ? ' b' : ''}`}>{o.k}</span>
                  <span className="mgd-bar"><i style={{ width: `${Math.max(1, (o.n / mx2) * 100)}%`, background: col, opacity: o.k === 'Not specified' ? 0.4 : 1 }} /></span>
                  <span className="mgd-n"><b>{vi(o.n)}</b>{` (${pct(ratio(o.n, drill.total), 0)})`}</span>
                  <span className="mgd-i"><b>{vi(o.inc)}</b>{` (${pct(ratio(o.inc, o.n), 1)})`}</span>
                </div>
              );
            })}
          </div>
        </div>
      </ChartCard>
    );
  }
  const W = w - 28, H = h - 24, labW = 64, rightW = 132, bw = W - labW - rightW - 8;
  const rh = Math.floor((H - 18) / Math.max(1, areas.length)), mx = Math.max(1, ...areas.map((o) => o.n));
  return (
    <ChartCard width={w} title={title} right={views}
               legend={<div className="lgd">{CAUSES.map((c) => <span key={c.k} className="li"><i style={{ background: c.col }} />{causeName(c.k)}</span>)}</div>}>
      <svg width={W} height={H}>
        <text x={W} y={11} fontSize={10.5} textAnchor="end" style={{ fill: 'var(--ink3)' }}>Alarms that became incidents</text>
        {areas.map((o, i) => {
          const y0 = 18 + i * rh, bh = Math.min(26, rh - 10);
          let acc = 0;
          return (
            <g key={o.a}>
              <text x={0} y={y0 + rh / 2 + 4} fontSize={12.5} fontWeight={600} style={{ fill: 'var(--ink)' }}>{o.a}</text>
              {CAUSES.map((c, ci) => {
                const v = o.parts[ci], x0 = labW + (acc / mx) * bw, wd = (v / mx) * bw, id = `c:${o.a}:${c.k}`; acc += v;
                const conds: XF['conds'] = c.k === 'Other or not recorded' ? [['Operating Area', o.a]] : [['Operating Area', o.a], ['Root Cause', c.k]];
                return (
                  <rect key={c.k} x={x0} y={y0 + (rh - bh) / 2} width={Math.max(0, wd)} height={bh} style={{ fill: c.col, cursor: x ? 'pointer' : undefined, opacity: faded(x, 'mg-cause', id) ? 0.3 : 1 }}
                        onClick={pick(x, 'mg-cause', id, `${o.a} · ${causeName(c.k)}`, conds)}>
                    <title>{`${o.a} · ${causeName(c.k)}: ${vi(v)} of ${vi(o.n)} alarms (${pct(ratio(v, o.n), 0)}) · click to filter`}</title>
                  </rect>
                );
              })}
              <text x={labW + (o.n / mx) * bw + 6} y={y0 + rh / 2 + 4} fontSize={11.5} fontWeight={600} style={{ fill: 'var(--ink)' }}>{vi(o.n)}</text>
              <text x={W} y={y0 + rh / 2 + 4} fontSize={12} textAnchor="end" style={{ fill: 'var(--ink3)' }}>
                <tspan fontWeight={700} style={{ fill: 'var(--ink)' }}>{vi(o.inc)}</tspan>{` (${pct(ratio(o.inc, o.n), 1)})`}
              </text>
            </g>
          );
        })}
      </svg>
    </ChartCard>
  );
}

/* Management row 3 right (Rosie 2026-11-27): sites with the most incidents, split by incident type, security or site
   left unsecured, the same split as the Executive overview (Rosie 2026-12-07); the causes are in the tooltip */
function TopIncidentSites({ rows, w, h, x }: { rows: Row[]; w: number; h: number; x?: XCtx }) {
  const inc = rows.filter((r) => isIncident(r));
  const g = new Map<string, Row[]>();
  for (const r of inc) { const k = r.d['LOC #']; const l = g.get(k); if (l) l.push(r); else g.set(k, [r]); }
  const top = [...g.entries()].map(([loc, rs]) => ({ loc, area: rs[0].d['Operating Area'], rs, parts: INC_TYPES.map((gr) => rs.filter((r) => incType(r.d['Contributing Cause'] ?? '') === gr.k).length) }))
    .sort((a, b) => b.rs.length - a.rs.length).slice(0, 6);
  const t0 = top[0];
  const title = t0 ? `${siteName(t0.loc)}: most incidents (${vi(t0.rs.length)})` : 'Sites with the most incidents';
  const byAlarm = inc.filter((r) => (r.m['Alarm Record'] ?? 0) > 0).length;
  const W = w - 28, H = h - 24, labW = 132, valW = 96, bw = W - labW - valW; // header height already allows a sub-title
  const rh = Math.floor((H - 2) / Math.max(1, top.length)), mx = Math.max(1, ...top.map((o) => o.rs.length));
  return (
    <ChartCard width={w} title={title} sub={`All ${vi(inc.length)} incidents (${vi(byAlarm)} found by alarms, ${vi(inc.length - byAlarm)} by patrol or call)`}
               legend={<div className="lgd">{INC_TYPES.map((gr) => <span key={gr.k} className="li"><i style={{ background: gr.col }} />{gr.k}</span>)}</div>}>
      {!top.length ? <div className="empty" style={{ height: H }}>No incidents in the period</div> : (
        <svg width={W} height={H}>
          {top.map((o, i) => {
            const y0 = 1 + i * rh, bh = Math.min(22, rh - 8), id = `s:${o.loc}`;
            const exact = new Map<string, number>();
            for (const r of o.rs) { const c = causeGroup(r.d['Root Cause'] ?? '', r.d['Contributing Cause'] ?? ''); exact.set(c, (exact.get(c) ?? 0) + 1); }
            let acc = 0;
            return (
              <g key={o.loc} onClick={pick(x, 'mg-isite', id, `${siteName(o.loc)}`, [['LOC #', o.loc]])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'mg-isite', id) ? 0.35 : 1 }}>
                <title>{`${siteName(o.loc)} (${o.area}): ${vi(o.rs.length)} incidents (${vi(o.rs.filter((r) => (r.m['Alarm Record'] ?? 0) > 0).length)} found by alarm) · ${[...exact].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')} · click to filter`}</title>
                <rect x={0} y={y0} width={W} height={rh - 2} style={{ fill: 'transparent' }} />
                <text x={0} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{`${siteName(o.loc)}`}<tspan fontWeight={400} style={{ fill: 'var(--ink3)' }}>{` · ${o.area === 'Not recorded' ? 'area n/a' : o.area}`}</tspan></text>
                {INC_TYPES.map((gr, k) => { const v = o.parts[k], x0 = labW + (acc / mx) * bw, wd = (v / mx) * bw; acc += v;
                  return <rect key={gr.k} x={x0} y={y0 + (rh - bh) / 2} width={Math.max(0, wd)} height={bh} style={{ fill: gr.col }} />; })}
                <text x={W} y={y0 + rh / 2 + 4} fontSize={12} textAnchor="end" style={{ fill: 'var(--ink3)' }}>
                  <tspan fontWeight={700} style={{ fill: 'var(--ink)' }}>{vi(o.rs.length)}</tspan>{` (${pct(ratio(o.rs.length, inc.length), 0)} of all)`}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </ChartCard>
  );
}

/* Ops slot 2 (Rosie 2026-12-07): alarms handled by SROs, by the alarm cause the SRC recorded (Root Cause): how many
   were closed remotely and how many needed a patrol, with the incidents among them. Sorted by dispatches. */
function CauseDispatch({ rows, w, h, x }: { rows: Row[]; w: number; h: number; x?: XCtx }) {
  /* drill-down (moved here from the area chart, Rosie 2026-12-07): inside one alarm cause, the contributing causes */
  const [view, setView] = useState<string>('all');
  const hd = rows.filter((r) => (r.m['SRO Alarm'] ?? 0) > 0);
  const isD = (r: Row) => (r.m['Alarm Dispatch'] ?? 0) > 0;
  type It = { k: string; label: string; n: number; d: number; inc: number; conds: XF['conds'] };
  const mk = (k: string, label: string, rs: Row[], conds: XF['conds']): It => { const d = rs.filter(isD); return { k, label, n: rs.length, d: d.length, inc: d.filter((r) => isIncident(r)).length, conds }; };
  const MAXR = 6;
  let list: It[], more = 0;
  if (view === 'all') {
    list = CAUSES.map((c) => mk(c.k, causeName(c.k), hd.filter((r) => causeOf(r) === c.k), c.k === 'Other or not recorded' ? [] : [['SRO Alarm', '1'], ['Root Cause', c.k]]))
      .filter((o) => o.n > 0).sort((u, v) => (u.k === 'Other or not recorded' ? 1 : v.k === 'Other or not recorded' ? -1 : v.d - u.d));
  } else {
    const rs = hd.filter((r) => causeOf(r) === view), g = new Map<string, Row[]>();
    for (const r of rs) { const k = causeGroup(r.d['Root Cause'] ?? '', r.d['Contributing Cause'] ?? ''); const l = g.get(k); if (l) l.push(r); else g.set(k, [r]); }
    const all = [...g.entries()].map(([k, v]) => mk(k, k, v, view === 'Other or not recorded' ? [] : [['SRO Alarm', '1'], ['Root Cause', view], ['Cause group', k]])).sort((u, v) => v.d - u.d || v.n - u.n);
    list = all.slice(0, MAXR); more = all.length - list.length;
  }
  const tot = list.reduce((a, o) => a + o.n, 0) + (view === 'all' ? 0 : 0), dTot = list.reduce((a, o) => a + o.d, 0);
  const base = view === 'all' ? hd : hd.filter((r) => causeOf(r) === view), bD = base.filter(isD).length;
  const short = (t: string) => (t.length > 28 ? t.slice(0, 27) + '…' : t), fs = view === 'all' ? 12.5 : 12;
  const W = w - 28, H = h - 24, labW = Math.ceil(Math.max(60, ...list.map((o) => textW(short(o.label), fs)))) + LAB_GAP, rightW = 120, bw = W - labW - rightW - 8;
  const rh = Math.floor((H - 18) / Math.max(1, list.length)), mx = Math.max(1, ...list.map((o) => o.n));
  const C_COL = 'color-mix(in srgb, var(--series-1) 28%, var(--card))', D_COL = '#E8590C';
  const present = CAUSES.filter((c) => hd.some((r) => causeOf(r) === c.k)).map((c) => c.k);
  const picker = (
    <label className="mgsel" title="Pick an alarm cause to see the contributing causes inside it">
      <select value={view} onChange={(e) => setView(e.target.value)}>
        <option value="all">All causes</option>
        <optgroup label="Inside a cause">{present.map((k) => <option key={k} value={k}>{causeName(k)}</option>)}</optgroup>
      </select>
    </label>
  );
  void tot; void dTot;
  return (
    <ChartCard width={w} title={view === 'all' ? '2 · Why? Alarms closed remotely vs dispatched, by alarm cause' : `2 · Why? Inside ${causeName(view)} alarms`}
               sub={view === 'all' ? `${vi(base.length)} alarms handled by SROs · ${vi(bD)} dispatched (${pct(ratio(bD, base.length), 0)})`
                 : `${vi(base.length)} ${causeName(view).toLowerCase()} alarms · ${vi(bD)} dispatched${more ? ` · top ${MAXR} of ${MAXR + more} contributing causes` : ''}`}
               right={picker}
               legend={<div className="lgd"><span className="li"><i style={{ background: D_COL }} />Dispatched</span><span className="li"><i style={{ background: C_COL }} />Closed remotely</span></div>}>
      {!list.length ? <div className="empty" style={{ height: H }}>No alarms handled by SROs in the period</div> : (
        <svg width={W} height={H}>
          <text x={W} y={11} fontSize={10.5} textAnchor="end" style={{ fill: 'var(--ink3)' }}>Dispatched · incidents</text>
          {list.map((o, i) => {
            const y0 = 18 + i * rh, bh = Math.min(22, rh - 8), id = `dc:${view}:${o.k}`, wd = (o.d / mx) * bw, wc = ((o.n - o.d) / mx) * bw;
            const can = !!x && o.conds.length > 0, dm = xfDim(x, 'mg-dcause');
            const segClick = (k: 'd' | 'c') => (can ? pick(x, 'mg-dcause', `${id}:${k}`, `${o.label} · ${k === 'd' ? 'dispatched' : 'closed remotely'}`, [...o.conds, ['Alarm Dispatch', k === 'd' ? '1' : '0']]) : undefined);
            return (
              <g key={o.k} style={{ opacity: dm.row(id) ? 0.35 : 1 }}>
                <title>{`${o.label}: ${vi(o.n)} alarms handled · ${vi(o.d)} dispatched (${pct(ratio(o.d, o.n), 0)}) · ${vi(o.n - o.d)} closed remotely · ${vi(o.inc)} of the dispatches ${o.inc === 1 ? 'was an incident' : 'were incidents'}${can ? ' · click the name for the whole bar, a segment for that part' : ''}`}</title>
                <g onClick={can ? pick(x, 'mg-dcause', id, `${o.label} alarms`, o.conds) : undefined} style={{ cursor: can ? 'pointer' : undefined }}>
                  <rect x={0} y={y0} width={labW - 4} height={rh - 2} style={{ fill: 'transparent' }} />
                  <text x={0} y={y0 + rh / 2 + 4} fontSize={fs} fontWeight={600} style={{ fill: 'var(--ink)' }}>{short(o.label)}</text>
                </g>
                <rect x={labW} y={y0 + (rh - bh) / 2} width={Math.max(0, wd)} height={bh} onClick={segClick('d')} style={{ fill: D_COL, cursor: can ? 'pointer' : undefined, opacity: dm.seg(id, 'd') && !dm.row(id) ? 0.35 : 1 }} />
                <rect x={labW + wd} y={y0 + (rh - bh) / 2} width={Math.max(0, wc)} height={bh} onClick={segClick('c')} style={{ fill: C_COL, cursor: can ? 'pointer' : undefined, opacity: dm.seg(id, 'c') && !dm.row(id) ? 0.35 : 1 }} />
                {wd >= 34 && <text x={labW + wd / 2} y={y0 + rh / 2 + 4} fontSize={11} fontWeight={600} textAnchor="middle" style={{ fill: '#fff', pointerEvents: 'none' }}>{pct(ratio(o.d, o.n), 0)}</text>}
                <text x={W} y={y0 + rh / 2 + 4} fontSize={12} textAnchor="end" style={{ fill: 'var(--ink3)' }}>
                  <tspan fontWeight={700} style={{ fill: 'var(--ink)' }}>{vi(o.d)}</tspan>{` of ${vi(o.n)} · `}<tspan fontWeight={700} style={{ fill: 'var(--ink)' }}>{vi(o.inc)}</tspan>
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </ChartCard>
  );
}

/* Ops slot 4 (Rosie 2026-12-07): sites that needed a patrol most often, split by who went, with how many of those
   dispatches were incidents (repeat dispatches with no incident are candidates for a device or rule fix) */
function DispatchSites({ rows, w, h, x }: { rows: Row[]; w: number; h: number; x?: XCtx }) {
  /* grouped by the 4 operating areas, suburb names inside each, instead of one ranking (Rosie 2026-12-07) */
  const dr = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const PV = ['Internal', 'Patis', 'Ozy'], AREAS = ['North', 'East', 'South', 'West'];
  /* stretched to fill the card; column header only on the top row of areas, no footer (Rosie 2026-12-07) */
  const W = w - 28, H = h - 24, GX = 22, GY = 10, qW = (W - GX) / 2, qH = (H - GY) / 2, hdH = 22, N = 4, rh = Math.min(30, (qH - hdH) / N), bh = Math.min(14, rh - 6);
  const groups = AREAS.map((a) => {
    const rs = dr.filter((r) => r.d['Operating Area'] === a), g = new Map<string, Row[]>();
    for (const r of rs) { const k = r.d['LOC #']; const l = g.get(k); if (l) l.push(r); else g.set(k, [r]); }
    const sites = [...g.entries()].map(([loc, v]) => ({ loc, n: v.length, inc: v.filter((r) => isIncident(r)).length, parts: PV.map((p) => v.filter((r) => r.d['Provider'] === p).length) }))
      .sort((u, v) => v.n - u.n);
    return { a, n: rs.length, inc: rs.filter((r) => isIncident(r)).length, nSites: sites.length, top: sites.slice(0, N) };
  });
  const mx = Math.max(1, ...groups.flatMap((g) => g.top.map((o) => o.n)));
  const labW = Math.ceil(Math.max(50, ...groups.flatMap((g) => g.top.map((o) => textW(siteName(o.loc), 12))))) + LAB_GAP, rightW = 52, bw = qW - labW - rightW;
  const dm = xfDim(x, 'mg-dsite');
  return (
    <ChartCard width={w} title="3 · Where? Top 4 sites by dispatches in each area, by provider"
               legend={<div className="lgd">{PV.map((p) => <span key={p} className="li"><i style={{ background: PROV_COLOR[p] }} />{p}</span>)}</div>}>
      {!dr.length ? <div className="empty" style={{ height: H }}>No dispatches in the period</div> : (
        <svg width={W} height={H}>
          {groups.map((g, gi) => {
            const ox = (gi % 2) * (qW + GX), oy = Math.floor(gi / 2) * (qH + GY), aid = `da:${g.a}`;
            const areaConds: XF['conds'] = [['Alarm Dispatch', '1'], ['Operating Area', g.a]];
            return (
              <g key={g.a} transform={`translate(${ox},${oy})`} style={{ opacity: dm.row(aid) ? 0.35 : 1 }}>
                <g onClick={g.n ? pick(x, 'mg-dsite', aid, `${g.a} dispatches`, areaConds) : undefined} style={{ cursor: x && g.n ? 'pointer' : undefined }}>
                  <title>{`${g.a}: ${vi(g.n)} dispatches at ${vi(g.nSites)} sites · ${vi(g.inc)} ${g.inc === 1 ? 'was an incident' : 'were incidents'}${x ? ' · click to filter the whole area' : ''}`}</title>
                  <rect x={0} y={0} width={qW} height={hdH - 4} style={{ fill: 'transparent' }} />
                  <text x={0} y={13} fontSize={12.5} fontWeight={800} style={{ fill: 'var(--brand)' }}>{g.a}
                    <tspan fontWeight={400} fontSize={11.5} style={{ fill: 'var(--ink3)' }}>{`  ${vi(g.n)} dispatches · ${vi(g.nSites)} sites`}</tspan></text>
                  {gi < 2 && <text x={qW} y={13} fontSize={10.5} textAnchor="end" style={{ fill: 'var(--ink3)' }}>Disp. · inc.</text>}
                  <line x1={0} x2={qW} y1={hdH - 4} y2={hdH - 4} style={{ stroke: 'var(--line)' }} />
                </g>
                {!g.top.length && <text x={0} y={hdH + 14} fontSize={11.5} style={{ fill: 'var(--ink3)' }}>No dispatches</text>}
                {g.top.map((o, i) => {
                  const y0 = hdH + i * rh, id = `${aid}:${o.loc}`, whole: XF['conds'] = [['Alarm Dispatch', '1'], ['LOC #', o.loc]];
                  let acc = 0;
                  return (
                    <g key={o.loc} style={{ opacity: dm.row(id) && !dm.row(aid) ? 0.35 : 1 }}>
                      <title>{`${siteName(o.loc)} (${g.a}): ${vi(o.n)} dispatches · ${PV.map((p, k) => `${p} ${vi(o.parts[k])}`).join(' · ')} · ${vi(o.inc)} ${o.inc === 1 ? 'was an incident' : 'were incidents'}${x ? ' · click the name for the whole bar, a segment for one provider' : ''}`}</title>
                      <g onClick={pick(x, 'mg-dsite', id, siteName(o.loc), whole)} style={{ cursor: x ? 'pointer' : undefined }}>
                        <rect x={0} y={y0} width={labW - 4} height={rh - 1} style={{ fill: 'transparent' }} />
                        <text x={0} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{siteName(o.loc)}</text>
                      </g>
                      {PV.map((p, k) => { const v = o.parts[k], x0 = labW + (acc / mx) * bw, wd = (v / mx) * bw; acc += v;
                        return <rect key={p} x={x0} y={y0 + (rh - bh) / 2} width={Math.max(0, wd)} height={bh} onClick={v ? pick(x, 'mg-dsite', `${id}:${p}`, `${siteName(o.loc)} · ${p}`, [...whole, ['Provider', p]]) : undefined}
                                     style={{ fill: PROV_COLOR[p], cursor: x ? 'pointer' : undefined, opacity: dm.seg(id, p) && !dm.row(id) ? 0.35 : 1 }} />; })}
                      <text x={qW} y={y0 + rh / 2 + 4} fontSize={12} textAnchor="end" style={{ fill: 'var(--ink3)' }}>
                        <tspan fontWeight={700} style={{ fill: 'var(--ink)' }}>{vi(o.n)}</tspan>{' · '}<tspan fontWeight={700} style={{ fill: o.inc ? 'var(--ink)' : 'var(--ink3)' }}>{vi(o.inc)}</tspan>
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      )}
    </ChartCard>
  );
}

/* Ops slot 4 (Rosie 2026-12-07): a dispatch is the required check, so the lever is patrol time, not the dispatch.
   Average Travel time (min) = dispatched → on site, and Time on site (min) = on site → off site, per dispatch, by area
   and provider, same 2×2 areas as chart 3. Only dispatches with both times recorded are averaged; the rest are counted. */
function PatrolTime({ rows, w, h, x }: { rows: Row[]; w: number; h: number; x?: XCtx }) {
  const dr = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  /* the loader reads a blank time as 0, so "recorded" = both times above 0 (14 dispatches with a real 0 drop out too) */
  const ok = dr.filter((r) => (r.m['Travel (min)'] ?? 0) > 0 && (r.m['Time on Site (min)'] ?? 0) > 0);
  const PV = ['Internal', 'Patis', 'Ozy'], AREAS = ['North', 'East', 'South', 'West'];
  const avg = (rs: Row[], c: string) => (rs.length ? rs.reduce((a, r) => a + r.m[c], 0) / rs.length : 0);
  const groups = AREAS.map((a) => {
    const ra = ok.filter((r) => r.d['Operating Area'] === a);
    return { a, all: dr.filter((r) => r.d['Operating Area'] === a).length, n: ra.length, tr: avg(ra, 'Travel (min)'), os: avg(ra, 'Time on Site (min)'),
      rows: PV.map((p) => { const rp = ra.filter((r) => r.d['Provider'] === p); return { p, n: rp.length, tr: avg(rp, 'Travel (min)'), os: avg(rp, 'Time on Site (min)') }; }) };
  });
  /* stretched to fill the card; providers with no timed dispatch in an area hidden; no footer (Rosie 2026-12-07) */
  const W = w - 28, H = h - 24, GX = 22, GY = 10, qW = (W - GX) / 2, qH = (H - GY) / 2, hdH = 22, rh = Math.min(30, (qH - hdH) / 3), bh = Math.min(14, rh - 6);
  const mx = Math.max(1, ...groups.flatMap((g) => g.rows.filter((o) => o.n).map((o) => o.tr + o.os)));
  const labW = Math.ceil(Math.max(...PV.map((p) => textW(p, 12)))) + LAB_GAP, rightW = 70, bw = qW - labW - rightW;
  const TR = 'var(--series-1)', OS = '#F4B740', dm = xfDim(x, 'mg-ptime');
  const m0 = (v: number) => `${Math.round(v)}`;
  return (
    <ChartCard width={w} title="4 · How long? Patrol time per dispatch, travel vs on site"
               legend={<div className="lgd"><span className="li"><i style={{ background: TR }} />Travel</span><span className="li"><i style={{ background: OS }} />On site</span></div>}>
      {!ok.length ? <div className="empty" style={{ height: H, flexDirection: 'column', gap: 4, textAlign: 'center' }}>
          {dr.length ? <><b>{`${vi(dr.length)} ${dr.length === 1 ? 'dispatch' : 'dispatches'} selected, none with a travel and on-site time`}</b>
            <span>{(() => { const c = new Map<string, number>(); for (const r of dr) { const k = /Cancelled/i.test(r.d['No KPI Result Reason'] ?? '') ? 'patrol cancelled' : /order/i.test(r.d['No KPI Result Reason'] ?? '') ? 'times out of order' : 'time not recorded'; c.set(k, (c.get(k) ?? 0) + 1); }
              return [...c].sort((u, v) => v[1] - u[1]).map(([k, n]) => `${vi(n)} ${k}`).join(' · '); })()}</span></> : 'No dispatches in the period'}
        </div> : (
        <svg width={W} height={H}>
          {groups.map((g, gi) => {
            const ox = (gi % 2) * (qW + GX), oy = Math.floor(gi / 2) * (qH + GY), aid = `pa:${g.a}`;
            const ac: XF['conds'] = [['Alarm Dispatch', '1'], ['Operating Area', g.a]];
            return (
              <g key={g.a} transform={`translate(${ox},${oy})`} style={{ opacity: dm.row(aid) ? 0.35 : 1 }}>
                <g onClick={g.n ? pick(x, 'mg-ptime', aid, `${g.a} dispatches`, ac) : undefined} style={{ cursor: x && g.n ? 'pointer' : undefined }}>
                  <title>{`${g.a}: average ${m0(g.tr)} min travel + ${m0(g.os)} min on site per dispatch, over ${vi(g.n)} of ${vi(g.all)} dispatches (the rest have no travel or on-site time)${x ? ' · click to filter the whole area' : ''}`}</title>
                  <rect x={0} y={0} width={qW} height={hdH - 4} style={{ fill: 'transparent' }} />
                  <text x={0} y={13} fontSize={12.5} fontWeight={800} style={{ fill: 'var(--brand)' }}>{g.a}
                    <tspan fontWeight={400} fontSize={11.5} style={{ fill: 'var(--ink3)' }}>{`  ${m0(g.tr + g.os)} min avg`}</tspan></text>
                  {gi < 2 && <text x={qW} y={13} fontSize={10.5} textAnchor="end" style={{ fill: 'var(--ink3)' }}>min · disp.</text>}
                  <line x1={0} x2={qW} y1={hdH - 4} y2={hdH - 4} style={{ stroke: 'var(--line)' }} />
                </g>
                {!g.n && <text x={0} y={hdH + 14} fontSize={11.5} style={{ fill: 'var(--ink3)' }}>{g.all ? `${vi(g.all)} ${g.all === 1 ? 'dispatch' : 'dispatches'}, none with times` : 'No dispatches'}</text>}
                {g.rows.filter((o) => o.n).map((o, i) => {
                  const y0 = hdH + i * rh, id = `${aid}:${o.p}`, wc: XF['conds'] = [...ac, ['Provider', o.p]];
                  const wt = (o.tr / mx) * bw, wo = (o.os / mx) * bw;
                  return (
                    <g key={o.p} onClick={o.n ? pick(x, 'mg-ptime', id, `${g.a} · ${o.p}`, wc) : undefined} style={{ cursor: x && o.n ? 'pointer' : undefined, opacity: dm.row(id) && !dm.row(aid) ? 0.35 : 1 }}>
                      <title>{o.n ? `${g.a} · ${o.p}: ${m0(o.tr)} min travel + ${m0(o.os)} min on site on average, ${vi(o.n)} dispatches${x ? ' · click to filter' : ''}` : `${g.a} · ${o.p}: no dispatches with both times`}</title>
                      <rect x={0} y={y0} width={qW} height={rh - 1} style={{ fill: 'transparent' }} />
                      <text x={0} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} style={{ fill: o.n ? 'var(--ink)' : 'var(--ink3)' }}>{o.p}</text>
                      {o.n > 0 && <>
                        <rect x={labW} y={y0 + (rh - bh) / 2} width={wt} height={bh} style={{ fill: TR }} />
                        <rect x={labW + wt} y={y0 + (rh - bh) / 2} width={wo} height={bh} style={{ fill: OS }} />
                        {wt >= 26 && <text x={labW + wt / 2} y={y0 + rh / 2 + 3.5} fontSize={10} fontWeight={600} textAnchor="middle" style={{ fill: '#fff', pointerEvents: 'none' }}>{m0(o.tr)}</text>}
                      </>}
                      <text x={qW} y={y0 + rh / 2 + 4} fontSize={12} textAnchor="end" style={{ fill: 'var(--ink3)' }}>
                        {o.n ? <><tspan fontWeight={700} style={{ fill: 'var(--ink)' }}>{m0(o.tr + o.os)}</tspan>{` · ${vi(o.n)}`}</> : '–'}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      )}
    </ChartCard>
  );
}

/* Ops slot 4 (Rosie 2026-12-07): every incident in the period, by how it was found and, for alarm-raised ones, what
   the patrol did. Same rules as the Executive overview: found by an alarm = Alarm Record 1; late = KPI measured and
   not met (response > target); otherwise Work Type Tasking = routine patrol, Call/other = call. */
function IncidentHandling({ rows, w, h, x }: { rows: Row[]; w: number; h: number; x?: XCtx }) {
  const inc = rows.filter((r) => isIncident(r));
  const al = (r: Row) => (r.m['Alarm Record'] ?? 0) > 0, dp = (r: Row) => (r.m['Alarm Dispatch'] ?? 0) > 0;
  const ms = (r: Row) => (r.m['KPI Measured'] ?? 0) > 0, met = (r: Row) => (r.m['KPI Met'] ?? 0) > 0;
  const tres = (r: Row) => (r.d['Contributing Cause'] ?? '').trim() === 'Trespass - Unauthorised Entry';
  const A = inc.filter(al), noP = A.filter((r) => !dp(r));
  const groups: { k: string; g: string; col: string; n: number; tip: string }[] = [
    { g: 'Found by an alarm', k: 'Patrol on site within target', col: 'var(--series-1)', n: A.filter((r) => dp(r) && ms(r) && met(r)).length, tip: 'Patrol sent and on site within the site target (KPI met)' },
    { g: 'Found by an alarm', k: 'Patrol arrived after target', col: 'var(--bad)', n: A.filter((r) => dp(r) && ms(r) && !met(r)).length, tip: 'Patrol sent, arrived after the site target (KPI not met)' },
    { g: 'Found by an alarm', k: 'Patrol sent, no KPI result', col: 'color-mix(in srgb, var(--series-1) 45%, var(--card))', n: A.filter((r) => dp(r) && !ms(r)).length, tip: 'Patrol sent but no on-site time or times out of order' },
    { g: 'Found by an alarm', k: 'No patrol sent', col: '#94A3B8', n: noP.length, tip: `Closed by the SRO without a patrol · ${vi(noP.filter(tres).length)} of them trespass` },
    { g: 'Found another way', k: 'Routine patrol', col: '#0D9488', n: inc.filter((r) => !al(r) && r.d['Work Type'] === 'Tasking').length, tip: 'Found by a patrol on a routine run' },
    { g: 'Found another way', k: 'Call or other report', col: '#A855F7', n: inc.filter((r) => !al(r) && r.d['Work Type'] === 'Call/other').length, tip: 'Reported by a call or another way' },
  ];
  const nr = inc.length - groups.reduce((a, o) => a + o.n, 0);
  if (nr > 0) groups.push({ g: 'Found another way', k: 'Not recorded', col: 'var(--fill4)', n: nr, tip: 'How it was found is not recorded' });
  /* a way with none in the period is hidden; it comes back when the period has some (Rosie 2026-12-06 rule) */
  for (let i = groups.length - 1; i >= 0; i--) if (!groups[i].n) groups.splice(i, 1);
  const W = w - 28, H = h - 24, labW = 200, rightW = 92, bw = W - labW - rightW - 8;
  const gh = 16, rows2 = groups.length, rh = Math.floor((H - gh * 2 - 4) / Math.max(1, rows2)), mx = Math.max(1, ...groups.map((o) => o.n));
  let y = 0, last = '';
  return (
    <ChartCard width={w} title="4 · How handled? Incidents by how they were found and what the patrol did"
               sub={`${vi(inc.length)} incidents · ${vi(A.length)} raised by an alarm`}>
      {!inc.length ? <div className="empty" style={{ height: H }}>No incidents in the period</div> : (
        <svg width={W} height={H}>
          {groups.map((o) => {
            const head = o.g !== last; last = o.g;
            const gy = y; if (head) y += gh; const y0 = y; y += rh;
            const bh = Math.min(18, rh - 6);
            return (
              <g key={o.k} onClick={pick(x, 'mg-ihow', `ih:${o.k}`, `Incidents · ${o.k.toLowerCase()}`, [['How handled', o.k]])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'mg-ihow', `ih:${o.k}`) ? 0.35 : 1 }}>
                {head && <text x={0} y={gy + 12} fontSize={10.5} fontWeight={700} style={{ fill: 'var(--ink3)', textTransform: 'uppercase', letterSpacing: '.04em' }}>{o.g === 'Found by an alarm' ? `Found by an alarm · ${vi(A.length)}` : `Found another way · ${vi(inc.length - A.length)}`}</text>}
                <title>{`${o.k}: ${vi(o.n)} of ${vi(inc.length)} incidents · ${o.tip}${x ? ' · click to filter' : ''}`}</title>
                <rect x={0} y={y0} width={W} height={rh - 1} style={{ fill: 'transparent' }} />
                <text x={10} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{o.k}</text>
                <rect x={labW} y={y0 + (rh - bh) / 2} width={Math.max(o.n ? 2 : 0, (o.n / mx) * bw)} height={bh} rx={3} style={{ fill: o.col }} />
                <text x={W} y={y0 + rh / 2 + 4} fontSize={12} textAnchor="end" style={{ fill: 'var(--ink3)' }}>
                  <tspan fontWeight={700} style={{ fill: 'var(--ink)' }}>{vi(o.n)}</tspan>{` (${pct(ratio(o.n, inc.length), 0)})`}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </ChartCard>
  );
}

export function ManagementPage({ rows, L, x, grain, onGrain, from, range }: P & {
  grain: _Grain; onGrain: (g: _Grain) => void; from: string; range: [number, number];
}) {
  const [showA, setShowA] = useState(true), [showD, setShowD] = useState(true);
  const [view, setView] = useState<'time' | 'hour'>('time');
  const received = sum(rows, 'Alarm Record'), handled = sum(rows, 'SRO Alarm'), disp = sum(rows, 'Alarm Dispatch');
  const provRows = (x ? x.rowsFor('mg-prov') : rows).filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const provDisp = provRows.length;
  const byProv = ['Internal', 'Patis', 'Ozy'].map((k) => ({ k, n: provRows.filter((r) => r.d['Provider'] === k).length }));
  const steps = [
    { k: 'Total alarms received in the period', n: received, extra: '', tip: `${vi(received)} alarm events in the selected period` },
    { k: 'Handled by SROs', n: handled, extra: ` (${pct(ratio(handled, received))} of received)`,
      tip: `${vi(handled)} alarms handled by SROs · ${vi(received - handled)} closed under the protocol (single alarm, restored within 10 seconds)` },
    { k: 'Patrol dispatched', n: disp, extra: ` (${pct(ratio(disp, handled))} of handled)`,
      tip: `${vi(disp)} of the ${vi(handled)} alarms handled by SROs needed a patrol` },
  ];
  const wA = Math.round((2 * (L.innerW - 48)) / 5 + 12), w23 = Math.round(((L.innerW - 14) * 2) / 3 * (2 / 3)), wB = w23, wS = L.innerW - 14 - wB;
  const fw = wA - 28, barW = fw - 190;

  /* volume: alarms received and/or patrol dispatches, over time (complete periods) or by hour of day */
  const trendRows = x ? x.rowsFor('mg-trend') : rows;
  const { periods, partialOnly, edgeDays, axis } = periodAxis(trendRows, grain, from, range, wB - 28);
  const keyOf = (r: Row) => (grain === 'month' ? r.date.slice(0, 7) : grain === 'week' ? String(_weekKey(r.t, from)) : String(r.t));
  const per = new Map<string, { a: number; d: number }>();
  for (const r of trendRows) { const k = keyOf(r); const o = per.get(k) ?? { a: 0, d: 0 }; o.a += r.m['Alarm Record'] ?? 0; o.d += r.m['Alarm Dispatch'] ?? 0; per.set(k, o); }
  const A_COL = 'var(--series-1)', D_COL = '#E8590C';
  const series = [
    ...(showA ? [{ name: 'Alarms received', color: A_COL, area: !showD, values: periods.map((p) => per.get(String(p.k))?.a ?? 0) }] : []),
    ...(showD ? [{ name: 'Patrol dispatches', color: D_COL, area: !showA, values: periods.map((p) => per.get(String(p.k))?.d ?? 0) }] : []),
  ];
  const hours = Array.from({ length: 24 }, (_, h) => {
    const rs = trendRows.filter((r) => (r.m['Hour'] ?? -1) === h);
    return { h, a: sum(rs, 'Alarm Record'), d: sum(rs, 'Alarm Dispatch') };
  });
  const hk = showA ? 'a' : 'd';
  const hSorted = [...hours].sort((p, q) => q[hk] - p[hk]);
  const hLab = (h: number) => (h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`);
  const volTitle = view === 'hour'
    ? (received ? `1 · When? Alarms and patrols by hour · busiest ${hLab(hSorted[0].h)}` : '1 · When? Alarms and patrols by hour of day')
    : showA && showD ? '1 · When? Alarms and patrols' : showA ? '1 · When? Alarms received over time' : '1 · When? Patrols sent over time';
  const toggle = (which: 'a' | 'd') => {
    if (which === 'a') { if (showA && !showD) return; setShowA(!showA); } else { if (showD && !showA) return; setShowD(!showD); }
  };
  const HW = wB - 28, HH = L.p2b.h - 7, hTop = 8, hBot = 18;
  const hRaw = Math.max(1, ...hours.map((o) => Math.max(showA ? o.a : 0, showD ? o.d : 0)));
  const hStep = [50, 100, 200, 500, 1000].find((st) => Math.ceil(hRaw / st) <= 6) ?? 1000;
  const hMax = Math.ceil(hRaw / hStep) * hStep;
  const hbw = (HW - 40) / 24;
  const hY = (v: number) => hTop + (HH - hTop - hBot) * (1 - v / hMax);

  /* patrol workload by area: dispatches split by provider, KPI met Internal vs Patis (Ozy in South) */
  const areaRows = (x ? x.rowsFor('mg-area') : rows).filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const AREAS4 = ['North', 'East', 'South', 'West'];
  const PROVS3 = ['Internal', 'Patis', 'Ozy'];
  const ar = AREAS4.map((a) => {
    const rs = areaRows.filter((r) => r.d['Operating Area'] === a);
    return { a, n: rs.length, p: PROVS3.map((k) => { const pr = rs.filter((r) => r.d['Provider'] === k); return { k, n: pr.length, kpi: sla(pr), res: sum(pr, 'KPI Measured') }; }) };
  }).filter((o) => o.n > 0);
  const gaps = ar.map((o) => ({ a: o.a, i: o.p[0], t: o.p[1] })).filter((g) => g.i.res >= 20 && g.t.res >= 20).sort((u, v) => (v.i.kpi - v.t.kpi) - (u.i.kpi - u.t.kpi));
  const g0 = gaps[0];
  const areaTitle = g0 ? `Largest gap in ${g0.a}: Internal ${pct(g0.i.kpi, 0)} vs Patis ${pct(g0.t.kpi, 0)} KPI met` : 'Patrol workload by area';
  const AW = L.c - 40 - 28, AH = L.p3c.h, labA = 58, kpiW = 150, abw = AW - labA - kpiW - 8;
  const amax = Math.max(1, ...ar.map((o) => o.n));
  const arh = Math.min(40, Math.floor((AH - 20) / Math.max(1, ar.length)));

  /* top sites by alarms received */
  const siteRows = x ? x.rowsFor('mg-site') : rows;
  const sg = new Map<string, { loc: string; area: string; a: number; d: number; met: number; mes: number }>();
  for (const r of siteRows) {
    if (!(r.m['Alarm Record'] ?? 0) && !(r.m['Alarm Dispatch'] ?? 0)) continue;
    const k = r.d['LOC #']; const o = sg.get(k) ?? { loc: k, area: r.d['Operating Area'], a: 0, d: 0, met: 0, mes: 0 };
    o.a += r.m['Alarm Record'] ?? 0; o.d += r.m['Alarm Dispatch'] ?? 0; o.met += r.m['KPI Met'] ?? 0; o.mes += r.m['KPI Measured'] ?? 0; sg.set(k, o);
  }
  const allSites = [...sg.values()].filter((o) => o.a > 0);
  const topS = allSites.sort((p, q) => q.a - p.a).slice(0, 8);
  const top10 = allSites.slice(0, 10).reduce((a, o) => a + o.a, 0);
  const SW = w23 - 28, SH = L.p3d.h, labS = 130, rightS = 170, sbw = SW - labS - rightS;
  const smax = Math.max(1, ...topS.map((o) => o.a));
  const srh = Math.min(26, Math.floor((SH - 18) / Math.max(1, topS.length)));

  return (
    <>
      <div id="row2">
        <ChartCard width={wB} title={volTitle}
                   legend={<div className="lgd mgchk" title="Show or hide each line; at least one stays on">
                     <span className="mgchk-l">Show</span>
                     <button className={showA ? 'on' : undefined} onClick={() => toggle('a')} aria-pressed={showA}><span className="box" style={{ borderColor: A_COL, background: showA ? A_COL : 'transparent' }}>{showA ? '✓' : ''}</span>Alarms received</button>
                     <button className={showD ? 'on' : undefined} onClick={() => toggle('d')} aria-pressed={showD}><span className="box" style={{ borderColor: D_COL, background: showD ? D_COL : 'transparent' }}>{showD ? '✓' : ''}</span>Patrol dispatches</button>
                   </div>}
                   right={<div style={{ display: 'flex', gap: 8 }}>
                     <div className="seg sm">
                       <button className={view === 'time' ? 'on' : undefined} onClick={() => setView('time')}>Over time</button>
                       <button className={view === 'hour' ? 'on' : undefined} onClick={() => setView('hour')}>By hour</button>
                     </div>
                     {view === 'time' && <_GrainSeg grain={grain} onGrain={onGrain} />}
                   </div>}>
          <div className="plot">
            {view === 'time'
              ? <_TrendChart w={wB - 28} h={L.p2b.h - 7} labels={axis.labels} fmt={(v) => vi(v)} pos={axis.pos} tickAt={axis.tickAt} series={series} steps={[50, 100, 200, 500, 1000]}
                             onPick={x ? (k) => { const pk = periods[k].k; const lab = axis.labels[k];
                               const cond: [string, string] = grain === 'month' ? ['Month', String(pk)] : grain === 'week' ? ['Week', isoAt(from, _weekStart(pk as number, from))] : ['Date', isoAt(from, pk as number)];
                               x.toggle({ chart: 'mg-trend', id: `${grain}:${pk}`, label: lab, conds: [cond] }); } : undefined} />
              : (
                <svg width={HW} height={HH}>
                  {Array.from({ length: hMax / hStep + 1 }, (_, k) => k * hStep).map((t) => (
                    <g key={t}>
                      <line x1={36} x2={HW} y1={hY(t)} y2={hY(t)} style={{ stroke: 'var(--line)' }} strokeDasharray={t ? '2 3' : undefined} />
                      <text x={30} y={hY(t) + 3.5} fontSize={10} textAnchor="end" style={{ fill: 'var(--ink3)' }}>{vi(t)}</text>
                    </g>
                  ))}
                  {hours.map((o) => {
                    const x0 = 40 + o.h * hbw, both = showA && showD, w1 = both ? hbw * 0.42 : hbw * 0.7;
                    return (
                      <g key={o.h} onClick={pick(x, 'mg-trend', `h:${o.h}`, `${hLab(o.h)}–${hLab((o.h + 1) % 24)}`, [['Hour', String(o.h)]])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'mg-trend', `h:${o.h}`) ? 0.35 : 1 }}>
                        <title>{`${hLab(o.h)}–${hLab((o.h + 1) % 24)}: ${showA ? `${vi(o.a)} alarms` : ''}${both ? ' · ' : ''}${showD ? `${vi(o.d)} dispatches` : ''} · click to filter`}</title>
                        <rect x={x0} y={hTop} width={hbw} height={HH - hTop - hBot} style={{ fill: 'transparent' }} />
                        {showA && <rect x={x0 + (both ? hbw * 0.06 : hbw * 0.15)} y={hY(o.a)} width={w1} height={Math.max(0, hY(0) - hY(o.a))} rx={2} style={{ fill: A_COL }} />}
                        {showD && <rect x={x0 + (both ? hbw * 0.52 : hbw * 0.15)} y={hY(o.d)} width={w1} height={Math.max(0, hY(0) - hY(o.d))} rx={2} style={{ fill: D_COL }} />}
                        {o.h % 3 === 0 && <text x={x0 + hbw / 2} y={HH - 4} fontSize={10} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{hLab(o.h)}</text>}
                      </g>
                    );
                  })}
                </svg>
              )}
          </div>
        </ChartCard>

        {/* KPI by site target moved out: it is in the Executive response deep dive (Rosie 2026-12-07) */}
        <CauseDispatch rows={x ? x.rowsFor('mg-dcause') : rows} w={wS} h={L.p3d.h} x={x} />
      </div>
      <div id="row3">
        {/* SRC process (Rosie 2026-12-07): alarms arrive → SRO decides → patrol sent → incident; the area chart is kept in code, not shown */}
        <DispatchSites rows={x ? x.rowsFor('mg-dsite') : rows} w={wB} h={L.p3c.h} x={x} />
        {/* top incident sites moved out: they are in the Executive safety deep dive (Rosie 2026-12-07) */}
        {/* chart 4 replaced: incidents by how handled → patrol time per dispatch (Rosie 2026-12-07) */}
        <PatrolTime rows={x ? x.rowsFor('mg-ptime') : rows} w={wS} h={L.p3d.h} x={x} />
      </div>
    </>
  );
}


/* ── Management · connected flow cards (Rosie 2026-11-27) ─────────────────────
   Alarms received → handled by SROs → closed remotely by the SRO, or patrol dispatched → internal / external.
   The protocol closures are left out of the drawing (in the tooltip). KPI met and median response time sit apart.
   No sparklines. Changes use the same rule as every card (pts for rates, no-change band, 20-case minimum). */
export function ManagementFlow({ rows, prev, prevLabel, hasPrev, w }: { rows: Row[]; prev: Row[]; prevLabel: string; hasPrev: boolean; w: number }) {
  const period = prevLabel.replace(/^Prev\.\s*/, '');
  /* every % on these cards is a whole number (Rosie 2026-11-27); same change rule as the other cards */
  const p0 = (v: number) => pct(v, 0);
  const ch = (v: number, pv: number, rate: boolean, better: 'higher' | 'lower' | 'none', n?: number, pn?: number, short = false): ReactNode => {
    if (!hasPrev || !Number.isFinite(pv) || !pv) return <span className="mgf-d" title="No earlier data to compare">{short ? '–' : 'No earlier data'}</span>;
    if (n !== undefined && pn !== undefined && Math.min(n, pn) < MIN_N) return <span className="mgf-d" title={`Fewer than ${MIN_N} cases in one of the periods`}>{short ? '–' : 'Too few to compare'}</span>;
    const c = changeOf(v, pv, rate);
    const cls = better === 'none' || c.flat ? 'n' : (better === 'higher' ? c.d > 0 : c.d < 0) ? 'u' : 'd';
    const t = c.flat ? 'no change' : `${c.d > 0 ? '▲' : '▼'} ${Math.round(Math.abs(c.d) * 100)}${rate ? ' pts' : '%'}`;
    return <span className="mgf-d" title={`vs ${period}`}><b className={`dtxt ${cls}`}>{t}</b>{short ? '' : ` vs ${period}`}</span>;
  };
  const stats = (rs: Row[]) => {
    const rec = sum(rs, 'Alarm Record'), sro = sum(rs, 'SRO Alarm'), prot = sum(rs, 'Protocol Closure');
    const disp = sum(rs, 'Alarm Dispatch'), flow = rs.filter((r) => (r.m['SRO Alarm'] ?? 0) > 0 && (r.m['Alarm Dispatch'] ?? 0) > 0).length;
    const remote = sro - flow, ext = sum(rs, 'Contractor Alarm'), int = disp - ext;
    const m = rs.filter((r) => (r.m['KPI Measured'] ?? 0) > 0);
    const resp = median(m.map((r) => r.m['Response (min)']).filter((v): v is number => Number.isFinite(v)));
    const ii = rs.filter((r) => isIncident(r));
    return { rec, sro, prot, disp, flow, remote, ext, int, cost: alarmCost(rs), kpi: sla(rs), kn: m.length, resp,
      inc: ii.length, incA: ii.filter((r) => (r.m['Alarm Record'] ?? 0) > 0).length, incSec: ii.filter((r) => incType(r.d['Contributing Cause'] ?? '') === 'Security').length };
  };
  const c = stats(rows), p = stats(prev);
  const kpiW = 360, flowW = w - kpiW - 14;
  /* connectors: soft curves with a dot where they start and a small solid head (y 68 = middle, 32 / 104 = stacked boxes) */
  const Head = ({ y }: { y: number }) => <polygon points={`33,${y - 5} 40,${y} 33,${y + 5}`} />;
  return (
    <div id="mgflow">
      <div className="mgf" style={{ width: flowW }}>
        <div className="mgf-node big" title={`All alarm events received in the period. ${vi(c.prot)} were closed under the protocol (single alarm, restored within 10 seconds) and are not drawn here.`}>
          <div className="mgf-l"><Icon name="bell" className="lu-sm" />Total alarms received</div>
          <div className="mgf-v">{vi(c.rec)}<span>alarms</span></div>
          {ch(c.rec, p.rec, false, 'none')}
        </div>
        <svg className="mgf-ar" width={40} height={136}><circle cx={3} cy={68} r={2.6} /><path d="M3,68 H33" /><Head y={68} /></svg>
        <div className="mgf-node big" title={`Alarms left for an SRO decision after the ${vi(c.prot)} protocol closures`}>
          <div className="mgf-l"><Icon name="activity" className="lu-sm" />Alarms handled by SROs</div>
          <div className="mgf-v">{vi(c.sro)}<span>{`alarms (${p0(ratio(c.sro, c.rec))})`}</span></div>
          {ch(c.sro, p.sro, false, 'none')}
        </div>
        <svg className="mgf-ar" width={40} height={136}><circle cx={3} cy={68} r={2.6} /><path d="M3,68 C20,68 18,32 33,32 M3,68 C20,68 18,104 33,104" /><Head y={32} /><Head y={104} /></svg>
        <div className="mgf-col">
          <div className="mgf-node" title={`Closed remotely by the SRO: ${vi(c.remote)} alarms handled by SROs that did not get a patrol`}>
            <div className="mgf-lr"><div className="mgf-l">Closed remotely</div>{ch(c.remote, p.remote, false, 'none', undefined, undefined, true)}</div>
            <div className="mgf-row"><b>{vi(c.remote)}</b><span>{`(${p0(ratio(c.remote, c.sro))} of handled)`}</span></div>
          </div>
          <div className="mgf-node hi" title={`Alarms handled by SROs that needed a patrol: ${vi(c.disp)}`}>
            <div className="mgf-lr"><div className="mgf-l"><Icon name="target" className="lu-sm" />Dispatched</div>{ch(c.disp, p.disp, false, 'none', undefined, undefined, true)}</div>
            <div className="mgf-row"><b>{vi(c.disp)}</b><span>{`(${p0(ratio(c.disp, c.sro))} of handled)`}</span></div>
          </div>
        </div>
        <svg className="mgf-ar" width={40} height={136}><circle cx={3} cy={104} r={2.6} /><path d="M3,104 C20,104 18,32 33,32 M3,104 H33" /><Head y={32} /><Head y={104} /></svg>
        <div className="mgf-col sub">
          <div className="mgf-node" title={`Internal cars (SR1, SR2): ${vi(c.int)} alarm dispatches`}>
            <div className="mgf-l">Internal</div>
            <div className="mgf-row"><b>{p0(ratio(c.int, c.disp))}</b><span>of dispatched</span></div>
          </div>
          <div className="mgf-node" title={`Patis and Ozy: ${vi(c.ext)} alarm dispatches, ${fmt('money', c.cost)} invoiced (ex GST)`}>
            <div className="mgf-lr"><div className="mgf-l"><Icon name="users" className="lu-sm" />External</div>{ch(ratio(c.ext, c.disp), ratio(p.ext, p.disp), true, 'lower', c.disp, p.disp, true)}</div>
            <div className="mgf-row"><b>{p0(ratio(c.ext, c.disp))}</b><span>{`· ${fmt('money', c.cost)}`}</span></div>
          </div>
        </div>
      </div>
      {/* last step of the SRC process (Rosie 2026-12-07): incidents, with the approved Executive names; KPI met and median
          response moved out, they are outcomes and sit on the Executive overview */}
      <div className="card mgf-kpi" style={{ width: kpiW }} title="Incidents: a security event (trespass, vandalism, suspicious activity, theft) or a site left unsecured (door, gate or vehicle left open). Alarm detection rate: share of incidents first raised by an alarm.">
        <div className="mgf-k">
          <div className="mgf-l"><Icon name="triangle-alert" className="lu-sm" />Incidents</div>
          <div className="mgf-v sm">{vi(c.inc)}</div>
          <div className="mgf-t">{`${vi(c.incSec)} security · ${vi(c.inc - c.incSec)} unsecured`}</div>
          {ch(c.inc, p.inc, false, 'lower', undefined, undefined, true)}
        </div>
        <div className="mgf-k">
          <div className="mgf-l"><Icon name="bell" className="lu-sm" />Alarm detection rate</div>
          <div className="mgf-v sm">{c.inc ? p0(ratio(c.incA, c.inc)) : '–'}</div>
          <div className="mgf-t">{`${vi(c.incA)} of ${vi(c.inc)} raised by an alarm`}</div>
          {ch(ratio(c.incA, c.inc), ratio(p.incA, p.inc), true, 'higher', c.inc, p.inc, true)}
        </div>
      </div>
    </div>
  );
}

/* ── Page · Where alarms fall and who covers them ───────────────────────── */
export function CoverPage({ rows, L }: P) {
  const disp = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const provs = ['Internal', 'Patis', 'Ozy'];
  const byHour = Array.from({ length: 24 }, (_, h) => {
    const rs = disp.filter((r) => (r.m['Hour'] ?? -1) === h);
    return { h, total: rs.length, by: Object.fromEntries(provs.map((p) => [p, rs.filter((r) => r.d['Provider'] === p).length])) as Record<string, number> };
  });
  /* rostered internal cars per hour, averaged over the days in the period */
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const cars = Array(24).fill(0);
  const dayCount = Math.max(1, dates.length);
  for (const iso of dates) {
    const di = (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7;
    for (let h = 0; h < 24; h++) cars[h] += (1 + (sr2On(di, h) ? 1 : 0)) / dayCount;
  }
  const W = L.innerW - 28, H = L.p2b.h, pl = 40, pr = 40, bw = (W - pl - pr) / 24, base = H - 22;
  const maxN = Math.max(1, ...byHour.map((x) => x.total));
  const step = (() => { const rough = maxN / 4, p10 = Math.pow(10, Math.floor(Math.log10(rough || 1))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p10 >= rough) return m * p10; return 10 * p10; })();
  const top = Math.ceil((maxN * 1.05) / step) * step;
  const yN = (v: number) => base - (v / top) * (base - 10);
  const yC = (c: number) => base - (c / 2) * (base - 10); // right axis: 0–2 cars
  /* time bands */
  const bands: [string, number[]][] = [['00:00–03:59', [0, 1, 2, 3]], ['04:00–05:59', [4, 5]], ['06:00–11:59', [6, 7, 8, 9, 10, 11]],
    ['12:00–15:59', [12, 13, 14, 15]], ['16:00–17:59', [16, 17]], ['18:00–23:59', [18, 19, 20, 21, 22, 23]]];
  const partTotal = disp.filter((r) => r.d['Provider'] === 'Patis').length;
  const bandRows = bands.map(([k, hs]) => {
    const rs = disp.filter((r) => hs.includes(r.m['Hour'] ?? -1));
    const p = rs.filter((r) => r.d['Provider'] === 'Patis');
    const avgCars = hs.reduce((a, h) => a + cars[h], 0) / hs.length;
    return [k, vi(rs.length), `${vi(avgCars, 1)}`, vi(p.length), pct(ratio(p.length, rs.length), 0), fmt('money', sum(p, 'Invoice Amount (ex GST)')), pct(ratio(p.length, partTotal), 0)];
  });
  /* weekly roster grid with Patis jobs per cell */
  const DAYS7 = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const pGrid = DAYS7.map((d) => Array.from({ length: 24 }, (_, h) => disp.filter((r) => r.d['Weekday'] === d && (r.m['Hour'] ?? -1) === h && r.d['Provider'] === 'Patis').length));
  const GW = L.d - 28, cw = (GW - 34) / 24, chh = 26;
  return (
    <>
      <div id="row2">
        <ChartCard width={L.innerW} title="Where alarms fall during the day, and who attends them"
                   sub="Bars = alarms that needed a patrol, by hour of call and provider · dashed line = internal cars on the roster (right axis, average over the period)">
          <div style={{ display: 'flex', gap: 14, fontSize: 12, color: 'var(--ink2)', margin: '-4px 0 4px' }}>
            {provs.map((p) => <span key={p}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: PROV_COLOR[p], marginRight: 5 }} />{p}</span>)}
            <span><i style={{ display: 'inline-block', width: 16, borderTop: '2px dashed var(--ink)', marginRight: 5, verticalAlign: 'middle' }} />Internal cars on roster</span>
          </div>
          <svg width={W} height={H - 20}>
            {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => (
              <g key={v}><line x1={pl} x2={W - pr} y1={yN(v) - 20} y2={yN(v) - 20} style={{ stroke: 'var(--line2)' }} />
                <text x={pl - 6} y={yN(v) - 16} fontSize={10.5} textAnchor="end" style={{ fill: 'var(--ink3)' }}>{vi(v)}</text></g>
            ))}
            {[1, 2].map((c) => <text key={c} x={W - pr + 6} y={yC(c) - 16} fontSize={10.5} style={{ fill: 'var(--ink3)' }}>{c} car{c > 1 ? 's' : ''}</text>)}
            {byHour.map((x) => {
              let acc = 0;
              return (
                <g key={x.h}>
                  <title>{`${String(x.h).padStart(2, '0')}:00 · ${x.total} alarms needed a patrol · ${provs.map((p) => `${p} ${x.by[p]}`).join(', ')} · ${vi(cars[x.h], 1)} internal cars on roster`}</title>
                  {provs.map((p) => { const v = x.by[p]; const y0 = yN(acc), y1 = yN(acc + v); acc += v;
                    return <rect key={p} x={pl + x.h * bw + 3} y={y1 - 20} width={bw - 6} height={Math.max(0, y0 - y1)} style={{ fill: PROV_COLOR[p] }} />; })}
                  <text x={pl + x.h * bw + bw / 2} y={H - 24} fontSize={10.5} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{String(x.h).padStart(2, '0')}</text>
                </g>
              );
            })}
            <polyline fill="none" style={{ stroke: 'var(--ink)', strokeWidth: 1.6, strokeDasharray: '5 3' }}
                      points={cars.map((c, h) => `${pl + h * bw + bw / 2},${yC(c) - 20}`).join(' ')} />
          </svg>
        </ChartCard>
      </div>
      <div id="row3">
        <ChartCard width={L.c} title="Alarms and Patis jobs by time of day" sub="High share is expected when only one car is on. Volume shows where the cost is">
          <SimpleTable head={['Hours', 'Alarms needing patrol', 'Internal cars (avg)', 'Patis jobs', 'Patis share', 'Patis cost', 'Share of all Patis jobs']} rows={bandRows} />
        </ChartCard>
        <ChartCard width={L.d} title="Internal roster by day and hour, with Patis jobs" sub="Light = SR1 only · dark = SR1 and SR2 · number = Patis jobs in that hour · lines = 06:00 and 18:00 changeovers">
          <svg width={GW} height={18 + 7 * chh}>
            {Array.from({ length: 24 }, (_, h) => h % 3 === 0 && (
              <text key={h} x={34 + h * cw + cw / 2} y={11} fontSize={10} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{String(h).padStart(2, '0')}</text>
            ))}
            {DAY3.map((d, di) => (
              <g key={d}>
                <text x={0} y={18 + di * chh + chh / 2 + 4} fontSize={11} style={{ fill: 'var(--ink2)' }}>{d}</text>
                {Array.from({ length: 24 }, (_, h) => {
                  const two = sr2On(di, h), n = pGrid[di][h];
                  return (
                    <g key={h}>
                      <title>{`${d} ${String(h).padStart(2, '0')}:00 · ${two ? 'SR1 and SR2' : 'SR1 only'} · ${n} Patis jobs`}</title>
                      <rect x={34 + h * cw + 0.5} y={18 + di * chh + 1} width={cw - 1} height={chh - 2} rx={2}
                            style={{ fill: two ? 'var(--series-1)' : 'color-mix(in srgb, var(--series-1) 18%, var(--card))' }} />
                      {n > 0 && <text x={34 + h * cw + cw / 2} y={18 + di * chh + chh / 2 + 4} fontSize={10} textAnchor="middle" style={{ fill: two ? '#fff' : 'var(--ink)' }}>{n}</text>}
                    </g>
                  );
                })}
              </g>
            ))}
            {[6, 18].map((h) => <line key={h} x1={34 + h * cw} x2={34 + h * cw} y1={14} y2={18 + 7 * chh} style={{ stroke: 'var(--bad)', strokeWidth: 1.5 }} />)}
          </svg>
        </ChartCard>
      </div>
    </>
  );
}

/* ── Page cards (Operations pages) ────────────────────────────────────────── */
import type { CardEnv as _CardEnv, CardSpec as _CardSpec } from '../KpiBand';
const measured = (rs: Row[]) => rs.filter((r) => (r.m['KPI Measured'] ?? 0) > 0);
const overTarget = (rs: Row[]) => measured(rs).filter((r) => !(r.m['KPI Met'] ?? 0))
  .map((r) => (r.m['Response (min)'] ?? NaN) - targetMin(r)).filter(Number.isFinite);
/* rostered internal car-hours over the selected period (all days, not only days with rows): SR1 every hour + SR2 per
   nominal roster. If an hour is picked with click-to-filter, only that hour of each day counts. */
const rosterHours = (_rs: Row[], env: _CardEnv) => {
  if (env.b < env.a) return NaN;
  const base = Date.parse(env.from + 'T00:00:00Z');
  let h = 0;
  for (let t = env.a; t <= env.b; t++) {
    const di = (new Date(base + t * 864e5).getUTCDay() + 6) % 7;
    for (let k = 0; k < 24; k++) if (env.hour === undefined || env.hour === k) h += 1 + (sr2On(di, k) ? 1 : 0);
  }
  return h;
};
const internalJobs = (rs: Row[]) => rs.filter((r) => (r.m['Patrol Job'] ?? 0) > 0 && r.d['Provider'] === 'Internal');

export const PAGE_CARDS: Partial<Record<string, _CardSpec[]>> = {
  home: [
    { key: 'recv', label: 'Total alarms received', icon: 'bell', kind: 'int', additive: true, unit: 'alarms',
      value: (rs) => sum(rs, 'Alarm Record'), tip: 'All alarm events received in the period' },
    { key: 'sro', label: 'Alarms handled by SROs', icon: 'activity', kind: 'int', additive: true, unit: 'alarms',
      value: (rs) => sum(rs, 'SRO Alarm'), tip: 'Alarms received minus those closed under the protocol (single zone, restored within 10 seconds)' },
    { key: 'disp', label: 'Alarms dispatched to a patrol', icon: 'target', kind: 'int', additive: true, unit: 'alarms',
      value: (rs) => sum(rs, 'Alarm Dispatch'),
      aside: (rs) => { const h = sum(rs, 'SRO Alarm'); return h ? `(${pct(sum(rs, 'Alarm Dispatch') / h)})` : ''; },
      tip: 'Alarms that needed a patrol (internal car or contractor). The % is the share of alarms handled by SROs that needed a patrol' },
    { key: 'con', label: 'Attended by external patrols', icon: 'users', kind: 'pct', better: 'lower',
      value: (rs) => share(rs), extra: (rs) => `${vi(sum(rs, 'Contractor Alarm'))} alarms · ${fmt('money', alarmCost(rs))} (ex GST)`,
      tip: 'Share of dispatched alarms attended by an external patrol (Patis or Ozy), with their number and invoice cost (alarm dispatches only)' },
    { key: 'sla', label: 'KPI met', icon: 'gauge', kind: 'pct', better: 'higher', value: (rs) => sla(rs),
      tip: "Alarm dispatches on site within the site's response target (response = on site − dispatch + 5 min)" },
  ],
  /* Management (Rosie 2026-11-27): the Overview cards, KPI met with the 80% target */
  management: [
    { key: 'recv', label: 'Total alarms received', icon: 'bell', kind: 'int', additive: true, unit: 'alarms',
      value: (rs) => sum(rs, 'Alarm Record'), tip: 'All alarm events received in the period' },
    { key: 'sro', label: 'Alarms handled by SROs', icon: 'activity', kind: 'int', additive: true, unit: 'alarms',
      value: (rs) => sum(rs, 'SRO Alarm'), tip: 'Alarms received minus those closed under the protocol (single zone, restored within 10 seconds)' },
    { key: 'disp', label: 'Alarms dispatched to a patrol', icon: 'target', kind: 'int', additive: true, unit: 'alarms',
      value: (rs) => sum(rs, 'Alarm Dispatch'),
      aside: (rs) => { const h = sum(rs, 'SRO Alarm'); return h ? `(${pct(sum(rs, 'Alarm Dispatch') / h)})` : ''; },
      tip: 'Alarms that needed a patrol (internal car or contractor). The % is the share of alarms handled by SROs that needed a patrol' },
    { key: 'con', label: 'Attended by external patrols', icon: 'users', kind: 'pct', better: 'lower',
      value: (rs) => share(rs), extra: (rs) => `${vi(sum(rs, 'Contractor Alarm'))} alarms · ${fmt('money', alarmCost(rs))} (ex GST)`,
      tip: 'Share of dispatched alarms attended by an external patrol (Patis or Ozy), with their number and invoice cost (alarm dispatches only)' },
    { key: 'sla', label: 'KPI met', icon: 'gauge', kind: 'pct', better: 'higher', value: (rs) => sla(rs), target: { value: 0.8, label: 'Target' },
      tip: "Alarm dispatches on site within the site's response target (response = on site − dispatch + 5 min)" },
  ],
  /* Leadership view (Rosie 2026-11-24). KPI target 80%; the $ target and spend on late arrivals were dropped 2026-11-27. */
  leadership: [
    { key: 'inc', label: 'Total incidents', icon: 'triangle-alert', kind: 'int', additive: true, better: 'lower', unit: 'incidents', incidentScope: true, spark: 'month',
      value: (rs) => rs.filter(isIncident).length, tip: 'Security incidents recorded in the period, however they were found (alarm, routine patrol or a call)' },
    { key: 'det', label: 'Alarm detection rate', icon: 'bell', kind: 'pct', better: 'higher', incidentScope: true, spark: 'month', base: (rs) => rs.filter(isIncident).length,
      value: (rs) => ratio(rs.filter((r) => isIncident(r) && (r.m['Alarm Record'] ?? 0) > 0).length, rs.filter(isIncident).length),
      aside: (rs) => `${vi(rs.filter((r) => isIncident(r) && (r.m['Alarm Record'] ?? 0) > 0).length)} of ${vi(rs.filter(isIncident).length)}`,
      tip: 'Share of security incidents that were first raised by an alarm. The rest were found on routine patrol or reported by a call' },
    { key: 'sla', label: 'KPI met · on site within target', icon: 'gauge', kind: 'pct', better: 'higher', spark: 'month', base: (rs) => measured(rs).length, value: (rs) => sla(rs), target: { value: 0.8, label: 'Target' },
      aside: (rs) => { const m2 = measured(rs); return `${vi(sum(m2, 'KPI Met'))} of ${vi(m2.length)}`; },
      tip: "Share of patrol dispatches where the patrol was on site within the site's allowed response time (dispatch to on site + 5 min grace, against the site's target)." },
    { key: 'spend', label: 'External patrol spend', icon: 'coins', kind: 'money', additive: true, better: 'lower', spark: 'month',
      value: (rs) => alarmCost(rs),
      tip: 'Invoiced cost of external patrols (Patis and Ozy) for alarm response, ex GST.' },
  ],
  /* Manager draft (Rosie 2026-11-25): the earlier Leadership cards, kept as material for the Manager dashboard */
  mgrdraft: [
    { key: 'inc', label: 'Total incidents', icon: 'triangle-alert', kind: 'int', additive: true, better: 'lower', unit: 'incidents', incidentScope: true, spark: 'month',
      value: (rs) => rs.filter(isIncident).length, tip: 'Security incidents recorded in the period, however they were found (alarm, routine patrol or a call)' },
    { key: 'det', label: 'Alarm detection rate', icon: 'bell', kind: 'pct', better: 'higher', incidentScope: true, spark: 'month', base: (rs) => rs.filter(isIncident).length,
      value: (rs) => ratio(rs.filter((r) => isIncident(r) && (r.m['Alarm Record'] ?? 0) > 0).length, rs.filter(isIncident).length),
      aside: (rs) => `${vi(rs.filter((r) => isIncident(r) && (r.m['Alarm Record'] ?? 0) > 0).length)} of ${vi(rs.filter(isIncident).length)}`,
      tip: 'Share of security incidents that were first raised by an alarm. The rest were found on routine patrol or reported by a call' },
    { key: 'sla', label: 'KPI met · on site within target', icon: 'gauge', kind: 'pct', better: 'higher', spark: 'month', base: (rs) => measured(rs).length, value: (rs) => sla(rs),
      aside: (rs) => { const m2 = measured(rs); return `${vi(sum(m2, 'KPI Met'))} of ${vi(m2.length)}`; },
      tip: "Share of patrol dispatches where the patrol was on site within the site's allowed response time (dispatch to on site + 5 min grace, against the site's target)." },
    { key: 'resp', label: 'Median response time', icon: 'clock', kind: 'min', better: 'lower', spark: 'month', base: (rs) => measured(rs).length,
      value: (rs) => median(measured(rs).map((r) => r.m['Response (min)']).filter((v): v is number => Number.isFinite(v))),
      tip: 'Typical time from dispatch to the patrol being on site, plus 5 min grace (median of patrol dispatches with a KPI result)' },
    { key: 'spend', label: 'External patrol spend', icon: 'coins', kind: 'money', additive: true, better: 'lower', spark: 'month',
      value: (rs) => alarmCost(rs),
      tip: 'Invoiced cost of external patrols (Patis and Ozy) for alarm response, ex GST' },
  ],
  response: [
    { key: 'sla', label: 'KPI met', icon: 'gauge', kind: 'pct', better: 'higher', value: (rs) => sla(rs),
      tip: "Alarm dispatches on site within the site's response target (response = on site − dispatch + 5 min)" },
    { key: 'notmet', label: 'KPI not met', unit: 'alarms', aside: (rs) => { const m2 = measured(rs); return m2.length ? `≈ ${pct(ratio(m2.filter((r) => !(r.m['KPI Met'] ?? 0)).length, m2.length))}` : ''; }, icon: 'triangle-alert', kind: 'int', better: 'lower', additive: true,
      value: (rs) => measured(rs).filter((r) => !(r.m['KPI Met'] ?? 0)).length, tip: "Alarms on site later than the site's target (response = on site − dispatch + 5 min)" },
    { key: 'resp', label: 'Median response time', icon: 'clock', kind: 'min', better: 'lower',
      value: (rs) => median(measured(rs).map((r) => r.m['Response (min)']).filter((v): v is number => Number.isFinite(v))),
      tip: 'Response = on site − dispatch + 5 min (KPI rule)' },
    { key: 'over', label: 'Median minutes late (KPI not met)', icon: 'trending-up', kind: 'min', better: 'lower',
      value: (rs) => median(overTarget(rs)), tip: "Alarms with KPI not met: response minus the site's target, median" },
    { key: 'tos', label: 'Median time on site', icon: 'clock', kind: 'min',
      value: (rs) => median(measured(rs).map((r) => r.m['Time on Site (min)']).filter((v): v is number => Number.isFinite(v))),
      tip: 'On site to off site (inspection time), alarm dispatches with times to measure' },
  ],
  capacity: [
    { key: 'jobs', label: 'Internal patrol jobs', icon: 'activity', kind: 'int', additive: true,
      value: (rs) => internalJobs(rs).length, tip: 'Alarm, tasking and call jobs done by internal cars' },
    { key: 'busy', label: 'Total hours spent (internal patrol)', icon: 'clock', kind: 'h', additive: true,
      value: (rs) => sum(rs, 'Internal Busy Hours'), tip: 'Time on recorded jobs (pending time reviews excluded)' },
    { key: 'roster', label: 'Rostered car-hours', icon: 'users', kind: 'h', additive: true,
      value: rosterHours, tip: 'SR1 24/7 plus SR2 on its nominal roster, over the days in the period' },
    { key: 'util', label: 'Recorded share of rostered time', icon: 'chart-pie', kind: 'pct',
      value: (rs, env) => ratio(sum(rs, 'Internal Busy Hours'), rosterHours(rs, env)), tip: 'Total hours spent (internal patrol) ÷ rostered car-hours' },
    { key: 'both', label: 'Contractor jobs, both cars busy', icon: 'gauge', kind: 'pct',
      value: (rs) => { const cj = rs.filter((r) => (r.m['Contractor Job'] ?? 0) > 0); return ratio(cj.filter((r) => (r.m['Internal Busy At Start'] ?? 0) > 0).length, cj.length); },
      tip: 'Share of contractor jobs that started while every rostered internal car was already on a recorded job' },
  ],
  sites: [
    { key: 'sres', label: 'Sites with a KPI result', icon: 'target', kind: 'int',
      value: (rs) => new Set(measured(rs).map((r) => r.d['LOC #'])).size, tip: 'Sites with at least one alarm dispatch with KPI met or KPI not met' },
    { key: 'snm', label: 'Sites with KPI not met', icon: 'triangle-alert', kind: 'int', better: 'lower',
      value: (rs) => new Set(measured(rs).filter((r) => !(r.m['KPI Met'] ?? 0)).map((r) => r.d['LOC #'])).size, tip: 'Sites with at least one alarm with KPI not met' },
    { key: 'top10', label: 'KPI not met at the top 10 sites', icon: 'chart-pie', kind: 'pct',
      value: (rs) => { const a = siteAgg(rs).map((g) => g.notMet).sort((p, q) => q - p); const t = a.reduce((u, v) => u + v, 0); return ratio(a.slice(0, 10).reduce((u, v) => u + v, 0), t); },
      tip: 'Share of all alarms with KPI not met that happened at the 10 sites with the most' },
    { key: 'subnm', label: 'Suburbs with KPI not met', icon: 'activity', kind: 'int', better: 'lower',
      value: (rs) => new Set(measured(rs).filter((r) => !(r.m['KPI Met'] ?? 0)).map((r) => r.d['Suburb'])).size },
    { key: 's60', label: 'Sites with a 60-minute target', icon: 'clock', kind: 'int',
      value: (rs) => new Set(measured(rs).filter((r) => r.d['Site Response Target'] === '60 all day').map((r) => r.d['LOC #'])).size,
      tip: 'Sites with a KPI result whose response target is 60 minutes all day' },
  ],
  faults: [
    { key: 'kfa', label: 'Known false alarms', icon: 'triangle-alert', kind: 'int', better: 'lower', additive: true,
      value: (rs) => sum(rs, 'Known False Alarm'), tip: 'Alarms caused by a known device fault' },
    { key: 'kfashare', label: 'Share of alarms received', icon: 'chart-pie', kind: 'pct', better: 'lower',
      value: (rs) => ratio(sum(rs, 'Known False Alarm'), sum(rs, 'Alarm Record')) },
    { key: 'kfadisp', label: 'Patrols sent to known false alarms', icon: 'activity', kind: 'int', better: 'lower', additive: true,
      value: (rs) => rs.filter((r) => (r.m['Known False Alarm'] ?? 0) > 0 && (r.m['Patrol Job'] ?? 0) > 0).length },
    { key: 'rep', label: 'Repeats within 30 days', icon: 'rotate-ccw', kind: 'int', better: 'lower', additive: true,
      value: (rs) => sum(rs, 'Fault Repeat 30d'), tip: 'Known false alarm at a site that had another one in the previous 30 days' },
    { key: 'sites', label: 'Sites with a known false alarm', icon: 'target', kind: 'int', better: 'lower',
      value: (rs) => new Set(rs.filter((r) => (r.m['Known False Alarm'] ?? 0) > 0).map((r) => r.d['LOC #'])).size },
  ],
};
