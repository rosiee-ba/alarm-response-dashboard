'use client';
/* Leadership page (Rosie 2026-11-25, after the senior DA review): quarters against last year and target, money for the
   period against last year and target, a risk table that opens the Manager draft, incidents by how they were found.
   Manager draft page: the earlier Leadership charts (KPI by provider and shift, spend by month with cost by area,
   area × provider matrix, incident hotspots by LOC), kept as material for the Manager dashboard.
   `rows` = selected period (date + filters + chart clicks). `hist` = same filters over all dates (for rolling
   windows and last year). Every number is counted from the rows. */
import { useState, type ReactNode } from 'react';
import { useKeep } from '@/lib/keep';
import { SparkLine } from '../charts/SparkLine';
import { changeOf, MIN_N } from '../KpiBand';
import { fmt, pct, vi } from '@/lib/format';
import { GAP, type Layout } from '@/lib/tokens';
import { siteName } from '@/lib/sites';
import { SECURITY_CAUSES, UNSECURED_CAUSES } from '@/lib/causes';
import { isIncident } from '@/lib/causes';
import type { Row } from '@/lib/types';
import { xfDim, type XCtx, type XF } from '@/lib/crossfilter';
import { ChartCard } from '../ChartCard';
import { TrendChart } from '../charts/TrendChart';

const sum = (rows: Row[], c: string): number => rows.reduce((a, r) => a + (r.m[c] ?? 0), 0);
const ratio = (n: number, d: number): number => (d ? n / d : NaN);
const measured = (rs: Row[]) => rs.filter((r) => (r.m['KPI Measured'] ?? 0) > 0);
const kpi = (rs: Row[]) => { const m = measured(rs); return { rate: ratio(sum(m, 'KPI Met'), m.length), met: sum(m, 'KPI Met'), n: m.length }; };
const cost = (r: Row) => r.m['Invoice Amount (ex GST)'] ?? 0;
const extAlarm = (rs: Row[]) => rs.filter((r) => (r.m['Contractor Alarm'] ?? 0) > 0);
const PROVS = ['Internal', 'Patis', 'Ozy'] as const;
const AREAS = ['North', 'East', 'South', 'West'] as const;
/* clearly different hues per provider (Rosie 2026-11-25); 'All providers' is a grey dashed line */
const PCOL: Record<string, string> = { Internal: '#2F6FDB', Patis: '#E8590C', Ozy: '#2B9348' };
const ALLC = '#8A94A6';
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monLabel = (ym: string) => `${MON3[+ym.slice(5, 7) - 1]} ${ym.slice(2, 4)}`;
const shiftYm = (ym: string, n: number) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const pick = (x: XCtx | undefined, chart: string, id: string, label: string, conds: XF['conds']) => (x ? () => x.toggle({ chart, id, label, conds }) : undefined);
const faded = (x: XCtx | undefined, chart: string, id: string) => xfDim(x, chart).row(id); // one rule on every page

/* providers ranked by KPI met over the rows (only providers with 20+ KPI results, like the matrix) */
const MINN = 20;
function rankProviders(rows: Row[]) {
  const r = PROVS.map((p) => ({ p, ...kpi(rows.filter((x) => x.d['Provider'] === p)) })).filter((o) => o.n >= MINN);
  return r.sort((a, b) => a.rate - b.rate);
}

type P = { rows: Row[]; hist: Row[]; L: Layout; x?: XCtx; incFor: (chart: string) => Row[] };

export function ManagerDraftPage({ rows, hist, L, x, incFor }: P) {
  /* months of the selected period (a month clicked in the $ chart filters the other charts, not the month list) */
  const usdRows = x ? x.rowsFor('ld-usd') : rows;
  const months = [...new Set(usdRows.map((r) => r.date.slice(0, 7)))].sort();
  const histBy = new Map<string, Row[]>();
  for (const r of hist) { const k = r.date.slice(0, 7); const l = histBy.get(k); if (l) l.push(r); else histBy.set(k, [r]); }
  const inMonths = (ms: string[]) => ms.flatMap((m) => histBy.get(m) ?? []);
  /* year-earlier comparison only makes sense for periods of up to 12 months */
  const lastYear = months.length <= 12 ? inMonths(months.map((m) => shiftYm(m, -12))) : [];
  /* every chart is half the row (Rosie 2026-11-25) */
  const wM = Math.floor((L.innerW - GAP) / 2), wR = L.innerW - GAP - wM;
  return (
    <>
      <div id="row2">
        <KpiTrend months={months} inMonths={inMonths} w={wM} h={L.p2a.h} />
        <DollarValue rows={usdRows} months={months} histBy={histBy} w={wR} h={L.p2b.h} x={x} />
      </div>
      <div id="row3">
        <AreaProvider rows={x ? x.rowsFor('ld-ap') : rows} lastYear={lastYear} longPeriod={months.length > 12} w={wM} h={L.p3c.h} x={x} />
        <Hotspots rows={incFor('ld-hot')} w={wR} h={L.p3d.h} x={x} />
      </div>
    </>
  );
}

/* 1 · KPI met over time by provider: each month = that month and the two before (enough results per provider) */
function KpiTrend({ months, inMonths, w, h }: { months: string[]; inMonths: (ms: string[]) => Row[]; w: number; h: number }) {
  const [hours, setHours] = useState<'all' | 'Day' | 'Night'>('all');
  const keep = (r: Row) => (r.m['Alarm Dispatch'] ?? 0) > 0 && (hours === 'all' || r.d['Shift'] === hours);
  const win = months.map((m) => inMonths([shiftYm(m, -2), shiftYm(m, -1), m]).filter(keep));
  /* continuous lines, every window drawn (Rosie 2026-11-25: broken lines looked incomplete). The tooltip shows the
     results behind each point, so a low point on few results can be explained. */
  const pt = (rs: Row[]) => { const k = kpi(rs); return { v: Number.isFinite(k.rate) ? k.rate : 0, note: k.n ? `${vi(k.met)} of ${vi(k.n)} results` : 'no results in this window' }; };
  const mk = (name: string, color: string, f: (rs: Row[]) => Row[], extra = {}) => {
    const p = win.map((rs) => pt(f(rs)));
    return { name, color, values: p.map((o) => o.v), notes: p.map((o) => o.note), ...extra };
  };
  const series = [
    mk('All providers', ALLC, (rs) => rs, { width: 2.4, dash: '6 4' }),
    ...PROVS.map((p) => mk(p, PCOL[p], (rs) => rs.filter((r) => r.d['Provider'] === p))),
  ];
  /* title and sub use the whole selected period, the same numbers as the cards */
  const whole = inMonths(months).filter(keep);
  const lp = PROVS.map((p) => ({ p, k: kpi(whole.filter((r) => r.d['Provider'] === p)) })).filter((o) => o.k.n > 0);
  const rk = rankProviders(whole);
  const title = rk.length >= 2 ? `KPI met: ${rk[0].p} lowest, ${rk[rk.length - 1].p} highest` : 'KPI met over time, by provider';
  return (
    <ChartCard width={w} title={title}
               sub={`${lp.map((o) => `${o.p} ${pct(o.k.rate, 0)}`).join(' · ')} (whole period)`}
               right={<div className="seg sm">{(['all', 'Day', 'Night'] as const).map((k) => (
                 <button key={k} className={hours === k ? 'on' : undefined} onClick={() => setHours(k)} title={k === 'all' ? 'All hours' : k === 'Day' ? 'Day shift 6am–6pm' : 'Night shift 6pm–6am'}>{k === 'all' ? 'All' : k === 'Day' ? 'Day' : 'Night'}</button>))}</div>}
               legend={<div className="lgd">{[{ n: 'All providers', c: ALLC }, ...PROVS.map((p) => ({ n: p, c: PCOL[p] }))].map((s) => (
                 <span key={s.n} className="li"><i style={{ background: s.c }} />{s.n}</span>))}<span className="li" style={{ color: 'var(--ink3)' }}>lines = rolling 3 months</span></div>}>
      <div className="plot">
        <TrendChart w={w - 28} h={h - 24} labels={months.map(monLabel)} series={series} fmt={(v) => pct(v, 0)} yMax={1} />
      </div>
    </ChartCard>
  );
}

/* 2 · Dollar value: external alarm spend per month split by outcome, last year as a dashed line;
   right panel = spend on late arrivals and cost per on-time arrival (KPI-result dispatches only) */
function DollarValue({ rows, months, histBy, w, h, x }: { rows: Row[]; months: string[]; histBy: Map<string, Row[]>; w: number; h: number; x?: XCtx }) {
  const ext = extAlarm(rows);
  const byM = months.map((m) => {
    const rs = ext.filter((r) => r.date.startsWith(m));
    const ly = extAlarm(histBy.get(shiftYm(m, -12)) ?? []);
    const on = rs.filter((r) => (r.m['KPI Measured'] ?? 0) > 0 && (r.m['KPI Met'] ?? 0) > 0).reduce((a, r) => a + cost(r), 0);
    const late = rs.filter((r) => (r.m['KPI Measured'] ?? 0) > 0 && !(r.m['KPI Met'] ?? 0)).reduce((a, r) => a + cost(r), 0);
    const none = rs.filter((r) => !(r.m['KPI Measured'] ?? 0)).reduce((a, r) => a + cost(r), 0);
    return { m, on, late, none, total: on + late + none, ly: ly.reduce((a, r) => a + cost(r), 0), hasLy: ly.length > 0 };
  });
  const lateAll = byM.reduce((a, b) => a + b.late, 0), total = byM.reduce((a, b) => a + b.total, 0);
  /* cost per on-time arrival by area x provider (Rosie 2026-11-25): every area Patis works in, and Ozy in South, so the
     South row is the like-for-like comparison and the other rows still show Patis. Cells under 20 results are grey. */
  const cpoOf = (rs: Row[]) => { const m = measured(rs); const met = sum(m, 'KPI Met'); return { v: ratio(m.reduce((a, r) => a + cost(r), 0), met), met, n: m.length }; };
  const CP = ['Patis', 'Ozy'] as const;
  const cpoRows = [...AREAS, 'All' as const].map((a) => ({ a, c: CP.map((p) => ({ p, ...cpoOf(ext.filter((r) => r.d['Provider'] === p && (a === 'All' || r.d['Operating Area'] === a))) })) }))
    .filter((r) => r.c.some((c) => c.n > 0));
  const solid = cpoRows.filter((r) => r.a !== 'All').flatMap((r) => r.c.filter((c) => c.n >= MINN).map((c) => c.v));
  const lo = Math.min(...solid), hi = Math.max(...solid);
  const panel = 172, pw = w - 28 - panel - 10, top = 8, bot = 22, svgH = h - 28, ph = svgH - top - bot;
  const max = Math.max(1, ...byM.map((b) => Math.max(b.total, b.ly)));
  const bw = pw / Math.max(1, byM.length), y = (v: number) => top + ph - (v / max) * ph;
  /* month labels: add the year when the period spans years; thin them out so they never touch */
  const multiYear = new Set(byM.map((b) => b.m.slice(0, 4))).size > 1;
  const lw = multiYear ? 48 : 30, lstep = Math.max(1, Math.ceil(byM.length / Math.max(1, Math.floor(pw / lw))));
  const showLab = (i: number) => i % lstep === 0;
  const OUT: { k: 'on' | 'late' | 'none'; c: string; name: string; conds: XF['conds'] }[] = [
    { k: 'on', c: 'var(--series-1)', name: 'on time', conds: [['KPI Measured', '1'], ['KPI Met', '1']] },
    { k: 'late', c: 'var(--bad)', name: 'late', conds: [['KPI Measured', '1'], ['KPI Met', '0']] },
    { k: 'none', c: 'var(--fill4)', name: 'no KPI result', conds: [['KPI Measured', '0']] },
  ];
  return (
    <ChartCard width={w} title="External patrol spend by month"
               sub="Alarm response, ex GST · bars split by KPI result"
               legend={<div className="lgd">
                 <span className="li"><i style={{ background: 'var(--series-1)' }} />On time</span>
                 <span className="li"><i style={{ background: 'var(--bad)' }} />Late (KPI missed)</span>
                 <span className="li"><i style={{ background: 'var(--fill4)' }} />No KPI result</span>
                 <span className="li"><i style={{ background: 'transparent', borderTop: '2px solid var(--ink3)', height: 0 }} />Last year (total)</span></div>}>
      <div style={{ display: 'flex', gap: 10 }}>
        <svg width={pw} height={svgH}>
          {byM.map((b, i) => {
            const x0 = i * bw + bw * 0.16, ww = Math.max(1, bw * 0.68);
            let acc = 0;
            return (
              <g key={b.m}>
                {OUT.map((o) => {
                  const v = b[o.k], y1 = y(acc + v), y0 = y(acc); acc += v;
                  const id = `${b.m}:${o.k}`, mid = `${b.m}`;
                  const dim = faded(x, 'ld-usd', id) && faded(x, 'ld-usd', mid);
                  return (
                    <rect key={o.k} x={x0} y={y1} width={ww} height={Math.max(0, y0 - y1)} style={{ fill: o.c, cursor: x ? 'pointer' : undefined, opacity: dim ? 0.3 : 1 }}
                          onClick={pick(x, 'ld-usd', id, `${monLabel(b.m)} · ${o.name}`, [['Month', b.m], ...o.conds])}>
                      <title>{`${monLabel(b.m)} · ${o.name} ${fmt('money', v)} of ${fmt('money', b.total)}${b.hasLy ? ` · last year ${fmt('money', b.ly)}` : ''} · click to filter`}</title>
                    </rect>
                  );
                })}
                {b.hasLy && <line x1={x0 - 3} x2={x0 + ww + 3} y1={y(b.ly)} y2={y(b.ly)} style={{ stroke: 'var(--ink3)', pointerEvents: 'none' }} strokeWidth={2} />}
                {showLab(i) && <text x={Math.min(pw - 1, Math.max(1, (i + 0.5) * bw))} y={top + ph + 15} fontSize={10.5} textAnchor={(i + 0.5) * bw < lw / 2 ? 'start' : (i + 0.5) * bw > pw - lw / 2 ? 'end' : 'middle'} style={{ fill: 'var(--ink3)', cursor: x ? 'pointer' : undefined }}
                  onClick={pick(x, 'ld-usd', b.m, monLabel(b.m), [['Month', b.m]])}>{multiYear ? monLabel(b.m) : MON3[+b.m.slice(5, 7) - 1]}</text>}
              </g>
            );
          })}
          <line x1={0} x2={pw} y1={top + ph} y2={top + ph} style={{ stroke: 'var(--line)' }} />
        </svg>
        <div style={{ width: panel, display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 2 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink3)', textTransform: 'uppercase', letterSpacing: '.05em' }}>Cost per on-time arrival</div>
          <table className="ldcpt">
            <thead><tr><th />{CP.map((p) => <th key={p}><i style={{ background: PCOL[p] }} />{p}</th>)}</tr></thead>
            <tbody>
              {cpoRows.map((r) => (
                <tr key={r.a} className={r.a === 'All' ? 'tot' : undefined}>
                  <th>{r.a === 'All' ? 'All areas' : r.a}</th>
                  {r.c.map((c) => {
                    const id = `c:${r.a}:${c.p}`;
                    const conds: XF['conds'] = r.a === 'All' ? [['Provider', c.p]] : [['Operating Area', r.a], ['Provider', c.p]];
                    if (!c.n) return <td key={c.p} className="na">–</td>;
                    const few = c.n < MINN, best = !few && r.a !== 'All' && c.v === lo, worst = !few && r.a !== 'All' && c.v === hi && hi !== lo;
                    return (
                      <td key={c.p} className={few ? 'few' : best ? 'best' : worst ? 'worst' : undefined}
                          onClick={pick(x, 'ld-cpo', id, `${r.a === 'All' ? 'All areas' : r.a} · ${c.p}`, conds)}
                          style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'ld-cpo', id) ? 0.35 : 1 }}
                          title={`${c.p} · ${r.a === 'All' ? 'all areas' : r.a}: spend on dispatches with a KPI result ÷ ${vi(c.met)} on-time arrivals (of ${vi(c.n)} results)${few ? ' · under 20 results' : ''}`}>
                        {Number.isFinite(c.v) ? `A$${vi(c.v)}` : '–'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 10.5, color: 'var(--ink3)', lineHeight: 1.3 }}>Ozy works in South only, so compare the South row. Internal cost is not in the data.</div>
        </div>
      </div>
    </ChartCard>
  );
}

/* 3 · Risks and opportunities: KPI met by area × provider; change vs the same months last year.
   Colour: green ≥ 75%, red < 60% (discussion thresholds), cells with under 20 results are greyed */
function AreaProvider({ rows, lastYear, longPeriod, w, h, x }: { rows: Row[]; lastYear: Row[]; longPeriod: boolean; w: number; h: number; x?: XCtx }) {
  const d = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0), ly = lastYear.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const cell = (rs: Row[], a: string, p?: string) => kpi(rs.filter((r) => r.d['Operating Area'] === a && (!p || r.d['Provider'] === p)));
  const cols = [...PROVS, 'All'] as const;
  const rh = Math.floor((h - 24 - 18 - 3 * 5 - 14) / AREAS.length); // legend, header row, cell spacing, margin
  const tone = (rate: number, n: number) => (n < 20 ? 'var(--sub)' : rate >= 0.75 ? 'var(--ok-bg)' : rate < 0.6 ? 'var(--bad-bg)' : 'var(--sub)');
  /* message title: weakest provider cell; sub: biggest fall on the same months last year (cells with 20+ results both years) */
  const cellsAll = AREAS.flatMap((a) => PROVS.map((p) => ({ a, p, c: cell(d, a, p), o: cell(ly, a, p) })));
  const weak = cellsAll.filter((z) => z.c.n >= MINN).sort((u, v) => u.c.rate - v.c.rate)[0];
  const fall = longPeriod ? undefined : cellsAll.filter((z) => z.c.n >= MINN && z.o.n >= MINN && z.o.rate - z.c.rate >= 0.01).sort((u, v) => (v.o.rate - v.c.rate) - (u.o.rate - u.c.rate))[0];
  const title = weak ? `Where KPI is met: ${weak.a} × ${weak.p} weakest at ${pct(weak.c.rate, 0)}` : 'Where KPI is met, by area and provider';
  const sub = longPeriod ? 'By area and provider · no year-earlier comparison for periods over 12 months'
    : fall ? `Biggest fall on the same months last year: ${fall.a} × ${fall.p}, ${pct(fall.o.rate, 0)} → ${pct(fall.c.rate, 0)}`
    : 'By area and provider · ▲▼ vs the same months last year';
  const ink = (rate: number, n: number) => (n < 20 ? 'var(--ink3)' : rate >= 0.75 ? 'var(--ok)' : rate < 0.6 ? 'var(--bad)' : 'var(--ink)');
  return (
    <ChartCard width={w} title={title} sub={sub}
               legend={<div className="lgd"><span className="li"><i style={{ background: 'var(--ok-bg)', border: '1px solid var(--ok)' }} />75% or more</span>
                 <span className="li"><i style={{ background: 'var(--bad-bg)', border: '1px solid var(--bad)' }} />Under 60%</span>
                 <span className="li" style={{ color: 'var(--ink3)' }}>Grey: under 20 results</span>
                 {!longPeriod && <span className="li" style={{ color: 'var(--ink3)' }}>▲▼ vs last year</span>}</div>}>
      <table className="ldmx" style={{ width: '100%' }}>
        <thead><tr><th />{cols.map((c) => <th key={c}>{c === 'All' ? 'All providers' : c}</th>)}</tr></thead>
        <tbody>
          {AREAS.map((a) => (
            <tr key={a} style={{ height: rh }}>
              <th>{a}</th>
              {cols.map((p) => {
                const c = cell(d, a, p === 'All' ? undefined : p), o = cell(ly, a, p === 'All' ? undefined : p);
                if (!c.n) return <td key={p} className="na">–</td>;
                const ch = Number.isFinite(o.rate) && o.n ? c.rate - o.rate : NaN;
                const id = `c:${a}:${p}`;
                const conds: XF['conds'] = p === 'All' ? [['Operating Area', a]] : [['Operating Area', a], ['Provider', p]];
                return (
                  <td key={p} onClick={pick(x, 'ld-ap', id, `${a} · ${p}`, conds)}
                      style={{ background: tone(c.rate, c.n), cursor: x ? 'pointer' : undefined, opacity: faded(x, 'ld-ap', id) ? 0.35 : 1 }}
                      title={`${a} · ${p}: ${vi(c.met)} of ${vi(c.n)} results on site within target (${pct(c.rate)})${Number.isFinite(ch) ? ` · last year ${pct(o.rate)} (${vi(o.met)} of ${vi(o.n)})` : ''}`}>
                    <b style={{ color: ink(c.rate, c.n) }}>{pct(c.rate, 0)}</b>
                    {Number.isFinite(ch) && <span className={Math.abs(ch) < 0.01 ? 'eq' : ch > 0 ? 'up' : 'dn'}>{`${Math.abs(ch) < 0.01 ? '=' : ch > 0 ? '▲' : '▼'} from ${pct(o.rate, 0)}`}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ChartCard>
  );
}

/* 4 · Incident hotspots: top locations by incidents in the period, split by how they were found */
function Hotspots({ rows, w, h, x }: { rows: Row[]; w: number; h: number; x?: XCtx }) {
  const inc = rows.filter((r) => isIncident(r));
  const total = inc.length;
  const g = new Map<string, { loc: string; area: string; byAlarm: number; other: number }>();
  for (const r of inc) {
    const k = r.d['LOC #'];
    const o = g.get(k) ?? { loc: k, area: r.d['Operating Area'], byAlarm: 0, other: 0 };
    if ((r.m['Alarm Record'] ?? 0) > 0) o.byAlarm++; else o.other++;
    g.set(k, o);
  }
  const alarmsAt = new Map<string, number>();
  for (const r of rows) if ((r.m['Alarm Record'] ?? 0) > 0) alarmsAt.set(r.d['LOC #'], (alarmsAt.get(r.d['LOC #']) ?? 0) + 1);
  const top = [...g.values()].sort((a, b) => b.byAlarm + b.other - (a.byAlarm + a.other)).slice(0, 7);
  const top5 = [...g.values()].map((o) => o.byAlarm + o.other).sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0);
  const found = inc.filter((r) => !(r.m['Alarm Record'] ?? 0));
  const byPatrol = found.filter((r) => r.d['Work Type'] === 'Tasking').length;
  const notAlarm = inc.filter((r) => !(r.m['Alarm Record'] ?? 0)).length;
  const hd = 16; // column header row
  const lab = 150, right = 120, bwMax = w - 28 - lab - right, rh = Math.min(26, Math.floor((h - 34 - hd) / Math.max(1, top.length)));
  const mx = Math.max(1, ...top.map((t) => t.byAlarm + t.other));
  return (
    <ChartCard width={w} title={total ? `Incident hotspots: top 5 locations hold ${pct(ratio(top5, total), 0)} of incidents` : 'Incident hotspots'}
               sub={`${vi(notAlarm)} of ${vi(total)} incidents (${pct(ratio(notAlarm, total), 0)}) not raised by an alarm · ${vi(byPatrol)} found on routine patrols`}
               legend={<div className="lgd"><span className="li"><i style={{ background: 'var(--series-1)' }} />Found by alarm</span>
                 <span className="li"><i style={{ background: 'var(--series-2)' }} />Found another way (patrol, call)</span></div>}>
      <svg width={w - 28} height={h - 24}>
        <text x={0} y={11} fontSize={10.5} style={{ fill: 'var(--ink3)' }}>Location</text>
        <text x={lab} y={11} fontSize={10.5} style={{ fill: 'var(--ink3)' }}>Incidents, by how they were found</text>
        <text x={w - 28} y={11} fontSize={10.5} textAnchor="end" style={{ fill: 'var(--ink3)' }}>Alarms received</text>
        {top.map((t, i) => {
          const y0 = hd + i * rh, n = t.byAlarm + t.other, wa = (t.byAlarm / mx) * bwMax, wo = (t.other / mx) * bwMax, id = `l:${t.loc}`;
          return (
            <g key={t.loc} onClick={pick(x, 'ld-hot', id, `${siteName(t.loc)}`, [['LOC #', t.loc]])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'ld-hot', id) ? 0.35 : 1 }}>
              <title>{`${siteName(t.loc)} (${t.area}) · ${vi(n)} incidents: ${vi(t.byAlarm)} found by alarm, ${vi(t.other)} another way · ${vi(alarmsAt.get(t.loc) ?? 0)} alarms in the period`}</title>
              <rect x={0} y={y0} width={w - 28} height={rh - 2} style={{ fill: 'transparent' }} />
              <text x={0} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{`${siteName(t.loc)}`}<tspan fontWeight={400} style={{ fill: 'var(--ink3)' }}>{` · ${t.area}`}</tspan></text>
              <rect x={lab} y={y0 + 4} width={Math.max(0, wa)} height={rh - 10} rx={2} style={{ fill: 'var(--series-1)' }} />
              <rect x={lab + wa} y={y0 + 4} width={Math.max(0, wo)} height={rh - 10} rx={2} style={{ fill: 'var(--series-2)' }} />
              <text x={lab + wa + wo + 6} y={y0 + rh / 2 + 4} fontSize={11.5} fontWeight={600} style={{ fill: 'var(--ink)' }}>{vi(n)}</text>
              <text x={w - 28} y={y0 + rh / 2 + 4} fontSize={11} textAnchor="end" style={{ fill: 'var(--ink3)' }}>{vi(alarmsAt.get(t.loc) ?? 0)}</text>
            </g>
          );
        })}
      </svg>
    </ChartCard>
  );
}

/* At a glance (Rosie 2026-11-25): three lines that state where the period stands, computed from the same rows and
   measures as the cards. rows/prev = selected and comparison period; inc/incPrev = incident scope (no provider filter). */
export function LeadSummary({ rows, prev, inc, incPrev, prevLabel, hasPrev }: { rows: Row[]; prev: Row[]; inc: Row[]; incPrev: Row[]; prevLabel: string; hasPrev: boolean }) {
  const period = prevLabel.replace(/^Prev\.\s*/, '');
  /* same rule as the cards: pts for rates, no-change band, no comparison on fewer than 20 cases */
  const vs = (v: number, pv: number, rate: boolean, n?: number, pn?: number) => {
    if (!hasPrev || !Number.isFinite(pv) || !pv) return '';
    if (n !== undefined && pn !== undefined && Math.min(n, pn) < 20) return 'too few to compare';
    const d = rate ? v - pv : (v - pv) / pv;
    const flat = Math.abs(d) < (rate ? 0.01 : 0.03);
    return flat ? `no change vs ${period}` : `${d > 0 ? '▲' : '▼'} ${vi(Math.abs(d) * 100, 1)}${rate ? ' pts' : '%'} vs ${period}`;
  };
  /* Focus 1 = weakest area x provider (20+ results, alarm dispatches, as in the matrix), with its cost per on-time arrival
     and the provider's share of spend on late arrivals. Focus 2 = largest day-to-night fall for one provider (20+ results
     in each shift). Safety = share of incidents found by an alarm (same number as the Alarm detection rate card). All recomputed for the selected period. */
  const disp = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const ext = extAlarm(rows), total = ext.reduce((a, r) => a + cost(r), 0);
  const lateRows = measured(ext).filter((r) => !(r.m['KPI Met'] ?? 0));
  const late = lateRows.reduce((a, r) => a + cost(r), 0);
  const cpoOf = (rs: Row[]) => { const m = measured(rs); return ratio(m.reduce((a, r) => a + cost(r), 0), sum(m, 'KPI Met')); };
  const cells = AREAS.flatMap((a) => PROVS.map((p) => ({ a, p, k: kpi(disp.filter((r) => r.d['Operating Area'] === a && r.d['Provider'] === p)) })))
    .filter((c) => c.k.n >= MINN).sort((u, v) => u.k.rate - v.k.rate);
  const weak = cells[0];
  const isExt = !!weak && weak.p !== 'Internal';
  const weakCpo = isExt ? cpoOf(ext.filter((r) => r.d['Operating Area'] === weak.a && r.d['Provider'] === weak.p)) : NaN;
  const provLate = isExt ? lateRows.filter((r) => r.d['Provider'] === weak.p).reduce((a, r) => a + cost(r), 0) : 0;
  const bestSame = weak ? cells.filter((c) => c.p === weak.p).slice(-1)[0] : undefined;
  const bestCpo = bestSame && isExt ? cpoOf(ext.filter((r) => r.d['Operating Area'] === bestSame.a && r.d['Provider'] === weak.p)) : NaN;
  /* headline = the weak cell against the same provider's best area (both sides); sub = cost per on-time arrival of the two
     cells and the provider's share of spend on late arrivals */
  const other = bestSame && bestSame.a !== weak?.a ? bestSame : undefined;
  const f1 = weak
    ? { h: `${weak.a} × ${weak.p}: KPI met ${pct(weak.k.rate, 0)}${other ? `, ${other.a} ${pct(other.k.rate, 0)}` : ''}`,
        s: [Number.isFinite(weakCpo) ? `A$${vi(weakCpo)}${other && Number.isFinite(bestCpo) ? ` vs A$${vi(bestCpo)}` : ''} per on-time` : `${vi(weak.k.n)} results`,
            isExt && late > 0 ? `${weak.p} ${pct(ratio(provLate, late), 0)} of late spend` : ''].filter(Boolean).join(' · ') }
    : { h: 'Too few results to rank areas and providers', s: `Each needs ${MINN}+ KPI results` };
  const shifts = PROVS.map((p) => {
    const rs = disp.filter((r) => r.d['Provider'] === p);
    return { p, day: kpi(rs.filter((r) => r.d['Shift'] === 'Day')), night: kpi(rs.filter((r) => r.d['Shift'] === 'Night')) };
  }).filter((o) => o.day.n >= MINN && o.night.n >= MINN);
  const drop = [...shifts].sort((u, v) => (v.day.rate - v.night.rate) - (u.day.rate - u.night.rate))[0];
  const lowestNight = drop && shifts.every((o) => o.night.rate >= drop.night.rate);
  const f2 = drop && drop.day.rate - drop.night.rate >= 0.01
    ? { h: `${drop.p} at night: KPI met ${pct(drop.night.rate, 0)} vs ${pct(drop.day.rate, 0)} by day`,
        s: `${vi(drop.night.n)} night results${lowestNight ? ' · lowest of any provider at night' : ''}` }
    : { h: shifts.length ? 'No provider falls at night' : 'Too few results to compare day and night', s: `Each shift needs ${MINN}+ KPI results` };
  const incs = inc.filter((r) => isIncident(r)), nInc = incs.length;
  const notAlarm = incs.filter((r) => !(r.m['Alarm Record'] ?? 0)).length;
  const byPatrol = incs.filter((r) => !(r.m['Alarm Record'] ?? 0) && r.d['Work Type'] === 'Tasking').length;
  const areaDet = AREAS.map((a) => { const rs = incs.filter((r) => r.d['Operating Area'] === a); return { a, n: rs.length, v: ratio(rs.filter((r) => (r.m['Alarm Record'] ?? 0) > 0).length, rs.length) }; })
    .filter((o) => o.n >= MINN).sort((u, v) => u.v - v.v);
  const lowArea = areaDet.length >= 2 ? areaDet[0] : undefined;
  const f3 = nInc
    ? { h: `Alarms found ${pct(ratio(nInc - notAlarm, nInc))} of incidents`,
        s: lowArea ? `${lowArea.a} lowest at ${pct(lowArea.v)} · ${vi(byPatrol)} found on routine patrols` : nInc < MINN ? `${vi(nInc - notAlarm)} of ${vi(nInc)} incident${nInc === 1 ? '' : 's'} · too few to judge` : `${vi(nInc - notAlarm)} of ${vi(nInc)} incidents · ${vi(byPatrol)} found on routine patrols` }
    : { h: 'No incidents in the period', s: '' };
  const items = [{ tag: 'Focus 1', ...f1 }, { tag: 'Focus 2', ...f2 }, { tag: 'Safety', ...f3 }];
  return (
    <div className="glance">
      {items.map((o, i) => (
        <div key={i} className="gl" title={`${o.tag}: ${o.h}${o.s ? `. ${o.s}` : ''}`}>
          <b><em>{o.tag}</em>{o.h}</b>{o.s && <span>{o.s}</span>}
        </div>
      ))}
    </div>
  );
}

/* ═════════════════════════════ Leadership (2026-11-25 v3) ═════════════════════════════ */
/* Planning inputs set by Rosie for next year: KPI met 80%; external patrol spend (alarm response) 30% below the year before */
const KPI_TARGET = 0.8, SPEND_CUT = 0.3;
const TGT = '#D97706'; // target lines: amber, apart from the blue and grey of this year and last year
const byMonth = (rows: Row[]) => { const g = new Map<string, Row[]>(); for (const r of rows) { const k = r.date.slice(0, 7); const l = g.get(k); if (l) l.push(r); else g.set(k, [r]); } return g; };
const OUTC: { k: 'on' | 'late' | 'none'; name: string; col: string; test: (r: Row) => boolean; conds: XF['conds'] }[] = [
  { k: 'on', name: 'On time', col: 'var(--series-1)', test: (r) => (r.m['KPI Measured'] ?? 0) > 0 && (r.m['KPI Met'] ?? 0) > 0, conds: [['KPI Measured', '1'], ['KPI Met', '1']] },
  { k: 'late', name: 'Late (KPI missed)', col: 'var(--bad)', test: (r) => (r.m['KPI Measured'] ?? 0) > 0 && !(r.m['KPI Met'] ?? 0), conds: [['KPI Measured', '1'], ['KPI Met', '0']] },
  { k: 'none', name: 'No KPI result', col: 'var(--fill4)', test: (r) => !(r.m['KPI Measured'] ?? 0), conds: [['KPI Measured', '0']] },
];

type LP = { rows: Row[]; hist: Row[]; incHist: Row[]; L: Layout; x?: XCtx; incFor: (chart: string) => Row[]; onOpen?: (label: string, conds: XF['conds']) => void };

export function LeadershipPage({ rows, hist, incHist, L, x, incFor, onOpen }: LP) {
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();
  const g = byMonth(hist), gi = byMonth(incHist);
  const inM = (m: Map<string, Row[]>, ms: string[]) => ms.flatMap((k) => m.get(k) ?? []);
  const long = months.length > 12; // no year-earlier comparison for periods over 12 months
  const lyMonths = months.map((m) => shiftYm(m, -12));
  const ly = long ? [] : inM(g, lyMonths), incLy = long ? [] : inM(gi, lyMonths);
  const wM = Math.floor((L.innerW - GAP) / 2), wR = L.innerW - GAP - wM;
  return (
    <>
      <div id="row2">
        <QuarterTrend months={months} at={(ms) => inM(g, ms)} period={rows} w={wM} h={L.p2a.h} />
        <ProviderValue rows={x ? x.rowsFor('ld-prov') : rows} ly={ly} long={long} w={wR} h={L.p2b.h} x={x} />
      </div>
      <div id="row3">
        <AreaKpi rows={x ? x.rowsFor('ld-akpi') : rows} ly={ly} long={long} w={wM} h={L.p3c.h} x={x} />
        <HowFound inc={incFor('ld-how')} incLy={incLy} long={long} w={wR} h={L.p3d.h} x={x} />
      </div>
    </>
  );
}

/* L1 · KPI met and external spend stacked, sharing one time axis (3-month blocks ending at the period end; months
   when the period is under 6 months); this period, the same months last year and the target */
function QuarterTrend({ months, at: atAll, period, w, h }: { months: string[]; at: (ms: string[]) => Row[]; period: Row[]; w: number; h: number }) {
  /* All / Day / Night (Rosie 2026-11-25): KPI met for the chosen shift; day 6am–6pm, night 6pm–6am */
  const [hours, setHours] = useState<'all' | 'Day' | 'Night'>('all');
  const at = (ms: string[]) => (hours === 'all' ? atAll(ms) : atAll(ms).filter((r) => r.d['Shift'] === hours));
  const size = months.length >= 6 ? 3 : 1;
  const blocks: string[][] = [];
  for (let i = months.length; i - size >= 0; i -= size) blocks.unshift(months.slice(i - size, i));
  const many = blocks.length > 4;
  const lab = (b: string[]) => (b.length === 1 ? monLabel(b[0]) : `${MON3[+b[0].slice(5, 7) - 1]}–${MON3[+b[b.length - 1].slice(5, 7) - 1]}${many ? ` ${b[b.length - 1].slice(2, 4)}` : ''}`);
  const lyB = (b: string[]) => b.map((m) => shiftYm(m, -12));
  const spendOf = (rs: Row[]) => extAlarm(rs).reduce((a, r) => a + cost(r), 0);
  const kLy = blocks.map((b) => kpi(at(lyB(b))));
  const sLy = blocks.map((b) => ({ v: spendOf(at(lyB(b))), n: extAlarm(at(lyB(b))).length }));
  /* spend is tracked as a running total from the first block, against a straight pace to the period target
     (same months last year −30%, spread evenly), so the target line does not copy last year's seasonal shape */
  const run = (vs: number[]) => { let a = 0; return vs.map((v) => (a += v)); };
  const cumCur = run(blocks.map((b) => spendOf(at(b))));
  const hasLySpend = sLy.every((o) => o.n > 0);
  const cumLy = hasLySpend ? run(sLy.map((o) => o.v)) : blocks.map(() => NaN);
  const tgtTotal = hasLySpend ? cumLy[cumLy.length - 1] * (1 - SPEND_CUT) : NaN;
  const pace = blocks.map((_, i) => tgtTotal * ((i + 1) / Math.max(1, blocks.length)));
  const panels = [
    { name: 'KPI met', f: (v: number) => pct(v, 0), cur: blocks.map((b) => kpi(at(b)).rate), ly: kLy.map((k) => (k.n ? k.rate : NaN)), tgt: blocks.map(() => KPI_TARGET), tgtLab: 'target', rate: true },
    /* spend panel removed (Rosie 2026-11-25): this chart shows KPI met only */
  ];
  /* the title uses the exact selected period (same rows as the cards), not the whole months the blocks cover */
  const whole = kpi(hours === 'all' ? period : period.filter((r) => r.d['Shift'] === hours));
  const gap = KPI_TARGET - whole.rate;
  const who = hours === 'all' ? 'KPI met' : `${hours === 'Day' ? 'Day' : 'Night'} KPI met`;
  const title = !Number.isFinite(whole.rate) || whole.n < MINN ? `${who} against last year and the 80% target`
    : gap > 0.005 ? `${who} ${pct(whole.rate)}: ${vi(gap * 100, 1)} pts below the 80% target` : `${who} ${pct(whole.rate)}: at or above the 80% target`;
  const W = w - 28, H = h - 24, axis = 16, gapY = 12, padL = 118, padR = 28;
  const ph = Math.floor((H - axis - gapY * (panels.length - 1)) / panels.length);
  const n = blocks.length, iw = W - padL - padR;
  const X = (i: number) => padL + (n < 2 ? iw / 2 : (i * iw) / (n - 1));
  return (
    <ChartCard width={w} title={title}
               right={<div className="seg sm">{(['all', 'Day', 'Night'] as const).map((k) => (
                 <button key={k} className={hours === k ? 'on' : undefined} onClick={() => setHours(k)} title={k === 'all' ? 'All hours' : k === 'Day' ? 'Day shift 6am–6pm' : 'Night shift 6pm–6am'}>{k === 'all' ? 'All' : k}</button>))}</div>}
               sub={`${size === 3 ? '3-month blocks' : 'By month'} · vs last year and the 80% target`}
               legend={<div className="lgd">
                 <span className="li"><i style={{ background: 'var(--series-1)' }} />This period</span>
                 <span className="li"><i style={{ background: 'transparent', borderTop: '2px dashed var(--ink3)', height: 0 }} />Same months last year</span>
                 <span className="li"><i style={{ background: 'transparent', borderTop: `2px solid ${TGT}`, height: 0 }} />Target</span></div>}>
      {!n ? <div className="empty" style={{ height: H }}>Period too short</div> : (
        <svg width={W} height={H}>
          {panels.map((pn, pi) => {
            const y0 = pi * (ph + gapY);
            const vals = [...pn.cur, ...pn.ly, ...pn.tgt].filter(Number.isFinite);
            /* rates on a fixed 0–100% axis (Rosie 2026-11-25) so switching All / Day / Night shows the real difference */
            const lo = 0;
            const hi = pn.rate ? 1 : Math.max(1, ...vals) * 1.12;
            const Y = (v: number) => y0 + 6 + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (ph - 12);
            const line = (vs: number[]) => vs.map((v, i) => (Number.isFinite(v) ? `${X(i)},${Y(v)}` : null)).filter(Boolean).join(' ');
            const last = pn.cur[n - 1], lastT = pn.tgt[n - 1];
            return (
              <g key={pn.name}>
                <rect x={0} y={y0} width={W} height={ph} rx={6} style={{ fill: 'var(--sub)', opacity: 0.45 }} />
                <text x={10} y={y0 + ph / 2 - 10} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{pn.name}</text>
                {Number.isFinite(last) && <text x={10} y={y0 + ph / 2 + 5} fontSize={11} style={{ fill: 'var(--ink3)' }}>{`latest ${pn.f(last)}`}</text>}
                {pn.rate && [0, 0.25, 0.5, 0.75, 1].map((t) => (
                  <g key={t}>
                    <line x1={padL - 4} x2={W - padR + 10} y1={Y(t)} y2={Y(t)} style={{ stroke: 'var(--line)' }} strokeDasharray={t ? '2 3' : undefined} />
                    <text x={padL - 8} y={Y(t) + 3.5} fontSize={10} textAnchor="end" style={{ fill: 'var(--ink3)' }}>{pct(t, 0)}</text>
                  </g>
                ))}
                <polyline points={line(pn.tgt)} fill="none" style={{ stroke: TGT }} strokeWidth={1.8} />
                {Number.isFinite(lastT) && <text x={10} y={y0 + ph / 2 + 19} fontSize={11} style={{ fill: TGT }}>{`${pn.tgtLab} ${pn.f(lastT)}`}</text>}
                <polyline points={line(pn.ly)} fill="none" style={{ stroke: 'var(--ink3)' }} strokeWidth={1.6} strokeDasharray="5 4" />
                <polyline points={line(pn.cur)} fill="none" style={{ stroke: 'var(--series-1)' }} strokeWidth={2.4} strokeLinejoin="round" />
                {pn.cur.map((v, i) => Number.isFinite(v) && (
                  <circle key={i} cx={X(i)} cy={Y(v)} r={3.4} style={{ fill: 'var(--card)', stroke: 'var(--series-1)' }} strokeWidth={2}>
                    <title>{`${pn.name} · ${lab(blocks[i])}: ${pn.f(v)}${Number.isFinite(pn.ly[i]) ? ` · last year ${pn.f(pn.ly[i])}` : ''}${Number.isFinite(pn.tgt[i]) ? ` · target ${pn.f(pn.tgt[i])}` : ''}`}</title>
                  </circle>
                ))}
              </g>
            );
          })}
          {blocks.map((b, i) => (n <= 6 || i === 0 || i === n - 1) && (
            <text key={i} x={X(i)} y={H - 3} fontSize={10.5} textAnchor={n > 6 && i === 0 ? 'start' : n > 6 && i === n - 1 ? 'end' : 'middle'} style={{ fill: 'var(--ink3)' }}>{lab(b)}</text>
          ))}
        </svg>
      )}
    </ChartCard>
  );
}

/* L2 · On-time arrivals needed for 80% (Rosie 2026-11-25): per provider, ceil(80% × dispatches with a KPI result −
   dispatches with KPI met), 0 when the provider is already at 80%. Shows who holds the gap to the target at the volume
   of the period, with the spend on late arrivals for external providers. A gap, not a forecast. */
function TargetGap({ rows, w, h, x }: { rows: Row[]; w: number; h: number; x?: XCtx }) {
  const all = kpi(rows);
  const needAll = Math.max(0, Math.ceil(KPI_TARGET * all.n - all.met - 1e-9));
  const g = PROVS.map((p) => {
    const rs = rows.filter((r) => r.d['Provider'] === p), k = kpi(rs);
    const lateSpend = measured(extAlarm(rs)).filter((r) => !(r.m['KPI Met'] ?? 0)).reduce((a, r) => a + cost(r), 0);
    return { p, k, need: Math.max(0, Math.ceil(KPI_TARGET * k.n - k.met - 1e-9)), lateSpend, ext: p !== 'Internal' };
  }).filter((o) => o.k.n > 0).sort((u, v) => v.need - u.need);
  const sumNeed = g.reduce((a, o) => a + o.need, 0);
  const top = g[0];
  const title = !all.n ? 'No KPI results in the period'
    : all.n < MINN ? `Gap to the 80% target (only ${vi(all.n)} KPI results, too few to rank)`
    : !needAll ? 'KPI met is at or above the 80% target'
    : top && top.need > 0 ? `${top.p} holds ${pct(ratio(top.need, sumNeed), 0)} of the gap to the 80% target` : 'Gap to the 80% target';
  const W = w - 28, H = h - 24, labW = 150, rightW = 150, bw = W - labW - rightW;
  const rh = Math.min(40, Math.floor((H - 22) / Math.max(1, g.length)));
  const mx = Math.max(1, ...g.map((o) => o.need));
  return (
    <ChartCard width={w} title={title}
               sub={all.n ? `${vi(needAll)} more on-time arrivals needed to reach 80% at this volume (${vi(all.n)} KPI results) · per provider if each reached 80%` : ''}
               legend={<div className="lgd"><span className="li"><i style={{ background: TGT }} />On-time arrivals needed for 80%</span>
                 <span className="li" style={{ color: 'var(--ink3)' }}>Right: spend on late arrivals (external only)</span></div>}>
      <svg width={W} height={H}>
        <text x={0} y={11} fontSize={10.5} style={{ fill: 'var(--ink3)' }}>Provider · KPI met</text>
        <text x={labW} y={11} fontSize={10.5} style={{ fill: 'var(--ink3)' }}>On-time arrivals needed (share of gap)</text>
        <text x={W} y={11} fontSize={10.5} textAnchor="end" style={{ fill: 'var(--ink3)' }}>Spend on late arrivals</text>
        {g.map((o, i) => {
          const y0 = 20 + i * rh, wd = (o.need / mx) * bw, id = `p:${o.p}`;
          return (
            <g key={o.p} onClick={pick(x, 'ld-gap', id, o.p, [['Provider', o.p]])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'ld-gap', id) ? 0.35 : 1 }}>
              <title>{`${o.p}: KPI met ${pct(o.k.rate)} (${vi(o.k.met)} of ${vi(o.k.n)}) · ${vi(o.need)} more on-time arrivals would bring it to 80%${o.ext ? ` · spend on late arrivals ${fmt('money', o.lateSpend)}` : ''} · click to filter`}</title>
              <rect x={0} y={y0} width={W} height={rh - 2} style={{ fill: 'transparent' }} />
              <text x={0} y={y0 + rh / 2 + 4} fontSize={12.5} fontWeight={600} style={{ fill: 'var(--ink)' }}>{o.p}
                <tspan dx={8} fontWeight={700} style={{ fill: o.k.rate >= KPI_TARGET ? 'var(--ok)' : 'var(--bad)' }}>{pct(o.k.rate, 0)}</tspan></text>
              {o.need > 0
                ? <rect x={labW} y={y0 + 6} width={Math.max(2, wd)} height={rh - 14} rx={3} style={{ fill: TGT }} />
                : <text x={labW} y={y0 + rh / 2 + 4} fontSize={11.5} style={{ fill: 'var(--ok)' }}>at target</text>}
              {o.need > 0 && <text x={labW + wd + 8} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>
                {vi(o.need)}<tspan fontWeight={400} style={{ fill: 'var(--ink3)' }}>{` (${pct(ratio(o.need, sumNeed), 0)})`}</tspan></text>}
              <text x={W} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} textAnchor="end" style={{ fill: o.ext ? 'var(--ink)' : 'var(--ink3)' }}>{o.ext ? fmt('money', o.lateSpend) : 'not in data'}</text>
            </g>
          );
        })}
      </svg>
    </ChartCard>
  );
}

/* L2 · spend and performance per external provider (Rosie 2026-11-25): what each provider is paid in the period, split
   by KPI result, next to its KPI met against the 80% target and last year. Rates and money only, so it reads the same
   for any timeframe. The earlier "On-time arrivals needed for 80%" chart (TargetGap) is kept above, unused. */
function ProviderValue({ rows, ly, long, w, h, x }: { rows: Row[]; ly: Row[]; long: boolean; w: number; h: number; x?: XCtx }) {
  const prov = (['Patis', 'Ozy'] as const).map((p) => {
    const rs = extAlarm(rows.filter((r) => r.d['Provider'] === p));
    const parts = OUTC.map((o) => rs.filter(o.test).reduce((a, r) => a + cost(r), 0));
    return { p, rs, parts, total: parts.reduce((a, b) => a + b, 0), k: kpi(rs), was: kpi(extAlarm(ly.filter((r) => r.d['Provider'] === p))) };
  }).filter((o) => o.rs.length > 0);
  const total = prov.reduce((a, o) => a + o.total, 0);
  const big = [...prov].sort((u, v) => v.total - u.total)[0];
  const title = !total ? 'No external patrol spend in the period'
    : big.k.n >= MINN ? `${big.p} takes ${pct(ratio(big.total, total), 0)} of external spend at ${pct(big.k.rate, 0)} KPI met` : 'External spend and KPI met by provider';
  const W = w - 28, H = h - 24, labW = 70, kpiW = 150, bw = W - labW - kpiW - 16;
  const mx = Math.max(1, ...prov.map((o) => o.total));
  /* rows share the space evenly between the header (22) and the footnote (20) */
  const head = 4, foot = 20, rh = Math.floor((H - head - foot) / Math.max(1, prov.length));
  return (
    <ChartCard width={w} title={title}
               sub={`External spend ${fmt('money', total)}, alarm response ex GST · bar = paid, by KPI result · KPI met against the 80% target`}
               legend={<div className="lgd">{OUTC.map((o) => <span key={o.k} className="li"><i style={{ background: o.col }} />{o.name}</span>)}</div>}>
      <svg width={W} height={H}>
        {prov.map((o, i) => {
          const barH = Math.min(44, rh - 30), y0 = head + i * rh + Math.max(0, (rh - barH - 20) / 2), id = `p:${o.p}`;
          let acc = 0;
          const few = o.k.n < MINN, ok = o.k.rate >= KPI_TARGET;
          const ch = !long && o.was.n >= MINN && !few ? o.k.rate - o.was.rate : NaN;
          return (
            <g key={o.p} onClick={pick(x, 'ld-prov', id, o.p, [['Provider', o.p]])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'ld-prov', id) ? 0.35 : 1 }}>
              <rect x={0} y={head + i * rh} width={W} height={rh - 4} style={{ fill: 'transparent' }} />
              <text x={0} y={y0 + barH / 2 + 5} fontSize={13} fontWeight={600} style={{ fill: 'var(--ink)' }}>{o.p}</text>
              {OUTC.map((c, ci) => {
                const v = o.parts[ci], x0 = labW + (acc / mx) * bw; acc += v;
                return (
                  <rect key={c.k} x={x0} y={y0} width={Math.max(0, (v / mx) * bw)} height={barH} style={{ fill: c.col }}>
                    <title>{`${o.p} · ${c.name}: ${fmt('money', v)} of ${fmt('money', o.total)} (${pct(ratio(v, o.total), 0)}) · click to filter`}</title>
                  </rect>
                );
              })}
              <text x={labW} y={y0 + barH + 15} fontSize={11.5} style={{ fill: 'var(--ink3)' }}>
                <tspan fontWeight={700} style={{ fill: 'var(--ink)' }}>{fmt('money', o.total)}</tspan>
                {` paid · ${pct(ratio(o.total, total), 0)} of external spend · ${fmt('money', o.parts[1])} on late arrivals`}
              </text>
              <text x={W} y={y0 + barH / 2 + 6} fontSize={20} fontWeight={700} textAnchor="end" style={{ fill: few ? 'var(--ink3)' : ok ? 'var(--ok)' : 'var(--bad)' }}>{o.k.n ? pct(o.k.rate, 0) : '–'}</text>
              <text x={W} y={y0 + barH + 15} fontSize={11} textAnchor="end" style={{ fill: 'var(--ink3)' }}>
                {few ? `KPI met · ${vi(o.k.n)} results, too few` : Number.isFinite(ch) ? `KPI met · ${Math.abs(ch) < 0.01 ? 'no change' : `${ch > 0 ? '▲' : '▼'} ${vi(Math.abs(ch) * 100, 1)} pts`} vs last year` : `KPI met · ${vi(o.k.met)} of ${vi(o.k.n)} on time`}
              </text>
              <title>{`${o.p}: paid ${fmt('money', o.total)} · KPI met ${pct(o.k.rate)} (${vi(o.k.met)} of ${vi(o.k.n)})${o.was.n ? ` · last year ${pct(o.was.rate)}` : ''} · click to filter`}</title>
            </g>
          );
        })}
        <text x={0} y={H - 6} fontSize={10.5} style={{ fill: 'var(--ink3)' }}>Ozy works in South only. Internal patrol cost is not in the data.</text>
      </svg>
    </ChartCard>
  );
}

/* L3 · KPI met by operating area × provider (Rosie 2026-11-25): each cell shows only the %; the change against the
   same months last year and the alarms the provider handled there are in the tooltip. Colour: green at the 80% target,
   red under 60%, grey under 20 results. Click a cell to filter the page. */
function AreaKpi({ rows, ly, long, w, h, x }: { rows: Row[]; ly: Row[]; long: boolean; w: number; h: number; x?: XCtx }) {
  const disp = (rs: Row[]) => rs.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const d = disp(rows), dl = disp(ly);
  const sel = (rs: Row[], a: string, p?: string) => rs.filter((r) => r.d['Operating Area'] === a && (!p || r.d['Provider'] === p));
  const cols = [...PROVS, 'All'] as const;
  const weak = AREAS.flatMap((a) => PROVS.map((p) => ({ a, p, k: kpi(sel(d, a, p)) }))).filter((c) => c.k.n >= MINN).sort((u, v) => u.k.rate - v.k.rate)[0];
  const title = '2 · Where? KPI met by area and provider';
  /* colours follow the target now that it is on the page: green at or above 80%, red under 60% */
  const tone = (rate: number, n: number) => (n < MINN ? 'var(--sub)' : rate >= KPI_TARGET ? 'var(--ok-bg)' : rate < 0.6 ? 'var(--bad-bg)' : 'var(--sub)');
  const ink = (rate: number, n: number) => (n < MINN ? 'var(--ink3)' : rate >= KPI_TARGET ? 'var(--ok)' : rate < 0.6 ? 'var(--bad)' : 'var(--ink)');
  const rh = Math.min(84, Math.floor((h - 22 - 3 * 5 - 6) / AREAS.length));
  return (
    <ChartCard width={w} title={title} sub={weak ? `Lowest: ${weak.a} × ${weak.p} at ${pct(weak.k.rate, 0)} · hover a cell for details` : 'Hover a cell for details'}
               >
      <table className="ldmx ldmx2" style={{ width: '100%' }}>
        <thead><tr><th />{cols.map((c) => <th key={c}>{c === 'All' ? 'All' : c}</th>)}</tr></thead>
        <tbody>
          {AREAS.map((a) => (
            <tr key={a} style={{ height: rh }}>
              <th>{a}</th>
              {cols.map((p) => {
                const pp = p === 'All' ? undefined : p;
                const cr = sel(d, a, pp), c = kpi(cr), o = kpi(sel(dl, a, pp));
                if (!cr.length) return <td key={p} className="na">–</td>;
                const ch = !long && o.n >= MINN && c.n >= MINN ? c.rate - o.rate : NaN;
                const chTxt = !Number.isFinite(ch) ? (long ? 'no year-earlier comparison for periods over 12 months' : 'too few results last year to compare')
                  : Math.abs(ch) < 0.01 ? `no change vs the same months last year (${pct(o.rate, 0)})`
                  : `${ch > 0 ? '▲' : '▼'} ${vi(Math.abs(ch) * 100, 1)} pts vs the same months last year (${pct(o.rate, 0)})`;
                const id = `c:${a}:${p}`;
                const conds: XF['conds'] = pp ? [['Operating Area', a], ['Provider', pp]] : [['Operating Area', a]];
                return (
                  <td key={p} onClick={pick(x, 'ld-akpi', id, `${a} · ${p === 'All' ? 'All providers' : p}`, conds)}
                      style={{ background: tone(c.rate, c.n), cursor: x ? 'pointer' : undefined, opacity: faded(x, 'ld-akpi', id) ? 0.35 : 1 }}
                      title={`${a} · ${p === 'All' ? 'all providers' : p}\nKPI met ${pct(c.rate)} (${vi(c.met)} of ${vi(c.n)} with a KPI result)\nAlarms handled: ${vi(cr.length)}\n${chTxt}`}>
                    <b style={{ color: ink(c.rate, c.n) }}>{c.n ? pct(c.rate, 0) : '–'}</b>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ChartCard>
  );
}

/* L4 · incidents by how they were found: alarm, routine patrol, others (every other way in the data, listed in the
   tooltip); this period against the same months last year and by operating area */
const WT_NAME: Record<string, string> = { 'Call/other': 'Call or other report', Unknown: 'Not recorded' };
function HowFound({ inc, incLy, long, w, h, x }: { inc: Row[]; incLy: Row[]; long: boolean; w: number; h: number; x?: XCtx }) {
  const isInc = (r: Row) => isIncident(r);
  const ar = (r: Row) => (r.m['Alarm Record'] ?? 0) > 0;
  const isOther = (r: Row) => !ar(r) && r.d['Work Type'] !== 'Tasking';
  const cur = inc.filter(isInc), was = incLy.filter(isInc);
  /* what "Others" holds in this data, with counts in the period */
  const otherTypes = new Map<string, number>();
  for (const r of cur.filter(isOther)) { const k = WT_NAME[r.d['Work Type']] ?? r.d['Work Type'] ?? 'Not recorded'; otherTypes.set(k, (otherTypes.get(k) ?? 0) + 1); }
  const otherList = [...otherTypes].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${vi(v)}`).join(', ');
  const CATS: { k: string; name: string; col: string; test: (r: Row) => boolean; conds: XF['conds'] | null }[] = [
    { k: 'alarm', name: 'Alarm', col: '#1D4ED8', test: ar, conds: [['Alarm Record', '1']] },
    { k: 'patrol', name: 'Routine patrol', col: '#0D9488', test: (r) => !ar(r) && r.d['Work Type'] === 'Tasking', conds: [['Alarm Record', '0'], ['Work Type', 'Tasking']] },
    { k: 'other', name: 'Others', col: '#A855F7', test: isOther, conds: null },
  ];
  const lines = [
    { k: 'cur', label: 'This period', rs: cur, strong: true },
    ...(!long && was.length ? [{ k: 'ly', label: 'Same months last year', rs: was, strong: false }] : []),
    ...AREAS.map((a) => ({ k: a, label: a, rs: cur.filter((r) => r.d['Operating Area'] === a), strong: false })).filter((l) => l.rs.length > 0),
  ];
  const det = ratio(cur.filter(ar).length, cur.length);
  const areaRates = AREAS.map((a) => { const rs = cur.filter((r) => r.d['Operating Area'] === a); return { a, n: rs.length, v: ratio(rs.filter(ar).length, rs.length) }; }).filter((o) => o.n >= MINN).sort((u, v) => u.v - v.v);
  const low = areaRates.length >= 2 ? areaRates[0] : undefined;
  const title = !cur.length ? 'No incidents in the period' : cur.length < MINN ? 'Incidents by how they were found' : `Alarms found ${pct(det)} of incidents${low ? `; ${low.a} lowest at ${pct(low.v)}` : ''}`;
  const labW = 140, valW = 118, bw = w - 28 - labW - valW, sep = 10;
  const nTop = lines[1]?.k === 'ly' ? 2 : 1;
  const rh = Math.min(26, Math.floor((h - 24 - sep - 4) / Math.max(1, lines.length)));
  return (
    <ChartCard width={w} title={title} sub={`${vi(cur.length)} incidents · share found each way · number of incidents at the right`}
               legend={<div className="lgd">{CATS.map((c) => (
                 <span key={c.k} className="li" title={c.k === 'other' ? `Others in this data: ${otherList || 'none in the period'}` : undefined} style={{ cursor: c.k === 'other' ? 'help' : undefined }}>
                   <i style={{ background: c.col }} />{c.name}{c.k === 'other' && <span style={{ color: 'var(--ink3)', marginLeft: 3 }}>ⓘ</span>}
                 </span>))}</div>}>
      <svg width={w - 28} height={h - 24}>
        {lines.map((l, li) => {
          const y0 = 2 + li * rh + (li >= nTop ? sep : 0);
          const n = l.rs.length;
          let acc = 0;
          const pale = false; // every area drawn the same (Rosie 2026-11-25); the count shows at the right
          return (
            <g key={l.k} style={{ opacity: pale ? 0.5 : 1 }}>
              <text x={0} y={y0 + rh / 2 + 3} fontSize={11.5} fontWeight={l.strong ? 600 : 400} style={{ fill: l.k === 'ly' ? 'var(--ink3)' : 'var(--ink)' }}>{l.label}</text>
              {CATS.map((c) => {
                const part = l.rs.filter(c.test), v = part.length, x0 = labW + (acc / Math.max(1, n)) * bw; acc += v;
                const id = `h:${c.k}`, wd = (v / Math.max(1, n)) * bw;
                const parts = c.k === 'other' ? (() => { const m = new Map<string, number>(); for (const r of part) { const k = WT_NAME[r.d['Work Type']] ?? r.d['Work Type'] ?? 'Not recorded'; m.set(k, (m.get(k) ?? 0) + 1); } return [...m].map(([k, q]) => `${k} ${vi(q)}`).join(', '); })() : '';
                return (
                  <rect key={c.k} x={x0} y={y0 + 4} width={Math.max(0, wd)} height={rh - 8}
                        style={{ fill: c.col, cursor: x && l.k !== 'ly' && c.conds ? 'pointer' : undefined, opacity: l.k === 'ly' ? 0.45 : faded(x, 'ld-how', id) ? 0.3 : 1 }}
                        onClick={l.k !== 'ly' && c.conds ? pick(x, 'ld-how', id, `Found by ${c.name.toLowerCase()}`, c.conds) : undefined}>
                    <title>{`${l.label} · ${c.name}: ${vi(v)} of ${vi(n)} (${pct(ratio(v, n), 0)})${parts ? ` · ${parts}` : ''}`}</title>
                  </rect>
                );
              })}
              <text x={w - 28} y={y0 + rh / 2 + 3} fontSize={11} textAnchor="end" style={{ fill: 'var(--ink3)' }}>
                <tspan fontWeight={600} style={{ fill: 'var(--ink)' }}>{pct(ratio(l.rs.filter(ar).length, n))}</tspan>{` by alarm · ${vi(n)}`}
              </text>
            </g>
          );
        })}
      </svg>
    </ChartCard>
  );
}

/* ═════════════════════════════ Leadership scorecard (Rosie 2026-11-27, layout A) ═════════════════════════════
   Three questions with one big answer each (responding on time, cost, safety), then two charts: where KPI is met
   (area × provider) and what each external provider costs and delivers. No summary strip, no 5-card band. */
type SC = {
  rows: Row[]; prev: Row[]; inc: Row[]; incPrev: Row[]; hist: Row[]; prevLabel: string; hasPrev: boolean;
  env: { from: string; a: number; b: number }; L: Layout; x?: XCtx;
};
const dayOf = (iso: string, from: string) => Math.round((Date.parse(iso) - Date.parse(from)) / 86_400_000);
/* whole calendar months inside the period, oldest first */
function monthsWhole(rows: Row[], env: SC['env']) {
  const g = byMonth(rows);
  return [...g.keys()].sort().filter((k) => {
    const s = dayOf(`${k}-01`, env.from), e = dayOf(new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)).toISOString().slice(0, 10), env.from);
    return s >= env.a && e <= env.b;
  }).map((k) => g.get(k)!);
}

function Tile({ q, metric, value, pill, target, delta, spark, base, driver, tip }: {
  q: string; metric: string; value: string; pill?: { ok: boolean } | null; target?: string; delta: ReactNode; spark: number[]; base: number | null; driver: ReactNode; tip: string;
}) {
  return (
    <div className="card ldtile" title={tip}>
      <div className="ldt-top">
        <div className="ldt-left">
          <div className="ldt-q">{q}</div>
          <div className="ldt-m">{metric}</div>
          <div className="ldt-vrow">
            <span className="ldt-v">{value}</span>
            {pill && <span className={`kpill ${pill.ok ? 'good' : 'bad'}`}>{pill.ok ? 'On target' : 'Off target'}</span>}
            {target && <span className="ldt-t">{target}</span>}
          </div>
          <div className="ldt-d">{delta}</div>
        </div>
        <div className="ldt-spark" title="Monthly values in the selected period">
          {spark.length >= 3 ? <SparkLine w={124} h={64} values={spark} color="var(--series-1)" base={base} /> : <span className="ldt-nos">Monthly trend shows from 3 whole months</span>}
        </div>
      </div>
      <div className="ldt-drv">{driver}</div>
    </div>
  );
}

export function LeadershipScorecard({ rows, prev, inc, incPrev, hist, prevLabel, hasPrev, env, L, x }: SC) {
  const period = prevLabel.replace(/^Prev\.\s*/, '');
  /* change against the comparison period: pts for rates, no-change band, 20-case minimum (same rule as every card) */
  const delta = (v: number, pv: number, rate: boolean, better: 'higher' | 'lower', n?: number, pn?: number, f?: (v: number) => string): ReactNode => {
    if (!hasPrev || !Number.isFinite(pv) || !pv) return <span>No earlier data to compare</span>;
    if (n !== undefined && pn !== undefined && Math.min(n, pn) < MIN_N) return <span title={`Fewer than ${MIN_N} cases in one of the periods (${period})`}>Too few cases to compare</span>;
    const ch = changeOf(v, pv, rate);
    const cls = ch.flat ? 'n' : (better === 'higher' ? ch.d > 0 : ch.d < 0) ? 'u' : 'd';
    return <span><b className={`dtxt ${cls}`}>{ch.text}</b>{` vs ${period} (${f ? f(pv) : ''})`}</span>;
  };
  const months = monthsWhole(rows, env), incMonths = monthsWhole(inc, env);

  /* 1 · responding on time */
  const k = kpi(rows), kp = kpi(prev);
  const provs = PROVS.map((p) => ({ p, k: kpi(rows.filter((r) => r.d['Provider'] === p)) })).filter((o) => o.k.n > 0).sort((u, v) => u.k.rate - v.k.rate);
  /* 2 · cost */
  const spend = (rs: Row[]) => extAlarm(rs).reduce((a, r) => a + cost(r), 0);
  const sp = spend(rows), spp = spend(prev);
  const tgt = hasPrev && spp > 0 ? spp * (1 - SPEND_CUT) : NaN;
  const late = measured(extAlarm(rows)).filter((r) => !(r.m['KPI Met'] ?? 0)).reduce((a, r) => a + cost(r), 0);
  /* 3 · safety: share of incidents found by an alarm */
  const isInc = (r: Row) => isIncident(r), byAlarm = (r: Row) => (r.m['Alarm Record'] ?? 0) > 0;
  const ci = inc.filter(isInc), cp = incPrev.filter(isInc);
  const det = ratio(ci.filter(byAlarm).length, ci.length), detp = ratio(cp.filter(byAlarm).length, cp.length);
  const areaDet = AREAS.map((a) => { const rs = ci.filter((r) => r.d['Operating Area'] === a); return { a, n: rs.length, v: ratio(rs.filter(byAlarm).length, rs.length) }; })
    .filter((o) => o.n >= MINN).sort((u, v) => u.v - v.v);
  const incCh = hasPrev && cp.length ? changeOf(ci.length, cp.length, false) : null;

  /* the two charts compare with the same months last year */
  const ms = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();
  const long = ms.length > 12;
  const g = byMonth(hist);
  const ly = long ? [] : ms.map((m) => shiftYm(m, -12)).flatMap((m) => g.get(m) ?? []);
  const wM = Math.floor((L.innerW - GAP) / 2), wR = L.innerW - GAP - wM;
  const chartH = 534 - 28 - 43;
  return (
    <>
      <div id="ldtiles">
        <Tile q="Are we responding on time?" metric="KPI met · on site within target" value={k.n ? pct(k.rate) : '–'}
              pill={k.n >= MINN ? { ok: k.rate >= KPI_TARGET } : null} target="Target 80%"
              delta={delta(k.rate, kp.rate, true, 'higher', k.n, kp.n, (v) => pct(v))}
              spark={months.map((rs) => kpi(rs).rate).filter(Number.isFinite)} base={KPI_TARGET}
              driver={provs.length ? <>{provs.map((o, i) => (
                <span key={o.p}>{i ? ' · ' : ''}{o.p} <b style={{ color: o.k.n < MINN ? 'var(--ink3)' : o.k.rate >= KPI_TARGET ? 'var(--ok)' : 'var(--bad)' }}>{pct(o.k.rate, 0)}</b></span>))}</> : 'No KPI results in the period'}
              tip="Share of patrol dispatches on site within the site's allowed response time (dispatch to on site + 5 min). Target 80%. Dashed line on the trend = target." />
        <Tile q="What does it cost?" metric="External patrol spend · alarm response, ex GST" value={fmt('money', sp)}
              pill={Number.isFinite(tgt) ? { ok: sp <= tgt } : null} target={Number.isFinite(tgt) ? `Target ${fmt('money', tgt)}` : undefined}
              delta={delta(sp, spp, false, 'lower', undefined, undefined, (v) => fmt('money', v))}
              spark={months.map((rs) => spend(rs))} base={null}
              driver={sp > 0 ? <><b>{fmt('money', late)}</b>{` (${pct(ratio(late, sp), 0)}) paid for late arrivals`}</> : 'No external spend in the period'}
              tip="Invoiced cost of Patis and Ozy for alarm response, ex GST. Target: 30% below the comparison period." />
        <Tile q="Are we keeping sites safe?" metric="Alarm detection rate" value={ci.length ? pct(det) : '–'}
              pill={null}
              delta={delta(det, detp, true, 'higher', ci.length, cp.length, (v) => pct(v))}
              spark={incMonths.map((rs) => { const i2 = rs.filter(isInc); return ratio(i2.filter(byAlarm).length, i2.length); }).filter(Number.isFinite)} base={null}
              driver={ci.length ? <>{`${vi(ci.length)} incident${ci.length === 1 ? '' : 's'}`}{incCh && Math.min(ci.length, cp.length) >= MIN_N ? <> (<b className={`dtxt ${incCh.flat ? 'n' : incCh.d < 0 ? 'u' : 'd'}`}>{incCh.text}</b>)</> : null}
                {areaDet.length >= 2 ? <>{' · '}{areaDet[0].a} lowest at <b style={{ color: 'var(--bad)' }}>{pct(areaDet[0].v)}</b></> : null}</> : 'No incidents in the period'}
              tip="Share of security incidents first raised by an alarm. The rest were found on routine patrol or reported another way." />
      </div>
      <div id="ldcharts">
        <AreaKpi rows={x ? x.rowsFor('ld-akpi') : rows} ly={ly} long={long} w={wM} h={chartH} x={x} />
        <ProviderValue rows={x ? x.rowsFor('ld-prov') : rows} ly={ly} long={long} w={wR} h={chartH} x={x} />
      </div>
    </>
  );
}

/* ═════════════════════════════ Leadership bands (Rosie 2026-11-27) ═════════════════════════════
   Three horizontal bands, one per question. Each band: the card with the big number on the left, the chart(s) that
   explain that number on the right, read left to right. 1 Responding on time · 2 Money spent · 3 Keeping sites safe.
   No $ target and no spend on late arrivals (both dropped by Rosie 2026-11-27). */
type BP = SC;
const BAND_H = 240, CARD_W = 300, BAND_PAD = 10, BAND_GAP = 12;
const NOSUB = 17; // a chart header without a sub-title is this much shorter, so its plot gets the height back

const MISS_W = 260, TOT_W = 270, DET_W = 260; // safety band card widths (Rosie 2026-12-06)

function MissedCard({ late, tres, alarmInc, delta }: { late: number; tres: number; alarmInc: number; prev: number; delta: ReactNode }) {
  const n = late + tres;
  return (
    <div className="card ldbcard ldmiss" style={{ width: MISS_W, flex: `0 0 ${MISS_W}px` }}
         title="Incidents raised by an alarm where the patrol arrived after the site's target (KPI not met), plus trespass alarms that got no patrol. Incidents found on routine patrol or by a call are not counted here.">
      <div className="ldt-q">Incidents not reached in time</div>
      <div className="ldt-vrow"><span className="ldt-v">{vi(n)}</span><span className="ldt-t">{`of ${vi(alarmInc)} raised by an alarm`}</span></div>
      <div className="ldt-d">{delta}</div>
      <div className="ldmiss-rows">
        <div><b>{vi(late)}</b><span>patrol arrived after the target</span></div>
        <div><b>{vi(tres)}</b><span>trespass alarms with no patrol sent</span></div>
      </div>
    </div>
  );
}

function BandCard({ q, metric, value, pill, target, delta, spark, base, driver, tip, w = CARD_W }: {
  q: string; metric?: string; value: string; pill?: { ok: boolean } | null; target?: string; delta: ReactNode; spark: number[]; base: number | null; driver?: ReactNode; tip: string; w?: number;
}) {
  /* the trend takes whatever height the text leaves, so the card has no empty block */
  const sparkH = BAND_H - BAND_PAD * 2 - 28 - 22 - 46 - 20 - (metric ? 18 : 0) - (driver ? 30 : 0) - 14;
  return (
    <div className="card ldbcard" title={tip} style={{ width: w, flex: `0 0 ${w}px` }}>
      <div className="ldt-q">{q}</div>
      {metric && <div className="ldt-m">{metric}</div>}
      <div className="ldt-vrow">
        <span className="ldt-v">{value}</span>
        {pill && <span className={`kpill ${pill.ok ? 'good' : 'bad'}`}>{pill.ok ? 'On target' : 'Off target'}</span>}
        {target && <span className="ldt-t">{target}</span>}
      </div>
      <div className="ldt-d">{delta}</div>
      <div className="ldb-spark" title="Monthly values in the selected period">
        {spark.length >= 3 ? <SparkLine w={w - 32} h={sparkH} values={spark} color="var(--series-1)" base={base} /> : <span className="ldt-nos">Monthly trend shows from 3 whole months</span>}
      </div>
      {driver && <div className="ldt-drv">{driver}</div>}
    </div>
  );
}

/* row 1 · KPI met over time with the 80% target; one provider at a time against the total */
function KpiOverTime({ rows, env, w, h }: { rows: Row[]; env: SC['env']; w: number; h: number }) {
  /* any combination of lines (at least one); month only (Rosie 2026-11-27) */
  const [on, setOn] = useKeep<Record<string, boolean>>('ld-kpitime-on', { All: true, Internal: false, Patis: false, Ozy: false });
  const grain = 'month' as 'month' | 'week';
  const flip = (k: string) => setOn((o) => { const n = { ...o, [k]: !o[k] }; return Object.values(n).some(Boolean) ? n : o; });
  const keyOf = (r: Row) => {
    if (grain === 'month') return r.date.slice(0, 7);
    const d = new Date(r.date + 'T00:00:00Z'); const dow = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dow); return d.toISOString().slice(0, 10);
  };
  const g = new Map<string, Row[]>();
  for (const r of rows) { const k = keyOf(r); const l = g.get(k); if (l) l.push(r); else g.set(k, [r]); }
  /* whole periods only, so a period cut by the date range does not look like a drop */
  const whole = [...g.keys()].sort().filter((k) => {
    const s = dayOf(grain === 'month' ? `${k}-01` : k, env.from);
    const e = grain === 'month' ? dayOf(new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)).toISOString().slice(0, 10), env.from) : s + 6;
    return s >= env.a && e <= env.b;
  });
  const keys = whole.length >= 2 ? whole : [...g.keys()].sort();
  const lab = (k: string) => (grain === 'month' ? monLabel(k) : `${+k.slice(8, 10)} ${MON3[+k.slice(5, 7) - 1]}`);
  const rate = (rs: Row[]) => { const v = kpi(rs).rate; return Number.isFinite(v) ? v : NaN; };
  const LINE: Record<string, string> = { All: 'var(--ink)', ...PCOL }; // All in ink so it stands apart from Internal blue
  const series = [
    { name: 'Target 80%', color: 'var(--bad)', width: 1.6, dash: '5 4', dots: false, values: keys.map(() => KPI_TARGET) },
    ...(['All', ...PROVS] as string[]).filter((k) => on[k]).map((k) => ({
      name: k === 'All' ? 'All providers' : k, color: LINE[k], width: k === 'All' ? 2.6 : 2.2,
      values: keys.map((m) => rate(k === 'All' ? (g.get(m) ?? []) : (g.get(m) ?? []).filter((r) => r.d['Provider'] === k))),
    })),
  ];
  const step = Math.max(1, Math.ceil(keys.length / Math.max(3, Math.floor((w - 90) / 64))));
  const tickAt = keys.map((k, i) => ({ p: keys.length < 2 ? 0.5 : i / (keys.length - 1), label: lab(k) })).filter((_, i) => i % step === 0 || i === keys.length - 1);
  return (
    <ChartCard width={w} title="1 · When? KPI met by month"
               right={<div className="seg sm" title="Show one or more lines">{(['All', 'Internal', 'Patis', 'Ozy'] as const).map((k) => (
                 <button key={k} className={on[k] ? 'on' : undefined} onClick={() => flip(k)}><i className="mgdot" style={{ background: LINE[k] }} />{k}</button>))}</div>}
               legend={<div className="lgd"><span className="li"><i style={{ background: 'transparent', borderTop: '2px dashed var(--bad)', height: 0 }} />Target 80%</span></div>}>
      <div className="plot">
        <TrendChart w={w - 28} h={h - 24} labels={keys.map(lab)} series={series.map((s) => ({ ...s, values: s.values.map((v) => (Number.isFinite(v) ? v : NaN)) }))} fmt={(v) => pct(v, 0)} yMax={1} tickAt={tickAt} />
      </div>
    </ChartCard>
  );
}

/* row 2 · per external provider: what they were paid, their dispatches split by KPI result, KPI met and its change */
function ProviderOutcome({ rows, prev, hasPrev, period, w, h, x }: { rows: Row[]; prev: Row[]; hasPrev: boolean; period: string; w: number; h: number; x?: XCtx }) {
  const prov = (['Patis', 'Ozy'] as const).map((p) => {
    const rs = extAlarm(rows.filter((r) => r.d['Provider'] === p));
    const parts = OUTC.map((o) => rs.filter(o.test).length);
    const partPaid = OUTC.map((o) => rs.filter(o.test).reduce((a, r) => a + cost(r), 0));
    return { p, n: rs.length, parts, partPaid, paid: rs.reduce((a, r) => a + cost(r), 0), k: kpi(rs), was: kpi(extAlarm(prev.filter((r) => r.d['Provider'] === p))) };
  }).filter((o) => o.n > 0);
  const paidAll = prov.reduce((a, o) => a + o.paid, 0);
  const W = w - 28, H = h - 24, labW = 170, kpiW = 150, bw = W - labW - kpiW - 16;
  const head = 18, rh = Math.floor((H - head) / Math.max(1, prov.length));
  return (
    <ChartCard width={w} title="1 · How much? External patrol spend by provider"
               legend={<div className="lgd">{OUTC.map((o) => <span key={o.k} className="li"><i style={{ background: o.col }} />{o.name}</span>)}</div>}>
      <svg width={W} height={H}>
        <text x={W} y={12} fontSize={12.5} fontWeight={700} textAnchor="end" style={{ fill: 'var(--ink)' }}>KPI met</text>
        {prov.map((o, i) => {
          const barH = Math.min(30, rh - 16), y0 = head + i * rh + (rh - barH) / 2, id = `p:${o.p}`;
          let acc = 0;
          const few = o.k.n < MINN, ok = o.k.rate >= KPI_TARGET;
          const ch = hasPrev && o.was.n >= MINN && !few ? changeOf(o.k.rate, o.was.rate, true) : null;
          return (
            <g key={o.p} style={{ opacity: xfDim(x, 'ld-prov').row(id) ? 0.35 : 1 }}>
              <title>{`${o.p}: paid ${fmt('money', o.paid)} · ${vi(o.n)} alarm dispatches · KPI met ${pct(o.k.rate)} (${vi(o.k.met)} of ${vi(o.k.n)})${x ? ' · click the name for the whole bar, a segment for that part' : ''}`}</title>
              {/* whole bar = the provider's external alarm dispatches; a segment adds its KPI outcome (Rosie 2026-12-07) */}
              <g onClick={pick(x, 'ld-prov', id, o.p, [['Provider', o.p], ['Contractor Alarm', '1']])} style={{ cursor: x ? 'pointer' : undefined }}>
                <rect x={0} y={head + i * rh} width={labW - 6} height={rh - 2} style={{ fill: 'transparent' }} />
                <text x={0} y={y0 + barH / 2 - 4} fontSize={13} fontWeight={700} style={{ fill: 'var(--ink)' }}>{o.p}<tspan dx={6} fontSize={11.5} fontWeight={400} style={{ fill: 'var(--ink3)' }}>{`${pct(ratio(o.paid, paidAll), 0)} of total spent`}</tspan></text>
                <text x={0} y={y0 + barH / 2 + 16} fontSize={18} fontWeight={700} style={{ fill: 'var(--ink)' }}>{fmt('money', o.paid)}</text>
              </g>
              {OUTC.map((c, ci) => {
                const v = o.parts[ci], x0 = labW + (acc / o.n) * bw, wd = (v / o.n) * bw; acc += v;
                return (
                  <g key={c.k} onClick={v ? pick(x, 'ld-prov', `${id}:${c.k}`, `${o.p} · ${c.name}`, [['Provider', o.p], ['Contractor Alarm', '1'], ...c.conds]) : undefined}
                     style={{ cursor: x ? 'pointer' : undefined, opacity: xfDim(x, 'ld-prov').seg(id, c.k) && !xfDim(x, 'ld-prov').row(id) ? 0.35 : 1 }}>
                    <rect x={x0} y={y0} width={Math.max(0, wd)} height={barH} style={{ fill: c.col }}><title>{`${o.p} · ${c.name}: ${vi(v)} of ${vi(o.n)} dispatches (${pct(ratio(v, o.n))}) = ${fmt('money', o.partPaid[ci])}`}</title></rect>
                    {wd > 36 && <text x={x0 + wd / 2} y={y0 + barH / 2 + 4} fontSize={11.5} fontWeight={600} textAnchor="middle" style={{ fill: c.k === 'none' ? 'var(--ink2)' : '#fff', pointerEvents: 'none' }}>{wd > 110 ? `${pct(ratio(v, o.n), 0)} = ${fmt('money', o.partPaid[ci])}` : pct(ratio(v, o.n), 0)}</text>}
                  </g>
                );
              })}
              <text x={W} y={y0 + barH / 2 + 2} fontSize={20} fontWeight={700} textAnchor="end" style={{ fill: few ? 'var(--ink3)' : ok ? 'var(--ok)' : 'var(--bad)' }}>{o.k.n ? pct(o.k.rate, 0) : '–'}</text>
              <text x={W} y={y0 + barH / 2 + 18} fontSize={11} textAnchor="end" style={{ fill: 'var(--ink3)' }}>{few ? 'too few results' : ch ? `${ch.text} vs ${period}` : 'no earlier data'}</text>
            </g>
          );
        })}
      </svg>
    </ChartCard>
  );
}

/* row 3 · how incidents were found, largest first: shows the alarm detection rate next to the other ways */
function FoundBy({ inc, incPrev, hasPrev, period, w, h, x }: { inc: Row[]; incPrev: Row[]; hasPrev: boolean; period: string; w: number; h: number; x?: XCtx }) {
  const isInc = (r: Row) => isIncident(r);
  const ar = (r: Row) => (r.m['Alarm Record'] ?? 0) > 0;
  const cat = (r: Row) => (ar(r) ? 'Alarm' : r.d['Work Type'] === 'Tasking' ? 'Routine patrol' : r.d['Work Type'] === 'Call/other' ? 'Call or other report' : 'Not recorded');
  const CONDS: Record<string, XF['conds']> = {
    Alarm: [['Alarm Record', '1']], 'Routine patrol': [['Alarm Record', '0'], ['Work Type', 'Tasking']],
    'Call or other report': [['Alarm Record', '0'], ['Work Type', 'Call/other']], 'Not recorded': [['Alarm Record', '0'], ['Work Type', 'Unknown']],
  };
  const cur = inc.filter(isInc), was = incPrev.filter(isInc);
  const names = ['Alarm', 'Routine patrol', 'Call or other report', 'Not recorded'];
  const rowsC = names.map((n) => ({ n, v: cur.filter((r) => cat(r) === n).length, pv: was.filter((r) => cat(r) === n).length }))
    .filter((o) => o.v > 0).sort((a, b) => b.v - a.v); // a way with none in the period is hidden (Rosie 2026-12-06)
  const W = w - 28, H = h - 4, labW = 140, rightW = 120, bw = W - labW - rightW - 84; // room for the % label after the bar
  const rh = Math.floor((H - 4) / Math.max(1, rowsC.length)); // rows share the full height
  const mx = Math.max(1, ...rowsC.map((o) => o.v));
  return (
    <ChartCard width={w} title="1 · How found? Incidents by how they were found">
      <svg width={W} height={H}>
        {rowsC.map((o, i) => {
          const y0 = 2 + i * rh, share = ratio(o.v, cur.length), id = `f:${o.n}`, isA = o.n === 'Alarm';
          const ch = hasPrev && Math.min(cur.length, was.length) >= MIN_N ? changeOf(share, ratio(o.pv, was.length), true) : null;
          return (
            <g key={o.n} onClick={pick(x, 'ld-found', id, `Found by ${o.n.toLowerCase()}`, CONDS[o.n])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'ld-found', id) ? 0.35 : 1 }}>
              <title>{`${o.n}: ${vi(o.v)} of ${vi(cur.length)} incidents (${pct(share)})${hasPrev ? `\nPrevious period (${period}): ${vi(o.pv)} of ${vi(was.length)} (${pct(ratio(o.pv, was.length))})` : ''}${x ? '\nClick to filter' : ''}`}</title>
              <rect x={0} y={y0} width={W} height={rh - 2} style={{ fill: 'transparent' }} />
              <text x={0} y={y0 + rh / 2 + 4} fontSize={12.5} fontWeight={isA ? 700 : 500} style={{ fill: 'var(--ink)' }}>{o.n}</text>
              <rect x={labW} y={y0 + 6} width={Math.max(2, (o.v / mx) * bw)} height={rh - 12} rx={3} style={{ fill: isA ? 'var(--series-1)' : 'var(--fill4)' }} />
              <text x={labW + (o.v / mx) * bw + 8} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{pct(share)}<tspan fontWeight={400} style={{ fill: 'var(--ink3)' }}>{` (${vi(o.v)})`}</tspan></text>
              <text x={W} y={y0 + rh / 2 + 4} fontSize={11} textAnchor="end" style={{ fill: 'var(--ink3)' }}><title>{`vs ${period}`}</title>{ch ? ch.text : ''}</text>
            </g>
          );
        })}
      </svg>
    </ChartCard>
  );
}

/* row 3 · sites where incidents were found without an alarm, ranked by their share of all incidents; each bar shows how
   they were found (routine patrol, call or other report, not recorded) */
function FoundElsewhere({ inc, w, h, x }: { inc: Row[]; w: number; h: number; x?: XCtx }) {
  const isInc = (r: Row) => isIncident(r);
  const all = inc.filter(isInc), other = all.filter((r) => !(r.m['Alarm Record'] ?? 0));
  const WAYS = [
    { k: 'Routine patrol', col: '#0D9488', test: (r: Row) => r.d['Work Type'] === 'Tasking' },
    { k: 'Call or other report', col: '#A855F7', test: (r: Row) => r.d['Work Type'] === 'Call/other' },
    { k: 'Not recorded', col: 'var(--fill4)', test: (r: Row) => r.d['Work Type'] !== 'Tasking' && r.d['Work Type'] !== 'Call/other' },
  ];
  const g = new Map<string, Row[]>();
  for (const r of other) { const k = r.d['LOC #']; const l = g.get(k); if (l) l.push(r); else g.set(k, [r]); }
  const top = [...g.entries()].map(([loc, rs]) => ({ loc, area: rs[0].d['Operating Area'], rs, parts: WAYS.map((wy) => rs.filter(wy.test).length) }))
    .sort((a, b) => b.rs.length - a.rs.length).slice(0, 5);
  const W = w - 28, H = h - 24, labW = 150, valW = 92, bw = W - labW - valW - 6;
  const rh = Math.floor((H - 4) / Math.max(1, top.length)); // rows share the full height
  const mx = Math.max(1, ...top.map((o) => o.rs.length));
  return (
    <ChartCard width={w} title="Where incidents were found without an alarm"
               legend={<div className="lgd">{WAYS.map((wy) => <span key={wy.k} className="li"><i style={{ background: wy.col }} />{wy.k}</span>)}</div>}>
      {!top.length ? <div className="empty" style={{ height: H }}>Every incident in the period was found by an alarm</div> : (
        <svg width={W} height={H}>
          {top.map((o, i) => {
            const y0 = 2 + i * rh, id = `e:${o.loc}`;
            let acc = 0;
            return (
              <g key={o.loc} onClick={pick(x, 'ld-else', id, `${siteName(o.loc)}`, [['LOC #', o.loc]])} style={{ cursor: x ? 'pointer' : undefined, opacity: faded(x, 'ld-else', id) ? 0.35 : 1 }}>
                <title>{`${siteName(o.loc)} (${o.area}): ${vi(o.rs.length)} incidents found without an alarm, ${pct(ratio(o.rs.length, all.length))} of all incidents · ${WAYS.map((wy, k) => `${wy.k} ${vi(o.parts[k])}`).join(', ')} · click to filter`}</title>
                <rect x={0} y={y0} width={W} height={rh - 2} style={{ fill: 'transparent' }} />
                <text x={0} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{`${siteName(o.loc)}`}<tspan fontWeight={400} style={{ fill: 'var(--ink3)' }}>{` · ${o.area === 'Not recorded' ? 'area n/a' : o.area}`}</tspan></text>
                {WAYS.map((wy, k) => {
                  const v = o.parts[k], x0 = labW + (acc / mx) * bw, wd = (v / mx) * bw; acc += v;
                  return <rect key={wy.k} x={x0} y={y0 + 5} width={Math.max(0, wd)} height={rh - 12} style={{ fill: wy.col }} />;
                })}
                <text x={W} y={y0 + rh / 2 + 4} fontSize={12} fontWeight={600} textAnchor="end" style={{ fill: 'var(--ink)' }}>{pct(ratio(o.rs.length, all.length))}<tspan fontWeight={400} style={{ fill: 'var(--ink3)' }}>{` (${vi(o.rs.length)})`}</tspan></text>
              </g>
            );
          })}
        </svg>
      )}
    </ChartCard>
  );
}

/* deep dive under a band (Rosie 2026-12-03): closed by default; a small arrow opens the analysis right below the band */
function DeepToggle({ label, children }: { label: string; children?: ReactNode }) {
  const [open, setOpen] = useKeep(`deep:${label}`, false);
  if (!children) return null;
  return (
    <div className={`ld-deep${open ? ' open' : ''}`}>
      <button className="ld-deepbtn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="chev" aria-hidden>{open ? '▴' : '▾'}</span>{open ? `Hide the deep dive into ${label}` : `Click to deep dive into ${label}`}
      </button>
      {open && <div className="ld-deepbody">{children}</div>}
    </div>
  );
}

export function LeadershipBands({ rows, prev, inc, incPrev, hist, prevLabel, hasPrev, env, L, x, incFor, deep }: BP & { incFor?: (chart: string) => Row[]; deep?: { time?: ReactNode; money?: ReactNode; safe?: ReactNode } }) {
  const period = prevLabel.replace(/^Prev\.\s*/, '');
  const delta = (v: number, pv: number, rate: boolean, better: 'higher' | 'lower', n?: number, pn?: number, f?: (v: number) => string): ReactNode => {
    if (!hasPrev || !Number.isFinite(pv) || !pv) return <span>No earlier data to compare</span>;
    if (n !== undefined && pn !== undefined && Math.min(n, pn) < MIN_N) return <span title={`Fewer than ${MIN_N} cases in one of the periods (${period})`}>Too few cases to compare</span>;
    const ch = changeOf(v, pv, rate);
    const cls = ch.flat ? 'n' : (better === 'higher' ? ch.d > 0 : ch.d < 0) ? 'u' : 'd';
    return <span><b className={`dtxt ${cls}`}>{ch.text}</b>{` vs ${period} (${f ? f(pv) : ''})`}</span>;
  };
  const months = monthsWhole(rows, env), incMonths = monthsWhole(inc, env);
  const k = kpi(rows), kp = kpi(prev);
  const spend = (rs: Row[]) => extAlarm(rs).reduce((a, r) => a + cost(r), 0);
  const sp = spend(rows), spp = spend(prev);
  const extM = measured(extAlarm(rows)), extLate = extM.filter((r) => !(r.m['KPI Met'] ?? 0)).length;
  const isInc = (r: Row) => isIncident(r), byAlarm = (r: Row) => (r.m['Alarm Record'] ?? 0) > 0;
  const ci = inc.filter(isInc), cp = incPrev.filter(isInc);
  const det = ratio(ci.filter(byAlarm).length, ci.length), detp = ratio(cp.filter(byAlarm).length, cp.length);
  const areaDet = AREAS.map((a) => { const rs = ci.filter((r) => r.d['Operating Area'] === a); return { a, n: rs.length, v: ratio(rs.filter(byAlarm).length, rs.length) }; })
    .filter((o) => o.n >= MINN).sort((u, v) => u.v - v.v);
  const incCh = hasPrev && cp.length ? changeOf(ci.length, cp.length, false) : null;
  /* incidents not reached in time (Rosie 2026-12-06): an alarm raised the incident and the patrol arrived after the
     site's target (KPI not met), or a trespass alarm got no patrol at all */
  const lateInc = (rs: Row[]) => rs.filter((r) => byAlarm(r) && (r.m['Alarm Dispatch'] ?? 0) > 0 && (r.m['KPI Measured'] ?? 0) > 0 && !(r.m['KPI Met'] ?? 0));
  const tresNo = (rs: Row[]) => rs.filter((r) => byAlarm(r) && !((r.m['Alarm Dispatch'] ?? 0) > 0) && (r.d['Contributing Cause'] ?? '').trim() === 'Trespass - Unauthorised Entry');
  const miss = { late: lateInc(ci).length, tres: tresNo(ci).length, alarmInc: ci.filter(byAlarm).length, prev: lateInc(cp).length + tresNo(cp).length };
  const ms = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();
  const long = ms.length > 12;
  const g = byMonth(hist);
  const ly = long ? [] : ms.map((m) => shiftYm(m, -12)).flatMap((m) => g.get(m) ?? []);
  /* widths: band padding and gaps; row 1 splits its space between two charts */
  const inner = L.innerW - BAND_PAD * 2, chartH = BAND_H - BAND_PAD * 2 - 28 - 43;
  const r1 = inner - CARD_W - BAND_GAP * 2, r1a = Math.round(r1 * 0.56), r1b = r1 - r1a;
  const r2 = inner - CARD_W - BAND_GAP;
  const r3 = inner - CARD_W - BAND_GAP * 2, r3a = Math.round(r3 * 0.5), r3b = r3 - r3a;
  return (
    <div id="ldbands">
{/* order and headers (Rosie 2026-12-06): money, response KPI, site safety */}
      <h2 className="ldsec">External patrol spend on alarm response</h2>
      <section className="ldband" aria-label="Money spent">
        <BandCard q="External patrol spend" value={fmt('money', sp)} target="ex GST"
                  delta={delta(sp, spp, false, 'lower', undefined, undefined, (v) => fmt('money', v))}
                  spark={months.map((rs) => spend(rs))} base={null}
                  driver={extM.length ? <><b>{pct(ratio(extLate, extM.length), 0)}</b>{' of external dispatches missed the KPI'}</> : 'No external dispatches with a KPI result'}
                  tip="Invoiced cost of Patis and Ozy for alarm response, ex GST." />
        <ProviderOutcome rows={x ? x.rowsFor('ld-prov') : rows} prev={prev} hasPrev={hasPrev} period={period} w={r2} h={chartH + NOSUB + 6} x={x} />
      </section>
      <DeepToggle label="external spend">{deep?.money}</DeepToggle>
      <h2 className="ldsec">Alarm response time against KPI</h2>
      <section className="ldband" aria-label="Are we responding on time?">
        <BandCard q="KPI met" value={k.n ? pct(k.rate) : '–'}
                  pill={k.n >= MINN ? { ok: k.rate >= KPI_TARGET } : null} target="Target 80%"
                  delta={delta(k.rate, kp.rate, true, 'higher', k.n, kp.n, (v) => pct(v))}
                  spark={months.map((rs) => kpi(rs).rate).filter(Number.isFinite)} base={KPI_TARGET}
                  tip="KPI met: share of patrol dispatches on site within the site's allowed response time (dispatch to on site + 5 min). Target 80%." />
        <KpiOverTime rows={rows} env={env} w={r1a} h={chartH + NOSUB} />
        <AreaKpi rows={x ? x.rowsFor('ld-akpi') : rows} ly={ly} long={long} w={r1b} h={chartH} x={x} />
      </section>
      <DeepToggle label="response times">{deep?.time}</DeepToggle>
      <h2 className="ldsec">Security incidents and site safety</h2>
      <section className="ldband" aria-label="Are we keeping sites safe?">
        {/* order (Rosie 2026-12-06): total incidents, detection rate, not reached in time, how found */}
        <BandCard q="Incidents" value={vi(ci.length)} w={TOT_W}
                  delta={delta(ci.length, cp.length, false, 'lower', undefined, undefined, (v) => vi(v))}
                  spark={incMonths.map((rs) => rs.filter(isInc).length)} base={null}
                  driver={ci.length ? <><b>{vi(ci.filter((r) => SECURITY_CAUSES.includes((r.d['Contributing Cause'] ?? '').trim())).length)}</b>{' security · '}<b>{vi(ci.filter((r) => UNSECURED_CAUSES.includes((r.d['Contributing Cause'] ?? '').trim())).length)}</b>{' site left unsecured'}</> : 'No incidents in the period'}
                  tip="Incidents whose cause is a security event (trespass, vandalism, suspicious activity, theft) or a site left unsecured (door, gate or vehicle left open)." />
        <BandCard q="Alarm detection rate" value={ci.length ? pct(det) : '–'} w={DET_W}
                  delta={delta(det, detp, true, 'higher', ci.length, cp.length, (v) => pct(v))}
                  spark={incMonths.map((rs) => { const i2 = rs.filter(isInc); return ratio(i2.filter(byAlarm).length, i2.length); }).filter(Number.isFinite)} base={null}
                  driver={areaDet.length >= 2 ? <>{areaDet[0].a} lowest <b style={{ color: 'var(--bad)' }}>{pct(areaDet[0].v, 0)}</b></> : undefined}
                  tip="Share of incidents first raised by an alarm. The rest were found on routine patrol or reported another way." />
        <MissedCard {...miss} delta={delta(miss.late + miss.tres, miss.prev, false, 'lower', undefined, undefined, (v) => vi(v))} />
        <FoundBy inc={incFor ? incFor('ld-found') : inc} incPrev={incPrev} hasPrev={hasPrev} period={period} w={inner - TOT_W - DET_W - MISS_W - BAND_GAP * 3} h={chartH + NOSUB + 6} x={x} />
      </section>
      <DeepToggle label="site safety">{deep?.safe}</DeepToggle>
    </div>
  );
}
