'use client';
/* Deep dive (Rosie 2026-12-02, after the presentation feedback "still surface level"): pick one area x provider group
   and answer, in order: is the problem recent or long-standing, where is it concentrated, why (is the site target
   reachable at the usual response time), and when. The page scrolls; every number is counted live for the group and
   the selected period. Measures: KPI met, late arrivals (KPI Measured = 1, KPI Met = 0), response time, site target. */
import { useMemo, type ReactNode } from 'react';
import { useKeep } from '@/lib/keep';
import { DayNight } from '../charts/DayNight';
import { pct, vi } from '@/lib/format';
import type { Layout } from '@/lib/tokens';
import { siteName } from '@/lib/sites';
import type { Row } from '@/lib/types';
import { xfDim, type XCtx } from '@/lib/crossfilter';
import { ChartCard } from '../ChartCard';
import { TrendChart } from '../charts/TrendChart';

const sum = (rs: Row[], c: string) => rs.reduce((a, r) => a + (r.m[c] ?? 0), 0);
const ratio = (n: number, d: number) => (d ? n / d : NaN);
const meas = (rs: Row[]) => rs.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0 && (r.m['KPI Measured'] ?? 0) > 0);
const kpi = (rs: Row[]) => { const m = meas(rs); return { rate: ratio(sum(m, 'KPI Met'), m.length), n: m.length, late: m.length - sum(m, 'KPI Met') }; };
const median = (v: number[]) => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); if (!s.length) return NaN; const k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monLabel = (ym: string) => `${MON3[+ym.slice(5, 7) - 1]} ${ym.slice(2, 4)}`;
const shiftYm = (ym: string, n: number) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
const PROVS = ['Internal', 'Patis', 'Ozy'], AREAS = ['North', 'East', 'South', 'West'];
const PCOL: Record<string, string> = { Internal: '#2F6FDB', Patis: '#E8590C', Ozy: '#2B9348' };
const ACOL: Record<string, string> = { North: '#2F6FDB', East: '#E8590C', South: '#2B9348', West: '#8E44AD' };
const MINN = 20, BAND = 0.05; // 5 pts = a real change for this view
const LATE_MIN = 5; // sites shown in the Where table (Rosie 2026-12-02)
const SITE_MIN = 5; // results a site needs before its usual response time is trusted
const SHIFT_MIN = 2; // results a shift needs at a site before its usual response time is shown and compared
/* usual response time and target, separately for day and night jobs (Rosie 2026-12-02: a 90 day / 45 night site must be
   compared shift by shift, not with one median across both) */
type ShiftTrav = { s: 'Day' | 'Night'; n: number; trav: number; tm: number; over: boolean };
const byShift = (rs: Row[], minN: number): ShiftTrav[] => (['Day', 'Night'] as const).map((s) => {
  const x = rs.filter((r) => r.d['Shift'] === s), trav = median(x.map((r) => r.m['Response (min)'] ?? NaN)), tm = median(x.map((r) => r.m['Response KPI'] ?? NaN));
  return { s, n: x.length, trav, tm, over: x.length >= minN && Number.isFinite(trav) && Number.isFinite(tm) && trav > tm };
}).filter((o) => o.n > 0);
const tShort = (t: string) => (t || '').replace(/^(\d+) day \/ (\d+) night$/, '$1D/$2N').replace(/^(\d+) all day$/, '$1 min'); // "90 day / 45 night" -> "90D/45N"
const targetMin = (t: string) => { const m = /^(\d+)/.exec(t || ''); return m ? +m[1] : NaN; }; // "90 day / 45 night" -> 90 (day), "60 all day" -> 60

/* time slider inside a chart (Rosie 2026-12-03): two handles pick the first and last month shown; local to the chart */
export function MonthRange({ months, lo, hi, onChange }: { months: string[]; lo: number; hi: number; onChange: (lo: number, hi: number) => void }) {
  const n = months.length;
  if (n < 2) return null;
  const pc = (i: number) => (i / (n - 1)) * 100;
  return (
    <div className="mrange">
      <span>{monLabel(months[lo])}</span>
      <div className="mr-track">
        <i style={{ left: `${pc(lo)}%`, width: `${pc(hi) - pc(lo)}%` }} />
        <input type="range" min={0} max={n - 1} value={lo} aria-label="First month" onChange={(e) => onChange(Math.min(+e.target.value, hi), hi)} />
        <input type="range" min={0} max={n - 1} value={hi} aria-label="Last month" onChange={(e) => onChange(lo, Math.max(+e.target.value, lo))} />
      </div>
      <span>{monLabel(months[hi])}</span>
    </div>
  );
}

function Card3({ tone, label, head }: { tone: 'bad' | 'ok' | 'n'; label: string; head: ReactNode }) {
  return <div className={`card dd-diag ${tone}`}><div className="dd-lab">{label}</div><div className="dd-dh">{head}</div></div>;
}
function Diag({ tone, head, body }: { tone: 'bad' | 'ok' | 'n'; head: ReactNode; body: string }) {
  return <div className={`card dd-diag ${tone}`}><div className="dd-dh">{head}</div><div className="dd-db">{body}</div></div>;
}

export function DeepDivePage({ rows, hist, histAll, periodMonths, groupRows, histFor, L, x }: { rows: Row[]; hist: Row[]; histAll?: Row[]; periodMonths?: string[]; groupRows?: Row[]; histFor?: (chart: string) => Row[]; L: Layout; x?: XCtx }) {
  /* groups with enough KPI results in the period, weakest first */
  /* the group list ignores clicks inside the deep dive, so a click on a site or an hour never empties the list */
  const gRows = groupRows ?? rows;
  const groups = useMemo(() => AREAS.flatMap((a) => PROVS.map((p) => ({ a, p, k: kpi(gRows.filter((r) => r.d['Operating Area'] === a && r.d['Provider'] === p)) })))
    .filter((g) => g.k.n >= MINN).sort((u, v) => u.k.rate - v.k.rate), [gRows]);
  const [pick, setPickS] = useKeep<{ a: string; p: string } | null>('dd-pick', null); // '' = all (Rosie 2026-12-03)
  /* trend filters (Rosie 2026-12-02): one provider, one or more operating areas; default Patis in all four areas */
  const [tProvs, setTProvs] = useKeep<string[]>('dd-tprovs', PROVS); // provider chart picks; the area chart follows (Rosie 2026-12-03)
  const [tAreas, setTAreas] = useKeep<string[]>('dd-tareas', AREAS);
  const [pRange, setPRange] = useKeep<[string, string] | null>('dd-prange', null); // provider chart: first and last month shown
  const [aRange, setARange] = useKeep<[string, string] | null>('dd-arange', null); // area chart
  /* provider and area picked separately; either can be left on "All" (Rosie 2026-12-03). Starts on the weakest group. */
  const sel = pick ?? (groups[0] ? { a: groups[0].a, p: groups[0].p } : { a: '', p: '' });
  const { a, p } = sel;
  const GL = `${a || 'All areas'} × ${p || 'all providers'}`;
  const pickProv = (pv: string) => { clearDd(); setPickS({ a, p: pv }); setTProvs(pv ? [pv] : PROVS); setTAreas(AREAS); };
  const pickArea = (ar: string) => { clearDd(); setPickS({ a: ar, p }); setTAreas(AREAS); };
  const inGroup = (r: Row) => (!a || r.d['Operating Area'] === a) && (!p || r.d['Provider'] === p);
  /* a note when the pick has no or few dispatches, e.g. Ozy outside South */
  const areasOf = (pv: string) => AREAS.filter((ar) => gRows.some((r) => r.d['Provider'] === pv && r.d['Operating Area'] === ar && (r.m['Alarm Dispatch'] ?? 0) > 0));
  const nPick = kpi(rows.filter(inGroup)).n;
  const pickNote = !nPick ? `${p || 'No provider'} has no dispatches${a ? ` in ${a}` : ''} in this period${p && areasOf(p).length ? ` · ${p} only covers ${areasOf(p).join(', ')}` : ''}`
    : nPick < MINN ? `Only ${vi(nPick)} dispatches with a KPI result: read the numbers with care${p && a && areasOf(p).length && !areasOf(p).includes(a) ? ` · ${p} only covers ${areasOf(p).join(', ')}` : ''}` : '';
  /* cross-filter (Rosie 2026-12-03): each chart reads the rows without its own click; a click on a site, target, hour
     or shift also carries this group (area and provider) so the rest of the dashboard shows the same slice */
  const R = (c: string) => (x ? x.rowsFor(c) : rows);
  const gc: [string, string][] = [...(a ? [['Operating Area', a] as [string, string]] : []), ...(p ? [['Provider', p] as [string, string]] : [])];
  const click = (chart: string, id: string, label: string, conds: [string, string][], withGroup = true) =>
    x ? () => x.toggle({ chart, id, label, conds: withGroup ? [...conds, ...gc] : conds }) : undefined;
  const dim = (chart: string, id: string) => xfDim(x, chart).row(id);
  const clearDd = () => { for (const sl of x?.xf ?? []) if (sl.chart.startsWith('dd-')) x?.toggle(sl); };
  const g = meas(rows.filter(inGroup));
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();
  const byM = new Map<string, Row[]>(); for (const r of hist) { const k = r.date.slice(0, 7); const l = byM.get(k); if (l) l.push(r); else byM.set(k, [r]); }
  const at = (ms: string[]) => ms.flatMap((m) => byM.get(m) ?? []);

  /* 1 · recent or long-standing */
  const recentM = months.slice(-3), beforeM = months.slice(0, -3);
  const kr = kpi(at(recentM).filter(inGroup)), kb = kpi(at(beforeM).filter(inGroup)), kl = kpi(at(months.map((m) => shiftYm(m, -12))).filter(inGroup));
  const kAll = kpi(rows.filter(inGroup));
  const recentDrop = kr.n >= 10 && kb.n >= MINN && kr.rate < kb.rate - BAND;
  const recentRise = kr.n >= 10 && kb.n >= MINN && kr.rate > kb.rate + BAND;
  const vsLy = kl.n >= MINN ? kAll.rate - kl.rate : NaN;
  const d1 = recentDrop ? { tone: 'bad' as const, head: <>Recent drop: last 3 months <b>{pct(kr.rate, 0)}</b> vs <b>{pct(kb.rate, 0)}</b> before</>, body: 'Something changed lately: check what happened in these months (staffing, contract, sites added).' }
    : recentRise ? { tone: 'ok' as const, head: <>Improving: last 3 months <b>{pct(kr.rate, 0)}</b> vs <b>{pct(kb.rate, 0)}</b> before</>, body: 'Recent months are better; keep watching that it holds.' }
    : { tone: 'n' as const, head: <>Long-standing: about <b>{pct(kAll.rate, 0)}</b> through the period{Number.isFinite(vsLy) ? <>, <b>{pct(kl.rate, 0)}</b> last year</> : null}</>, body: 'No recent change: the cause sits in how this group is set up, not in a one-off event.' };

  /* 2 · where: late arrivals by site */
  const siteRowsOf = (src: Row[]) => { const gg = meas(src.filter(inGroup));
  const sites = new Map<string, Row[]>(); for (const r of gg) { const k = r.d['LOC #']; const l = sites.get(k); if (l) l.push(r); else sites.set(k, [r]); }
  return [...sites.entries()].map(([loc, rs]) => {
    const tgt = rs[0].d['Site Response Target'], split = /day \//.test(tgt);
    const sh = rs.length >= SITE_MIN ? byShift(rs, SHIFT_MIN) : [];
    /* how late: average minutes past target over the late arrivals, by shift (Rosie 2026-12-02) */
    const lateBy = (['Day', 'Night'] as const).map((s) => { const v = rs.filter((r) => r.d['Shift'] === s && !(r.m['KPI Met'] ?? 0)).map((r) => r.m['Minutes Past Target'] ?? NaN).filter(Number.isFinite);
      return { s, n: v.length, avg: v.length ? v.reduce((a2, b2) => a2 + b2, 0) / v.length : NaN }; }).filter((o) => o.n > 0);
    return { loc, tgt, split, lateBy, n: rs.length, met: sum(rs, 'KPI Met'), late: rs.length - sum(rs, 'KPI Met'), trav: median(rs.map((r) => r.m['Response (min)'] ?? NaN)), sh, unreach: sh.some((o) => o.over) };
  }).sort((u, v) => v.late - u.late || v.n - u.n); };
  const siteRows = siteRowsOf(rows), siteRowsC = siteRowsOf(R('dd-site'));
  const lateAll = siteRows.reduce((s, o) => s + o.late, 0);
  const top5 = siteRows.slice(0, 5).reduce((s, o) => s + o.late, 0);
  const d2 = lateAll ? { tone: (ratio(top5, lateAll) >= 0.5 ? 'bad' : 'n') as 'bad' | 'n', head: <><b>5</b> of {vi(siteRows.length)} sites cause <b>{pct(ratio(top5, lateAll), 0)}</b> of late arrivals</>, body: ratio(top5, lateAll) >= 0.5 ? 'Concentrated: fixing a handful of sites moves the whole group.' : 'Spread across many sites: look for a group-wide cause.' }
    : { tone: 'ok' as const, head: <>No late arrivals</>, body: 'Every dispatch with a KPI result was on time.' };

  /* 3 · why: is the target reachable at the usual response time? */
  /* a late job counts as out of reach when its site (5+ results) has a usual response time for that same shift (2+ results)
     longer than the job's own target (response time already includes the time to dispatch, as the KPI does) */
  const siteTrav = new Map<string, number>(siteRows.flatMap((o) => o.sh.filter((x) => x.n >= SHIFT_MIN).map((x) => [`${o.loc}|${x.s}`, x.trav] as [string, number])));
  const lateUnreach = g.filter((r) => !(r.m['KPI Met'] ?? 0) && (siteTrav.get(`${r.d['LOC #']}|${r.d['Shift']}`) ?? NaN) > (r.m['Response KPI'] ?? Infinity)).length;
  const d3 = lateAll ? { tone: (ratio(lateUnreach, lateAll) >= 0.3 ? 'bad' : 'n') as 'bad' | 'n', head: <><b>{pct(ratio(lateUnreach, lateAll), 0)}</b> of late arrivals are at sites the patrol cannot reach in time</>, body: `${vi(lateUnreach)} of ${vi(lateAll)} late arrivals are at sites (5+ results) where the usual response time in that shift is longer than the shift's target. That part is about the target or where the patrol is based, not effort.` }
    : { tone: 'ok' as const, head: <>Targets reachable</>, body: 'No late arrivals to explain.' };

  /* trend lines: the chosen provider in each chosen operating area, rolling 3 months, against the 80% target */
  const rate = (rs: Row[]) => { const k = kpi(rs); return k.n >= 5 ? k.rate : NaN; };
  const histT = histFor ? histFor('dd-trend') : hist;
  const byMT = new Map<string, Row[]>(); for (const r of histT) { const k = r.date.slice(0, 7); const l = byMT.get(k); if (l) l.push(r); else byMT.set(k, [r]); }
  const monthsT = [...new Set(R('dd-trend').map((r) => r.date.slice(0, 7)))].sort();
  const monthly = (by: Map<string, Row[]>, m: string, f: (r: Row) => boolean) => rate((by.get(m) ?? []).filter(f));
  /* areas: too few results per month for one provider in one area, so each point is the month and the two before it */
  /* tooltip text for a missing point: no dispatches at all, or too few with a KPI result */
  const gapOf = (rs: Row[], f: (r: Row) => boolean) => { const d = rs.filter((r) => f(r) && (r.m['Alarm Dispatch'] ?? 0) > 0); const n = kpi(d).n;
    return !d.length ? 'no dispatches' : n >= 5 ? '' : `${vi(d.length)} dispatches, ${vi(n)} with a KPI result (needs 5)`; };
  const roll3 = (m: string, f: (r: Row) => boolean) => rate([0, 1, 2].flatMap((i) => byMT.get(shiftYm(m, -i)) ?? []).filter(f));
  /* slider window: every month with data; starts on the selected period */
  const win = (all: string[], rg: [string, string] | null) => {
    if (!all.length) return { lo: 0, hi: 0, ms: [] as string[] };
    const fi = (m: string, d: number) => { const i = all.indexOf(m); return i < 0 ? d : i; };
    const pm = periodMonths?.length ? periodMonths : monthsT;
    const lo = rg ? fi(rg[0], 0) : fi(pm[0] ?? all[0], 0), hi = rg ? fi(rg[1], all.length - 1) : fi(pm[pm.length - 1] ?? all[all.length - 1], all.length - 1);
    return { lo, hi: Math.max(lo, hi), ms: all.slice(lo, Math.max(lo, hi) + 1) };
  };
  const allA = [...byMT.keys()].sort(), wa = win(allA, aRange);
  /* provider chart: every provider, all areas; no cross-filter in or out (Rosie 2026-12-03) */
  const histP = histAll ?? hist;
  const byMP = new Map<string, Row[]>(); for (const r of histP) { const k = r.date.slice(0, 7); const l = byMP.get(k); if (l) l.push(r); else byMP.set(k, [r]); }
  const allP = [...byMP.keys()].sort(), wp = win(allP, pRange);
  const pSeries = [
    { name: 'Target 80%', color: 'var(--bad)', width: 1.4, dash: '5 4', dots: false, values: wp.ms.map(() => 0.8) },
    ...PROVS.filter((pv) => tProvs.includes(pv)).map((pv) => ({ name: pv, color: PCOL[pv], width: 2.4, values: wp.ms.map((m) => monthly(byMP, m, (r) => r.d['Provider'] === pv)), gaps: wp.ms.map((m) => gapOf(byMP.get(m) ?? [], (r) => r.d['Provider'] === pv)) })),
  ];
  const W = L.innerW, half = Math.floor((W - 14) / 2);
  const series = [
    { name: 'Target 80%', color: 'var(--bad)', width: 1.4, dash: '5 4', dots: false, values: wa.ms.map(() => 0.8) },
    ...AREAS.filter((ar) => tAreas.includes(ar)).map((ar) => ({ name: ar, color: ACOL[ar], width: !!a && ar === a && (!p || tProvs.includes(p)) ? 3.6 : 2,
      values: wa.ms.map((m) => roll3(m, (r) => r.d['Operating Area'] === ar && tProvs.includes(r.d['Provider']))),
      gaps: wa.ms.map((m) => gapOf([0, 1, 2].flatMap((i) => byMT.get(shiftYm(m, -i)) ?? []), (r) => r.d['Operating Area'] === ar && tProvs.includes(r.d['Provider']))) })),
  ];
  const togProv = (pv: string) => setTProvs((cur) => (cur.includes(pv) ? (cur.length > 1 ? cur.filter((z) => z !== pv) : cur) : [...cur, pv]));
  const togArea = (ar: string) => setTAreas((cur) => (cur.includes(ar) ? (cur.length > 1 ? cur.filter((x) => x !== ar) : cur) : [...cur, ar]));

  /* by site target band */
  const bandsOf = (src: Row[]) => { const gg = meas(src.filter(inGroup)); return [...new Set(gg.map((r) => r.d['Site Response Target']))].map((t) => {
    const rs = gg.filter((r) => r.d['Site Response Target'] === t);
    return { t, n: rs.length, rate: ratio(sum(rs, 'KPI Met'), rs.length), late: rs.length - sum(rs, 'KPI Met'), trav: median(rs.map((r) => r.m['Response (min)'] ?? NaN)), tm: targetMin(t), sh: byShift(rs, MINN) };
  }).sort((u, v) => v.n - u.n); }; // most dispatches first (Rosie 2026-12-03)
  const bands = bandsOf(rows), bandsC = bandsOf(R('dd-band'));

  /* when: late arrivals by hour; day vs night */
  const hoursOf = (src: Row[]) => { const lr = meas(src.filter(inGroup)).filter((r) => !(r.m['KPI Met'] ?? 0)); return Array.from({ length: 24 }, (_, h) => lr.filter((r) => (r.m['Hour'] ?? -1) === h).length); };
  const hours = hoursOf(rows), hPeak = hours.indexOf(Math.max(...hours));
  const hoursC = hoursOf(R('dd-hour')), hMax = Math.max(1, ...hoursC), hPeakC = hoursC.indexOf(Math.max(...hoursC)), lateC = hoursC.reduce((s2, v) => s2 + v, 0);
  const hl = (h: number) => (h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`);
  const shiftOf = (src: Row[]) => ['Day', 'Night'].map((s) => ({ s, ...kpi(src.filter((r) => inGroup(r) && r.d['Shift'] === s)) }));
  const busyOf = (src: Row[]) => { const aj = src.filter((r) => inGroup(r) && (r.m['Alarm Dispatch'] ?? 0) > 0); return { n: aj.length, share: p && p !== 'Internal' ? ratio(aj.filter((r) => (r.m['Internal Busy At Start'] ?? 0) > 0).length, aj.length) : NaN }; };
  const shiftK = shiftOf(rows), busyShare = busyOf(rows).share;
  const shiftC = shiftOf(R('dd-shift')), busyC = busyOf(R('dd-shift'));

  /* summary (Rosie 2026-12-02): one row per question, every number counted live from the sections above */
  const gapPts = (0.8 - kAll.rate) * 100, wb = bands[0], topSite = siteRows[0];
  const dN = shiftK.find((o) => o.s === 'Day')!, nN = shiftK.find((o) => o.s === 'Night')!;
  const summary: { q: string; f: ReactNode; so: string; tone: 'bad' | 'ok' | 'n' }[] = [
    { q: 'KPI', tone: kAll.rate >= 0.8 ? 'ok' : 'bad',
      f: <><b>{pct(kAll.rate, 0)}</b> KPI met on {vi(kAll.n)} dispatches{kAll.rate < 0.8 ? <>, <b>{vi(gapPts, 0)} pts</b> below the 80% target</> : ', at or above the 80% target'}</>,
      so: kAll.rate < 0.8 ? `${a} × ${p} needs action` : 'On target; keep watching' },
    { q: 'Recent or long-standing', tone: d1.tone,
      f: recentDrop || recentRise ? <>Last 3 months <b>{pct(kr.rate, 0)}</b> vs <b>{pct(kb.rate, 0)}</b> before</> : <>About <b>{pct(kAll.rate, 0)}</b> all period{Number.isFinite(vsLy) ? <>, <b>{pct(kl.rate, 0)}</b> last year</> : null}</>,
      so: recentDrop ? 'Look for what changed lately' : recentRise ? 'Improving; check it holds' : 'Built into how the group is set up, not a one-off' },
    ...(lateAll ? [
      { q: 'Where', tone: d2.tone,
        f: <>Top 5 of {vi(siteRows.length)} sites hold <b>{pct(ratio(top5, lateAll), 0)}</b> of {vi(lateAll)} late arrivals; most at <b>{siteName(topSite.loc)}</b> ({vi(topSite.late)})</>,
        so: ratio(top5, lateAll) >= 0.5 ? 'Fix a handful of sites first' : 'Spread out: look for a group-wide cause' },
      { q: 'Why', tone: d3.tone,
        f: <><b>{pct(ratio(lateUnreach, lateAll), 0)}</b> of late arrivals are at sites where the usual response time is longer than the target{wb ? <>; worst band <b>{wb.t.replace(' all day', ' min')}</b> at {pct(wb.rate, 0)}</> : null}</>,
        so: ratio(lateUnreach, lateAll) >= 0.3 ? 'Review site targets or where the patrol is based' : 'Mostly reachable: look at dispatch and effort' },
      { q: 'When', tone: 'n' as const,
        f: <>Peak at <b>{hl(hPeak)}</b> ({vi(hours[hPeak])} late) · day <b>{dN.n ? pct(dN.rate, 0) : '–'}</b>, night <b>{nN.n ? pct(nN.rate, 0) : '–'}</b></>,
        so: dN.n >= MINN && nN.n >= MINN && Math.abs(dN.rate - nN.rate) >= 0.1 ? `${dN.rate < nN.rate ? 'Day' : 'Night'} is weaker: check cover in that shift` : 'No large day / night gap' },
    ] : []),
    ...(p !== 'Internal' && Number.isFinite(busyShare) ? [
      { q: `Why ${p} was sent`, tone: 'n' as const,
        f: <><b>{pct(busyShare, 0)}</b> of {p} jobs started with every internal car busy</>,
        so: busyShare < 0.5 ? 'Mostly a dispatch choice, not internal cars being busy' : 'Mostly overflow when internal cars are busy' },
    ] : []),
  ];

  const HW = W - 14 - half - 32, HH = 220, hb = (HW - 30) / 24;
  return (
    <div id="dd">
      <div className="dd-top">
        <div>
          <h2 className="dd-title">{`Deep dive: ${GL}`}</h2>
          <p className="dd-sub">{`KPI met ${pct(kAll.rate, 0)} on ${vi(kAll.n)} dispatches with a KPI result · ${vi(lateAll)} late arrivals in the selected period`}</p>
        </div>
        <div className="dd-pick">
          <label><span>Provider</span><span className="mgsel"><select value={p} onChange={(e) => pickProv(e.target.value)}>
            <option value="">All providers</option>{PROVS.map((pv) => <option key={pv} value={pv}>{pv}</option>)}
          </select></span></label>
          <label><span>Operating area</span><span className="mgsel"><select value={a} onChange={(e) => pickArea(e.target.value)}>
            <option value="">All areas</option>{AREAS.map((ar) => <option key={ar} value={ar}>{ar}</option>)}
          </select></span></label>
          {pickNote && <p className="dd-picknote">{pickNote}</p>}
        </div>
      </div>

      <div className="dd-diags">
        <Card3 label="KPI met" tone={kAll.rate >= 0.8 ? 'ok' : 'bad'}
               head={<><b>{pct(kAll.rate, 0)}</b>{Number.isFinite(vsLy) ? <>{' · '}<b className={`dtxt ${Math.abs(vsLy) < 0.01 ? 'n' : vsLy > 0 ? 'u' : 'd'}`}>{Math.abs(vsLy) < 0.01 ? 'no change' : `${vsLy > 0 ? '▲' : '▼'} ${vi(Math.abs(vsLy) * 100, 0)} pts`}</b>{` vs the same months last year (${pct(kl.rate, 0)})`}</> : ' · too few results last year to compare'}</>} />
        <Card3 label="Sites" tone={d2.tone}
               head={lateAll ? <><b>5</b> of {vi(siteRows.length)} sites cause <b>{pct(ratio(top5, lateAll), 0)}</b> of late arrivals</> : <>No late arrivals</>} />
        <Card3 label="Sites slower than their target" tone={d3.tone}
               head={lateAll ? (lateUnreach ? <><b>{vi(lateUnreach)}</b> of {vi(lateAll)} late arrivals (<b>{pct(ratio(lateUnreach, lateAll), 0)}</b>) were at sites where the usual response time is longer than the target</>
                 : <>None of the {vi(lateAll)} late arrivals were at sites where the usual response time is longer than the target</>) : <>No late arrivals</>} />
      </div>

      <ChartCard width={W} title="3 · Who? KPI met by provider"
                 legend={<div className="lgd">{PROVS.map((pv) => <label key={pv} className="li mgchk"><input type="checkbox" checked={tProvs.includes(pv)} onChange={() => togProv(pv)} style={{ accentColor: PCOL[pv] }} /><i style={{ background: PCOL[pv] }} />{pv}</label>)}
                   <span className="li"><i style={{ background: 'transparent', borderTop: '2px dashed var(--bad)', height: 0 }} />Target 80%</span></div>}>
        <div className="plot"><TrendChart w={W - 28} h={240} labels={wp.ms.map(monLabel)} series={pSeries} fmt={(v) => pct(v, 0)} yMax={1} /></div>
        <MonthRange months={allP} lo={wp.lo} hi={wp.hi} onChange={(lo, hi) => setPRange([allP[lo], allP[hi]])} />
      </ChartCard>

      <ChartCard width={W} title={`4 · Where? KPI met by operating area · ${tProvs.length === PROVS.length ? 'all providers' : tProvs.join(' + ')}`}
                 legend={<div className="lgd">
                   {AREAS.map((ar) => <label key={ar} className="li mgchk"><input type="checkbox" checked={tAreas.includes(ar)} onChange={() => togArea(ar)} style={{ accentColor: ACOL[ar] }} /><i style={{ background: ACOL[ar] }} />{ar}</label>)}
                   <span className="li"><i style={{ background: 'transparent', borderTop: '2px dashed var(--bad)', height: 0 }} />Target 80%</span>
                 </div>}>
        <div className="plot"><TrendChart w={W - 28} h={240} labels={wa.ms.map(monLabel)} series={series} fmt={(v) => pct(v, 0)} yMax={1}
          onPick={x ? (i) => { const m = wa.ms[i]; if (m) x.toggle({ chart: 'dd-trend', id: m, label: monLabel(m), conds: [['Month', m]] }); } : undefined} /></div>
        <MonthRange months={allA} lo={wa.lo} hi={wa.hi} onChange={(lo, hi) => setARange([allA[lo], allA[hi]])} />
      </ChartCard>

      <div className="dd-row">
        <ChartCard width={half} title="5 · Where? Sites with the most late arrivals">
          <table className="dd-tab">
            <thead><tr><th>Site</th><th>Target</th><th className="r" title="Dispatches with a KPI result">Dispatched</th><th className="r" title="Dispatches that missed the KPI">Late</th><th className="r" title="All dispatches with a KPI result: the typical minutes from alarm to arrival (median), D = day, N = night">Response time (median)</th><th className="r" title="Late arrivals only: on average, how many minutes after the target the patrol arrived, D = day, N = night">Avg time past target</th></tr></thead>
            <tbody>
              {siteRowsC.filter((o) => o.late >= LATE_MIN).slice(0, 12).map((o) => (
                <tr key={o.loc} className={[o.unreach ? 'unreach' : '', x ? 'click' : '', dim('dd-site', o.loc) ? 'dim' : ''].join(' ')}
                    onClick={click('dd-site', o.loc, `${siteName(o.loc)} · ${GL}`, [['LOC #', o.loc]])} title={x ? 'Click to filter' : undefined}>
                  <td className="b">{`${siteName(o.loc)}`}</td><td>{(o.tgt || '').replace(' all day', ' min')}</td><td className="r">{vi(o.n)}</td>
                  <td className="r">{vi(o.late)}</td>
                  <td className="r">{o.n < SITE_MIN ? <span className="few" title={`Fewer than ${SITE_MIN} results: response time not judged`}>{`${vi(Math.round(o.trav))} min · few results`}</span>
                    : o.split ? o.sh.map((z, i) => <span key={z.s} className={z.over ? 'ov' : z.n < SHIFT_MIN ? 'few' : undefined} title={`${z.s}: ${vi(z.n)} results, median response time ${vi(Math.round(z.trav))} min vs ${vi(z.tm)} min target`}>{`${i ? ' · ' : ''}${z.s[0]} ${vi(Math.round(z.trav))}${i === o.sh.length - 1 ? ' min' : ''}`}</span>)
                    : <span className={o.unreach ? 'ov' : undefined}>{`${vi(Math.round(o.trav))} min`}</span>}</td>
                  <td className="r">{o.lateBy.map((z, i) => <span key={z.s} title={`${z.s}: ${vi(z.n)} late arrivals, on average ${vi(z.avg, 0)} min past target`}>{`${i ? ' · ' : ''}${z.s[0]} `}<b>{vi(z.avg, 0)}</b>{i === o.lateBy.length - 1 ? ' min' : ''}</span>)}</td>
                </tr>
              ))}
              {!siteRowsC.some((o) => o.late >= LATE_MIN) && <tr><td colSpan={6} className="few">{`No site has ${LATE_MIN} or more late arrivals in this period`}</td></tr>}
            </tbody>
          </table>
        </ChartCard>
        <ChartCard width={W - 14 - half} title="6 · When? KPI met, day vs night">
          <div className="dd-kv">
            {shiftC.map((o) => (
              <div key={o.s} className={`dd-k${x ? ' click' : ''}${dim('dd-shift', o.s) ? ' dim' : ''}`} title={x ? 'Click to filter' : undefined}
                   onClick={click('dd-shift', o.s, `${o.s} · ${GL}`, [['Shift', o.s]])}><span>{o.s === 'Day' ? 'Day 6am–6pm' : 'Night 6pm–6am'}</span><b style={{ color: o.n < MINN ? 'var(--ink3)' : o.rate >= 0.8 ? 'var(--ok)' : 'var(--bad)' }}>{o.n ? pct(o.rate, 0) : '–'}</b><em>{`${vi(o.n)} dispatches`}</em></div>
            ))}
          </div>
        </ChartCard>
      </div>

      <div className="dd-row">
        <ChartCard width={half} title="7 · Why? KPI met by site target">
          <div className="dd-bands">
            <div className="dd-bhead"><span>Site target · <em>median response time</em></span><span>On time and late</span><span>Dispatches</span></div>
            {bandsC.map((o) => {
              const split = /day \//.test(o.t), over = Number.isFinite(o.trav) && Number.isFinite(o.tm) && o.trav > o.tm;
              return (
                <div key={o.t} className={`dd-band${xfDim(x, 'dd-band').row(o.t) ? ' dim' : ''}`} title={x ? 'Click the target for the whole bar, a segment for on time or late' : undefined}>
                  {/* whole bar = dispatches with a KPI result at these sites; a segment adds on time or late (Rosie 2026-12-07) */}
                  <div className={`dd-bl${x ? ' click' : ''}`} onClick={click('dd-band', o.t, `${o.t.replace(' all day', ' min')} sites · ${GL}`, [['Site Response Target', o.t], ['KPI Measured', '1']])}><b>{o.t.replace(' all day', ' min')}</b>
                    <span className="dd-med">{split ? o.sh.map((z, i) => <span key={z.s}>{i ? ' · ' : ''}{`${z.s} `}<b>{`${vi(Math.round(z.trav))} min`}</b></span>)
                      : Number.isFinite(o.trav) ? <b>{`${vi(Math.round(o.trav))} min`}</b> : ''}</span></div>
                  <div className="dd-stk">
                    {/* late label = 100 minus the rounded on-time share, so the two always add to 100% (Rosie 2026-12-07) */}
                    <i className="on" onClick={click('dd-band', `${o.t}:on`, `${o.t.replace(' all day', ' min')} sites · on time · ${GL}`, [['Site Response Target', o.t], ['KPI Measured', '1'], ['KPI Met', '1']])}
                       style={{ width: `${o.rate * 100}%`, cursor: x ? 'pointer' : undefined, opacity: xfDim(x, 'dd-band').seg(o.t, 'on') && !xfDim(x, 'dd-band').row(o.t) ? 0.35 : 1 }}>{o.rate >= 0.12 ? `${Math.round(o.rate * 100)}% on time` : o.rate > 0.04 ? `${Math.round(o.rate * 100)}%` : ''}</i>
                    <i className="late" onClick={click('dd-band', `${o.t}:late`, `${o.t.replace(' all day', ' min')} sites · late · ${GL}`, [['Site Response Target', o.t], ['KPI Measured', '1'], ['KPI Met', '0']])}
                       style={{ width: `${(1 - o.rate) * 100}%`, cursor: x ? 'pointer' : undefined, opacity: xfDim(x, 'dd-band').seg(o.t, 'late') && !xfDim(x, 'dd-band').row(o.t) ? 0.35 : 1 }}>{1 - o.rate >= 0.12 ? `${100 - Math.round(o.rate * 100)}% late` : 1 - o.rate > 0.04 ? `${100 - Math.round(o.rate * 100)}%` : ''}</i>
                  </div>
                  <div className="dd-bn">{`${vi(o.n)} dispatches`}</div>
                </div>
              );
            })}
          </div>
        </ChartCard>
        <ChartCard width={W - 14 - half} title={`8 · When? Late arrivals by hour · peak at ${hl(hPeakC)}`} sub={`${vi(lateC)} late arrivals by the hour the alarm came in`}>
          <svg width={HW} height={HH}>
            <DayNight x0={24} hb={hb} h={HH - 20} />
            {hoursC.map((v, h) => {
              const bh = (v / hMax) * (HH - 52), x0 = 24 + h * hb;
              return (
                <g key={h} onClick={click('dd-hour', String(h), `${hl(h)} · ${GL}`, [['Hour', String(h)]])} style={{ cursor: x ? 'pointer' : undefined, opacity: dim('dd-hour', String(h)) ? 0.3 : 1 }}>
                  <title>{`${hl(h)}: ${v} late arrivals${x ? ' · click to filter' : ''}`}</title>
                  <rect x={x0} y={0} width={hb} height={HH - 20} style={{ fill: 'transparent' }} />
                  <rect x={x0 + 2} y={HH - 20 - bh} width={Math.max(1, hb - 4)} height={bh} rx={2} style={{ fill: h === hPeakC ? 'var(--bad)' : PCOL[p] ?? 'var(--series-1)', opacity: h === hPeakC ? 1 : 0.75 }} />
                  {v > 0 && <text x={x0 + hb / 2} y={HH - 24 - bh} fontSize={10} textAnchor="middle" style={{ fill: 'var(--ink2)' }}>{v}</text>}
                  {h % 3 === 0 && <text x={x0 + hb / 2} y={HH - 4} fontSize={10} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{hl(h)}</text>}
                </g>
              );
            })}
          </svg>
        </ChartCard>
      </div>

    </div>
  );
}
