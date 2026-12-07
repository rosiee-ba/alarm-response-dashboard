/* KPI band: five cards. Each card = label · value · change vs the previous period of the same length
   (named with its dates) · weekly sparkline. No targets: MW has not set official targets yet. */
import type { ReactNode } from 'react';
import { agg, byGrain, weekKey, weekStart } from '@/lib/aggregate';
import { CFG, metric } from '@/lib/config';
import { fmt, pct, vi } from '@/lib/format';
import type { IconName } from '@/lib/icons';
import type { Agg, Period, Row } from '@/lib/types';
import { Icon } from './Icon';
import { SparkLine } from './charts/SparkLine';

/* Sparklines use whole weeks only: a week cut by the period edge (e.g. a single Monday at the end) holds a few
   records, so its rate or median swings and reads as a fake drop. Falls back to all weeks if fewer than 2 are whole. */
function wholeWeeks<T>(items: [number, T][], from: string, a: number, b: number): [number, T][] {
  const whole = items.filter(([k]) => { const s = weekStart(k, from); return s >= a && s + 6 <= b; });
  return whole.length >= 2 ? whole : items;
}

/* Change rule (Rosie 2026-11-25): rates move in percentage points (pts), not %; anything smaller than the
   no-change band reads "no change" so leadership does not react to noise. Band: under 1 pt for rates,
   under 3% for counts, money and minutes. */
export const NOCHANGE = { pts: 0.01, rel: 0.03 } as const;
/* fewer than MIN_N cases on either side (incidents, KPI results) = too few to compare, same 20 as the matrix */
export const MIN_N = 20;
export function changeOf(v: number, pv: number, isRate: boolean, perDay?: { cur: number; prev: number }) {
  const d = isRate ? v - pv : perDay ? (v / perDay.cur - pv / perDay.prev) / (pv / perDay.prev) : (v - pv) / pv;
  const flat = Math.abs(d) < (isRate ? NOCHANGE.pts : NOCHANGE.rel);
  const text = flat ? 'no change' : `${d > 0 ? '▲' : '▼'} ${vi(Math.abs(d) * 100, 1)}${isRate ? ' pts' : '%'}`;
  return { d, flat, text };
}

/* whole calendar months inside the period [a, b] (day numbers from `from`), oldest first */
function wholeMonths(rows: Row[], from: string, a: number, b: number): Row[][] {
  const day = (iso: string) => Math.round((Date.parse(iso) - Date.parse(from)) / 86_400_000);
  const g = new Map<string, Row[]>();
  for (const r of rows) { const k = r.date.slice(0, 7); const l = g.get(k); if (l) l.push(r); else g.set(k, [r]); }
  return [...g.keys()].sort().filter((k) => {
    const s = day(`${k}-01`), e = day(new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)).toISOString().slice(0, 10));
    return s >= a && e <= b;
  }).map((k) => g.get(k)!);
}

const DEFAULT_ICONS: IconName[] = ['coins', 'trending-up', 'target', 'gauge', 'chart-pie'];

function KpiCard({ k, i, a, p, weeks, w, prevLabel, hasPrev, curDays, prevDays }: {
  k: string; i: number; a: Agg; p: Agg; weeks: Period[]; w: number; prevLabel: string; hasPrev: boolean; curDays: number; prevDays: number;
}) {
  const m = metric(k);
  const f = (x: number) => fmt(m.format, x);
  const v = a[k] ?? 0, pv = p[k] ?? 0;
  let cls = 'n';
  let delta: ReactNode = null;
  const tooFew = hasPrev && prevDays > 0 && prevDays < 7;
  if (hasPrev && pv && !tooFew) {
    const isPct = m.format === 'pct';
    /* counts and money over windows of different length are compared per day, otherwise 3 months vs 31 days looks like a fall */
    const perDay = !isPct && curDays !== prevDays && curDays > 0 && prevDays > 0;
    const ch = changeOf(v, pv, isPct, perDay ? { cur: curDays, prev: prevDays } : undefined);
    const good = m.better === 'lower' ? ch.d < 0 : ch.d > 0;
    cls = ch.flat ? 'n' : good ? 'u' : 'd';
    delta = ch.flat ? <>no change</> : <><Icon name={ch.d >= 0 ? 'arrow-up' : 'arrow-down'} className="lu-xs" />{`${vi(Math.abs(ch.d) * 100, 1)}${isPct ? ' pts' : '%'}`}</>;
  }
  const values = weeks.map((x) => x.v[k] ?? 0);
  const deltaTip = !hasPrev || !pv ? '' : m.format !== 'pct' && curDays !== prevDays
    ? `Change in the daily average vs ${prevLabel} (the two periods have different lengths)`
    : m.format === 'pct' ? `Change in percentage points vs ${prevLabel} (under 1 pt = no change)` : `Change vs ${prevLabel} (under 3% = no change)`;
  const partial = hasPrev && curDays !== prevDays && m.format !== 'pct';
  const note = !hasPrev ? 'No earlier data in the file to compare'
    : tooFew ? 'Too few earlier days to compare'
    : partial ? `Per day in ${prevLabel.replace('Prev.', 'prev.')}: ${m.format === 'int' ? vi(pv / prevDays, 1) : f(pv / prevDays)}${m.unit === 'h' ? ' h' : ''}`
    : `${prevLabel}: ${f(pv)}${m.unit === 'h' ? ' h' : ''}`;
  return (
    <div className="card kpi">
      <div className="kl"><Icon name={m.icon ?? DEFAULT_ICONS[i % 5]} className="lu-sm" />{m.label}</div>
      <div className="kv">{f(v)}{m.unit && <span className={m.unit === 'h' ? 'kunit big' : 'kunit'}>{m.unit}</span>}{delta && <span className={`del ${cls}`} title={deltaTip}>{delta}</span>}</div>
      <div className="kspark" title="Weekly values in the selected period"><SparkLine w={w} h={34} values={values} color="var(--series-1)" base={null} /></div>
      <div className="ks"><Icon name="clock" className="lu-xs" /><span className="kst">{note}</span></div>
    </div>
  );
}

/* Page cards: Operations pages show their own five numbers instead of the Overview set.
   Same card look and the same comparison rule as the Overview (per day when counts cover periods of different length). */
export type CardSpec = {
  key: string; label: string; icon: IconName; kind: 'int' | 'pct' | 'min' | 'h' | 'money';
  better?: 'higher' | 'lower'; additive?: boolean; tip?: string; unit?: string;
  value: (rows: Row[], env: CardEnv) => number;
  extra?: (rows: Row[]) => string; // a line of text shown instead of the sparkline
  aside?: (rows: Row[]) => string; // small text next to the value
  incidentScope?: boolean; // count on env.inc (provider and work-type filters do not apply)
  spark?: 'week' | 'month';
  base?: (rows: Row[]) => number; // cases behind a rate or median; under MIN_N in either period = no comparison // month = whole calendar months only (small counts swing week to week)
  /* target set by Rosie: a fixed value, or a change against the comparison period (e.g. -0.3 = 30% below it) */
  target?: { value?: number; vsPrev?: number; label: string };
};
/* the period the cards cover (day numbers from `from`) and any hour picked with click-to-filter */
export type CardEnv = { from: string; a: number; b: number; hour?: number; inc?: Row[] }; // inc = rows for incident measures (no provider filter)

function PageCard({ c, rows, prev, from, w, prevLabel, hasPrev, curDays, prevDays, env, penv }: {
  c: CardSpec; rows: Row[]; prev: Row[]; from: string; w: number; prevLabel: string; hasPrev: boolean; curDays: number; prevDays: number; env: CardEnv; penv: CardEnv;
}) {
  const f = (x: number) => (!Number.isFinite(x) ? '–' : c.kind === 'pct' ? pct(x) : c.kind === 'money' ? fmt('money', x) : vi(Math.round(x)));
  const unit = c.unit ?? (c.kind === 'min' ? 'min' : c.kind === 'h' ? 'h' : '');
  if (c.incidentScope) { rows = env.inc ?? rows; prev = penv.inc ?? prev; }
  const v = c.value(rows, env), pv = hasPrev ? c.value(prev, penv) : NaN;
  const tooFew = hasPrev && prevDays > 0 && prevDays < 7;
  /* counts over periods of clearly different length (e.g. 3 months vs 31 days) are compared per day;
     near-equal lengths (183 vs 182 days) compare totals, so the % matches the two numbers shown */
  const perDay = !!c.additive && curDays > 0 && prevDays > 0 && Math.abs(curDays - prevDays) / Math.max(curDays, prevDays) > 0.05;
  const u = unit && !c.unit ? ` ${unit}` : '';
  const period = prevLabel.replace(/^Prev\.\s*/, '');
  let note: ReactNode;
  if (!hasPrev) note = <span className="kst">No earlier data to compare</span>;
  else if (tooFew) note = <span className="kst">Too few earlier days to compare</span>;
  else if ((c.base && Math.min(c.base(rows), c.base(prev)) < MIN_N) || (c.kind === 'int' && c.additive && Math.min(v, pv) < MIN_N))
    note = <span className="kst" title={`Fewer than ${MIN_N} cases in one of the periods, so a change would be noise. ${period}: ${f(pv)}${Number.isFinite(pv) ? u : ''}`}>Too few cases to compare</span>;
  else if (!Number.isFinite(v) || !Number.isFinite(pv) || !pv) note = <span className="kst">{`${period}: ${f(pv)}${Number.isFinite(pv) ? u : ''}`}</span>;
  /* distinct counts (e.g. number of sites) cannot be put on a per-day basis: no % when the periods differ in length */
  else if (!c.additive && c.kind === 'int' && curDays > 0 && prevDays > 0 && Math.abs(curDays - prevDays) / Math.max(curDays, prevDays) > 0.05)
    note = <span className="kst" title="No % change: the two periods have different lengths">{`${period}: ${f(pv)} (${prevDays} days)`}</span>;
  else {
    const isRate = c.kind === 'pct';
    const ch = changeOf(v, pv, isRate, perDay ? { cur: curDays, prev: prevDays } : undefined);
    const cls = !c.better || ch.flat ? 'n' : (c.better === 'lower' ? ch.d < 0 : ch.d > 0) ? 'u' : 'd';
    const ref = perDay ? `${vi(pv / prevDays, 1)}${u} a day` : `${f(pv)}${u}`;
    const how = isRate ? 'Change in percentage points (under 1 pt = no change)' : 'Under 3% = no change';
    note = (
      <span className="kst" title={perDay ? `Daily average compared, because the two periods have different lengths (${curDays} vs ${prevDays} days). ${how}` : `Compared with ${period}. ${how}`}>
        <b className={`dtxt ${cls}`}>{`${ch.text}${perDay && !ch.flat ? ' a day' : ''}`}</b>{` vs ${period} (${ref})`}
      </span>
    );
  }
  const wk = new Map<number, Row[]>();
  for (const r of rows) { const k = weekKey(r.t, from); const l = wk.get(k); if (l) l.push(r); else wk.set(k, [r]); }
  const monthly = c.spark === 'month' ? wholeMonths(rows, from, env.a, env.b) : null;
  const values = monthly ? monthly.map((rs) => c.value(rs, env)).filter(Number.isFinite) : wholeWeeks([...wk].sort((x, y) => x[0] - y[0]), from, env.a, env.b).map(([k, rs]) => c.value(rs, { ...env, a: Math.max(env.a, weekStart(k, from)), b: Math.min(env.b, weekStart(k, from) + 6) })).filter(Number.isFinite);
  return (
    <div className="card kpi" title={c.tip}>
      <div className="kl"><Icon name={c.icon} className="lu-sm" />{c.label}</div>
      <div className="kv">{f(v)}{unit && Number.isFinite(v) && <span className={unit === 'h' ? 'kunit big' : 'kunit'}>{unit}</span>}{c.aside && <span className="kaside">{c.aside(rows)}</span>}</div>
      {c.target && Number.isFinite(v)
        ? (() => {
            const t = c.target.value ?? (Number.isFinite(pv) && pv ? pv * (1 + (c.target.vsPrev ?? 0)) : NaN);
            if (!Number.isFinite(t)) return <div className="kspark ktarget"><span>{`${c.target.label} · no earlier period to set it`}</span></div>;
            const ok = c.better === 'lower' ? v <= t : v >= t;
            return (
              <div className="kspark ktarget" title={`${c.target.label}: ${f(t)}`}>
                <span className={`kpill ${ok ? 'good' : 'bad'}`}>{ok ? 'On target' : 'Off target'}</span>
                <span>{`${c.target.label} ${f(t)}`}</span>
              </div>
            );
          })()
        : c.extra
        ? <div className="kspark kextra">{c.extra(rows)}</div>
        : monthly && monthly.length < 3
        ? <div className="kspark kextra">Monthly trend shows from 3 whole months</div>
        : <div className="kspark" title={monthly ? 'Monthly values (whole months) in the selected period' : 'Weekly values in the selected period'}><SparkLine w={w} h={34} values={values} color="var(--series-1)" base={null} /></div>}
      <div className="ks">{note}</div>
    </div>
  );
}

export function KpiBand({ rows, prev, kpiW, from, prevLabel, curDays = 0, prevDays = 0, cards, env, penv }: { rows: Row[]; prev: Row[]; kpiW: number; from: string; prevLabel?: string; curDays?: number; prevDays?: number; cards?: CardSpec[]; env?: CardEnv; penv?: CardEnv }) {
  if (cards) return (
    <div id="kpis">
      {cards.map((c) => <PageCard key={c.key} c={c} rows={rows} prev={prev} from={from} w={kpiW - 28} prevLabel={prevLabel ?? 'Previous period'} hasPrev={prev.length > 0} curDays={curDays} prevDays={prevDays} env={env ?? { from, a: 0, b: 0 }} penv={penv ?? { from, a: 0, b: 0 }} />)}
    </div>
  );
  const a = agg(rows), p = agg(prev);
  const allWeeks = byGrain(rows, 'week', from);
  const ts = rows.map((r) => r.t);
  const weeks = ts.length ? wholeWeeks(allWeeks.map((p) => [Number(p.k), p] as [number, typeof p]), from, env?.a ?? Math.min(...ts), env?.b ?? Math.max(...ts)).map(([, p]) => p) : allWeeks;
  return (
    <div id="kpis">
      {CFG.kpis.map((k, i) => (
        <KpiCard key={k} k={k} i={i} a={a} p={p} weeks={weeks} w={kpiW - 28} prevLabel={prevLabel ?? 'Previous period'} hasPrev={prev.length > 0} curDays={curDays} prevDays={prevDays} />
      ))}
    </div>
  );
}
