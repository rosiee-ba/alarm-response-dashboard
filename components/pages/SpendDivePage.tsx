'use client';
/* Spend deep dive (Rosie 2026-12-03). Alarm response only: Invoice Amount (ex GST) on contractor alarm dispatches
   (Contractor Alarm = 1), the same money as the "Money spent" band above, so the three cards add up to that band.
   Patrol tasking and other contractor jobs are not counted anywhere on this dashboard.
   Approved names: Spend on on-time arrivals · Spend on late arrivals · Spend with no KPI result.
   "Cost per on-time arrival" was proposed and dropped by Rosie, do not add it back. */
import { money, pct, vi } from '@/lib/format';
import type { Layout } from '@/lib/tokens';
import type { Row } from '@/lib/types';
import { xfDim, type XCtx } from '@/lib/crossfilter';
import { ChartCard } from '../ChartCard';

const usd = (n: number) => (Math.abs(n) >= 1e4 ? money(n) : 'A$' + vi(Math.round(n))); // whole dollars on this page
const ratio = (n: number, d: number) => (d ? n / d : NaN);
const cost = (r: Row) => r.m['Invoice Amount (ex GST)'] ?? 0;
const sumC = (rs: Row[]) => rs.reduce((a, r) => a + cost(r), 0);
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monLabel = (ym: string) => `${MON3[+ym.slice(5, 7) - 1]} ${ym.slice(2, 4)}`;
const shiftYm = (ym: string, n: number) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
const EXT = ['Ozy', 'Patis'], AREAS = ['North', 'East', 'South', 'West'];

type Cat = 'on' | 'late' | 'none';
const CATS: { k: Cat; name: string; col: string }[] = [
  { k: 'on', name: 'On-time arrivals', col: 'var(--series-1)' },
  { k: 'late', name: 'Late arrivals', col: 'var(--bad)' },
  { k: 'none', name: 'No KPI result', col: '#9AA3B2' },
];
const isAlarm = (r: Row) => (r.m['Contractor Alarm'] ?? 0) > 0;
const catOf = (r: Row): Cat => (!((r.m['KPI Measured'] ?? 0) > 0) ? 'none' : (r.m['KPI Met'] ?? 0) > 0 ? 'on' : 'late');
const byCat = (rs: Row[]) => Object.fromEntries(CATS.map((c) => [c.k, sumC(rs.filter((r) => catOf(r) === c.k))])) as Record<Cat, number>;

function Card({ label, value, sub, col }: { label: string; value: string; sub: string; col: string }) {
  return (
    <div className="card sp-card" style={{ borderLeftColor: col }}>
      <div className="sp-l">{label}</div><div className="sp-v">{value}</div><div className="sp-s">{sub}</div>
    </div>
  );
}

export function SpendDivePage({ rows, hist, histFor, L, x }: { rows: Row[]; hist: Row[]; histFor?: (chart: string) => Row[]; L: Layout; x?: XCtx }) {
  const jobs = rows.filter(isAlarm);
  const W = L.innerW;
  if (!jobs.length) return <div className="card empty" style={{ height: 200 }}>No contractor alarm dispatches in the selected period.</div>;
  const tot = sumC(jobs), c = byCat(jobs);
  const R = (ch: string) => (x ? x.rowsFor(ch) : rows);
  const click = (chart: string, id: string, label: string, conds: [string, string][]) => (x ? () => x.toggle({ chart, id, label, conds }) : undefined);
  const dim = (chart: string, id: string) => xfDim(x, chart).row(id);

  /* 1 · by provider, then operating area inside it */
  const cellJobs = R('sp-cell').filter(isAlarm);
  const groups = EXT.map((pv) => {
    const rs = cellJobs.filter((r) => r.d['Provider'] === pv);
    const cells = AREAS.map((ar) => { const z = rs.filter((r) => r.d['Operating Area'] === ar); return { ar, k: `${ar} × ${pv}`, n: z.length, tot: sumC(z), c: byCat(z) }; }).filter((o) => o.n > 0).sort((u, v) => v.tot - u.tot);
    const rest = rs.filter((r) => !AREAS.includes(r.d['Operating Area']));
    if (rest.length) cells.push({ ar: 'Area not recorded', k: `Area not recorded × ${pv}`, n: rest.length, tot: sumC(rest), c: byCat(rest) });
    return { pv, tot: sumC(rs), cells };
  }).filter((g) => g.cells.length);
  const cMax = Math.max(1, ...groups.flatMap((g) => g.cells.map((o) => o.tot)));

  /* 2 · by month, with the same month last year */
  const jobsM = R('sp-month').filter(isAlarm), monthsM = [...new Set(R('sp-month').map((r) => r.date.slice(0, 7)))].sort();
  const lySet = new Set(monthsM.map((m) => shiftYm(m, -12)));
  const lyM = (histFor ? histFor('sp-month') : hist).filter((r) => isAlarm(r) && lySet.has(r.date.slice(0, 7))), hasLyM = lyM.length > 0;
  const mData = monthsM.map((m) => { const rs = jobsM.filter((r) => r.date.slice(0, 7) === m); return { m, n: rs.length, tot: sumC(rs), c: byCat(rs), ly: sumC(lyM.filter((r) => r.date.slice(0, 7) === shiftYm(m, -12))) }; });
  const mRaw = Math.max(1, ...mData.map((o) => Math.max(o.tot, o.ly)));
  const mStep = [250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000].find((st) => Math.ceil(mRaw / st) <= 4) ?? 100000;
  const mMax = Math.ceil(mRaw / mStep) * mStep, mTicks = Array.from({ length: mMax / mStep + 1 }, (_, i) => i * mStep);
  const kLab = (v: number) => (v >= 1000 ? `A$${vi(v / 1000, v % 1000 ? 1 : 0)}k` : `A$${v}`);

  const PW = 90, AW = 120, RW = 130, BW = W - 32 - PW - AW - RW - 12, RH = 30, GH = 10; // provider, area, value columns
  let yy = 18;
  const layout = groups.map((g) => { const y0 = yy; yy += Math.max(g.cells.length * RH, 48) + GH; return { ...g, y0 }; }); // room for the provider total under its name
  const MH = 230, mW = W - 32, pl = 44, colW = (mW - pl - 6) / Math.max(1, monthsM.length);
  const legend = <div className="lgd">{CATS.map((o) => <span key={o.k} className="li"><i style={{ background: o.col }} />{o.name}</span>)}</div>;
  return (
    <div id="sp">
      {/* the three cards add up to the external spend shown in the band above */}
      <div className="sp-eq">
        <Card label="Spend on on-time arrivals" value={usd(c.on)} col={CATS[0].col} sub={`${pct(ratio(c.on, tot), 0)} of external spend`} />
        <Card label="Spend on late arrivals" value={usd(c.late)} col={CATS[1].col} sub={`${pct(ratio(c.late, tot), 0)} of external spend`} />
        <Card label="Spend with no KPI result" value={usd(c.none)} col={CATS[2].col} sub={`${pct(ratio(c.none, tot), 0)} of external spend`} />
      </div>

      <ChartCard width={W} title="2 · Where? Spend by provider and area, and what it buys" legend={legend}>
        <svg width={W - 32} height={yy}>
          <text x={0} y={11} fontSize={11} style={{ fill: 'var(--ink3)' }}>Provider</text>
          <text x={PW} y={11} fontSize={11} style={{ fill: 'var(--ink3)' }}>Operating area</text>
          <text x={W - 32} y={11} fontSize={11} textAnchor="end" style={{ fill: 'var(--ink3)' }}>Spend · on time</text>
          {layout.map((g, gi) => (
            <g key={g.pv}>
              {gi > 0 && <line x1={0} x2={W - 32} y1={g.y0 - GH / 2 - 2} y2={g.y0 - GH / 2 - 2} style={{ stroke: 'var(--line2)' }} />}
              {/* the provider name selects all its alarm spend (Rosie 2026-12-07) */}
              <g onClick={click('sp-cell', `pv:${g.pv}`, g.pv, [['Provider', g.pv], ['Contractor Alarm', '1']])} style={{ cursor: x ? 'pointer' : undefined, opacity: xfDim(x, 'sp-cell').row(`pv:${g.pv}`) && !(x?.sel('sp-cell')?.id ?? '').includes(g.pv) ? 0.35 : 1 }}>
                <rect x={0} y={g.y0} width={PW - 6} height={RH + 8} style={{ fill: 'transparent' }} />
                <text x={0} y={g.y0 + RH / 2 + 2} fontSize={14} fontWeight={700} style={{ fill: 'var(--ink)' }}>{g.pv}</text>
                <text x={0} y={g.y0 + RH / 2 + 18} fontSize={11.5} style={{ fill: 'var(--ink3)' }}>{usd(g.tot)}</text>
              </g>
              {g.cells.map((o, i) => {
                const y0 = g.y0 + i * RH, al = o.c.on + o.c.late + o.c.none; let acc = 0;
                return (
                  <g key={o.k} style={{ opacity: (() => { const sid = x?.sel('sp-cell')?.id; return sid && !(sid === o.k || sid.startsWith(o.k + ':') || sid === `pv:${g.pv}`) ? 0.35 : 1; })() }}>
                    <title>{`${o.k}: ${usd(o.tot)} on ${vi(o.n)} alarm dispatches · ${CATS.map((ct) => `${ct.name} ${usd(o.c[ct.k])}`).join(' · ')}${x && AREAS.includes(o.ar) ? ' · click the area for the whole bar, a segment for that part' : ''}`}</title>
                    <g onClick={AREAS.includes(o.ar) ? click('sp-cell', o.k, o.k, [['Provider', g.pv], ['Operating Area', o.ar], ['Contractor Alarm', '1']]) : undefined} style={{ cursor: x && AREAS.includes(o.ar) ? 'pointer' : undefined }}>
                      <rect x={PW} y={y0} width={AW - 4} height={RH - 2} style={{ fill: 'transparent' }} />
                      <text x={PW} y={y0 + RH / 2 + 2} fontSize={12.5} style={{ fill: 'var(--ink)' }}>{o.ar}</text>
                    </g>
                    {CATS.map((ct) => { const v = o.c[ct.k], x0 = PW + AW + (acc / cMax) * BW, wd = (v / cMax) * BW; acc += v;
                      const KC: Record<Cat, [string, string][]> = { on: [['KPI Measured', '1'], ['KPI Met', '1']], late: [['KPI Measured', '1'], ['KPI Met', '0']], none: [['KPI Measured', '0']] };
                      return <g key={ct.k} onClick={AREAS.includes(o.ar) && v ? click('sp-cell', `${o.k}:${ct.k}`, `${o.k} · ${ct.name}`, [['Provider', g.pv], ['Operating Area', o.ar], ['Contractor Alarm', '1'], ...KC[ct.k]]) : undefined}
                                style={{ cursor: x && AREAS.includes(o.ar) ? 'pointer' : undefined, opacity: xfDim(x, 'sp-cell').seg(o.k, ct.k) && !xfDim(x, 'sp-cell').row(o.k) ? 0.35 : 1 }}>
                        <rect x={x0} y={y0 + 4} width={Math.max(0, wd)} height={RH - 10} style={{ fill: ct.col }} />
                        {wd > 46 && <text x={x0 + wd / 2} y={y0 + RH / 2 + 2} fontSize={11} fontWeight={600} textAnchor="middle" style={{ fill: ct.k === 'none' ? 'var(--ink)' : '#fff', pointerEvents: 'none' }}>{usd(v)}</text>}</g>; })}
                    <text x={W - 32} y={y0 + RH / 2 + 2} fontSize={12.5} textAnchor="end" style={{ fill: 'var(--ink3)' }}>
                      <tspan fontWeight={700} style={{ fill: 'var(--ink)' }}>{usd(o.tot)}</tspan>{` · ${al ? pct(ratio(o.c.on, al), 0) : '–'}`}
                    </text>
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
      </ChartCard>

      <ChartCard width={W} title="3 · When? Spend by month vs last year"
                 legend={<div className="lgd">{CATS.map((o) => <span key={o.k} className="li"><i style={{ background: o.col }} />{o.name}</span>)}{hasLyM && <span className="li"><i style={{ background: 'var(--ink)', height: 3, width: 14, borderRadius: 1 }} />Same month last year</span>}</div>}>
        <svg width={mW} height={MH}>
          {mTicks.map((v) => { const t = v / mMax; return <g key={v}><line x1={pl} x2={mW} y1={MH - 22 - t * (MH - 40)} y2={MH - 22 - t * (MH - 40)} style={{ stroke: 'var(--line)' }} />
            <text x={pl - 6} y={MH - 18 - t * (MH - 40)} fontSize={10} textAnchor="end" style={{ fill: 'var(--ink3)' }}>{kLab(v)}</text></g>; })}
          {mData.map((o, i) => { let acc = 0; const x0 = pl + i * colW;
            return (
              <g key={o.m} onClick={click('sp-month', o.m, monLabel(o.m), [['Month', o.m]])} style={{ cursor: x ? 'pointer' : undefined, opacity: dim('sp-month', o.m) ? 0.35 : 1 }}>
                <rect x={x0} y={0} width={colW} height={MH - 20} style={{ fill: 'transparent' }} />
                <title>{`${monLabel(o.m)}: ${usd(o.tot)} on ${vi(o.n)} alarm dispatches${hasLyM ? ` · same month last year ${usd(o.ly)}` : ''} · ${CATS.map((ct) => `${ct.name} ${usd(o.c[ct.k])}`).join(' · ')}`}</title>
                {CATS.map((ct) => { const hh = (o.c[ct.k] / mMax) * (MH - 40), y = MH - 22 - ((acc + o.c[ct.k]) / mMax) * (MH - 40); acc += o.c[ct.k];
                  return <rect key={ct.k} x={x0 + 3} y={y} width={Math.max(1, colW - 6)} height={Math.max(0, hh)} style={{ fill: ct.col }} />; })}
                {(monthsM.length <= 12 || i % 2 === 0) && <text x={x0 + colW / 2} y={MH - 6} fontSize={10} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{monLabel(o.m)}</text>}
              </g>
            ); })}
          {/* same month last year: a short mark across each bar (Rosie 2026-12-03) */}
          {hasLyM && mData.map((o, i) => o.ly > 0 && <line key={`ly${o.m}`} x1={pl + i * colW + 1} x2={pl + (i + 1) * colW - 1} y1={MH - 22 - (o.ly / mMax) * (MH - 40)} y2={MH - 22 - (o.ly / mMax) * (MH - 40)}
            strokeWidth={2.5} style={{ stroke: 'var(--ink)', pointerEvents: 'none' }} />)}
        </svg>
      </ChartCard>
    </div>
  );
}
