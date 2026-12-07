'use client';
/* Site safety deep dive (Rosie 2026-12-06). Describes, does not conclude:
   1 what the incidents were (cause), 2 where they happened (site), 3 when they happened (hour of day; Rosie to review).
   Incidents follow lib/causes.ts isIncident: a security event or a site left unsecured.
   "How found" uses the same rule as the band: Alarm Record = 1 is found by an alarm; otherwise Work Type Tasking =
   routine patrol, Call/other = call. Incident rows ignore provider and work-type filters (page.tsx, NO_INC). */
import { vi } from '@/lib/format';
import type { Layout } from '@/lib/tokens';
import type { Row } from '@/lib/types';
import { xfDim, type XCtx, type XF } from '@/lib/crossfilter';
import { siteName } from '@/lib/sites';
import { causeGroup, isIncident, incType, INC_TYPES } from '@/lib/causes';
import { ChartCard } from '../ChartCard';

const byAlarm = (r: Row) => (r.m['Alarm Record'] ?? 0) > 0;
type Way = 'Alarm' | 'Routine patrol' | 'Call or other report' | 'Not recorded';
const WAYS: { k: Way; col: string }[] = [
  { k: 'Alarm', col: 'var(--series-1)' },
  { k: 'Routine patrol', col: '#0D9488' },
  { k: 'Call or other report', col: '#A855F7' },
  { k: 'Not recorded', col: 'var(--fill4)' },
];
const wayOf = (r: Row): Way => (byAlarm(r) ? 'Alarm' : r.d['Work Type'] === 'Tasking' ? 'Routine patrol' : r.d['Work Type'] === 'Call/other' ? 'Call or other report' : 'Not recorded');
const typeOf = (r: Row) => incType(r.d['Contributing Cause'] ?? '');
const TYPES = INC_TYPES;
const cg = (r: Row) => causeGroup(r.d['Root Cause'] ?? '', r.d['Contributing Cause'] ?? '');
const hl = (h: number) => (h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`);
const TOP_SITES = 10;

export function SafeDivePage({ rows, inc, incFor, L, x }: { rows: Row[]; inc: Row[]; incFor?: (chart: string) => Row[]; L: Layout; x?: XCtx }) {
  const W = L.innerW, half = Math.floor((W - 14) / 2);
  const F = (c: string) => (incFor ? incFor(c) : inc).filter(isIncident);
  const click = (chart: string, id: string, label: string, conds: [string, string][]) => (x ? () => x.toggle({ chart, id, label, conds }) : undefined);
  const dim = (chart: string, id: string) => xfDim(x, chart).row(id);
  const wayCounts = (rs: Row[]) => WAYS.map((wy) => rs.filter((r) => wayOf(r) === wy.k).length);

  /* 1 · causes (grouped labels; a click filters by the grouped cause) */
  const cInc = F('sf-cause');
  const cmap = new Map<string, Row[]>(); for (const r of cInc) { const k = cg(r); const l = cmap.get(k); if (l) l.push(r); else cmap.set(k, [r]); }
  const causes = [...cmap.entries()].map(([k, rs]) => ({ k, type: typeOf(rs[0]), n: rs.length, w: wayCounts(rs) })).sort((u, v) => u.type.localeCompare(v.type) || v.n - u.n);

  /* 2 · where: sites with the most incidents */
  const sInc = F('sf-site');
  const alarmsAt = new Map<string, number>(); for (const r of (x ? x.rowsFor('sf-site') : rows)) if (byAlarm(r)) alarmsAt.set(r.d['LOC #'], (alarmsAt.get(r.d['LOC #']) ?? 0) + 1);
  const smap = new Map<string, Row[]>(); for (const r of sInc) { const k = r.d['LOC #']; const l = smap.get(k); if (l) l.push(r); else smap.set(k, [r]); }
  const sites = [...smap.entries()].map(([loc, rs]) => ({ loc, area: rs[0].d['Operating Area'], n: rs.length, w: wayCounts(rs), causes: [...new Set(rs.map(cg))] }))
    .sort((u, v) => v.n - u.n).slice(0, TOP_SITES);

  /* 3 · when: hour of day, by type */
  const hInc = F('sf-hour');
  const hours = Array.from({ length: 24 }, (_, h) => { const rs = hInc.filter((r) => (r.m['Hour'] ?? -1) === h); return { h, n: rs.length, t: TYPES.map((ty) => rs.filter((r) => typeOf(r) === ty.k).length) }; });
  const hMax = Math.max(1, ...hours.map((o) => o.n));

  /* legend shows only the ways that occur in the period (Rosie 2026-12-06) */
  const used = WAYS.filter((wy, k) => [...causes, ...sites].some((o) => o.w[k] > 0));
  const wayLegend = <div className="lgd">{used.map((wy) => <span key={wy.k} className="li"><i style={{ background: wy.col }} />{wy.k === 'Alarm' ? 'Found by an alarm' : wy.k}</span>)}</div>;
  /* a segment selects only that way of finding; the row's text selects the whole row (Rosie 2026-12-07) */
  const WAY_CONDS: Record<Way, XF['conds']> = {
    Alarm: [['Alarm Record', '1']], 'Routine patrol': [['Alarm Record', '0'], ['Work Type', 'Tasking']],
    'Call or other report': [['Alarm Record', '0'], ['Work Type', 'Call/other']], 'Not recorded': [['Alarm Record', '0'], ['Work Type', 'Unknown']],
  };
  const FoundBar = ({ w, n, chart, rowId, label, conds }: { w: number[]; n: number; chart: string; rowId: string; label: string; conds: XF['conds'] }) => (
    <div className="sf-bar">{WAYS.map((wy, k) => w[k] > 0 && (
      <i key={wy.k} onClick={x ? (e) => { e.stopPropagation(); x.toggle({ chart, id: `${rowId}:${wy.k}`, label: `${label} · ${wy.k.toLowerCase()}`, conds: [...conds, ...WAY_CONDS[wy.k]] }); } : undefined}
         style={{ width: `${(w[k] / n) * 100}%`, background: wy.col, color: wy.k === 'Not recorded' ? 'var(--ink)' : '#fff', cursor: x ? 'pointer' : undefined, opacity: xfDim(x, chart).seg(rowId, wy.k) && !xfDim(x, chart).row(rowId) ? 0.35 : 1 }}
         title={`${wy.k}: ${vi(w[k])} of ${vi(n)}${x ? ' · click to filter this part' : ''}`}>{w[k] / n >= 0.12 ? vi(w[k]) : ''}</i>
    ))}</div>
  );
  const HWd = W - 32, HH = 220, pl = 30, hb = (HWd - pl - 4) / 24;
  return (
    <div id="sf">
      <div className="dd-row">
        <ChartCard width={half} title="2 · What? Incidents by cause" legend={wayLegend}>
          <table className="dd-tab sf-tab">
            <colgroup><col style={{ width: '22%' }} /><col style={{ width: '34%' }} /><col style={{ width: '12%' }} /><col /></colgroup>
            <thead><tr><th>Type</th><th>Cause</th><th className="r">Incidents</th><th>Found by</th></tr></thead>
            <tbody>
              {causes.map((o) => (
                <tr key={o.k} className={`${x ? 'click' : ''}${dim('sf-cause', o.k) ? ' dim' : ''}`} title={x ? 'Click to filter' : undefined}
                    onClick={click('sf-cause', o.k, `Incidents: ${o.k}`, [['Cause group', o.k]])}>
                  <td>{o.type}</td><td className="b">{o.k}</td><td className="r b">{vi(o.n)}</td><td><FoundBar w={o.w} n={o.n} chart="sf-cause" rowId={o.k} label={`Incidents: ${o.k}`} conds={[['Cause group', o.k]]} /></td>
                </tr>
              ))}
              {!causes.length && <tr><td colSpan={4} className="few">No incidents in this period</td></tr>}
            </tbody>
          </table>
        </ChartCard>

        <ChartCard width={W - 14 - half} title={`3 · Where? Sites with the most incidents · top ${TOP_SITES}`} legend={wayLegend}>
          <table className="dd-tab sf-tab">
            <colgroup><col style={{ width: '26%' }} /><col style={{ width: '14%' }} /><col style={{ width: '12%' }} /><col /><col style={{ width: '14%' }} /></colgroup>
            <thead><tr><th>Site</th><th>Area</th><th className="r">Incidents</th><th>Found by</th><th className="r" title="Alarm records at the site in the period">Alarms received</th></tr></thead>
            <tbody>
              {sites.map((o) => (
                <tr key={o.loc} className={`${x ? 'click' : ''}${dim('sf-site', o.loc) ? ' dim' : ''}`} title={`${o.causes.join(', ')}${x ? ' · click to filter' : ''}`}
                    onClick={click('sf-site', o.loc, siteName(o.loc), [['LOC #', o.loc]])}>
                  <td className="b">{siteName(o.loc)}</td><td>{o.area === 'Not recorded' ? '–' : o.area}</td><td className="r b">{vi(o.n)}</td>
                  <td><FoundBar w={o.w} n={o.n} chart="sf-site" rowId={o.loc} label={siteName(o.loc)} conds={[['LOC #', o.loc]]} /></td><td className="r">{vi(alarmsAt.get(o.loc) ?? 0)}</td>
                </tr>
              ))}
              {!sites.length && <tr><td colSpan={5} className="few">No incidents in this period</td></tr>}
            </tbody>
          </table>
        </ChartCard>
      </div>

      <ChartCard width={W} title="4 · When? Incidents by hour of day"
                 legend={<div className="lgd">{TYPES.map((ty) => <span key={ty.k} className="li"><i style={{ background: ty.col }} />{ty.k}</span>)}</div>}>
        <svg width={HWd} height={HH}>
          <rect x={pl} y={0} width={6 * hb} height={HH - 20} style={{ fill: 'var(--sub)' }} />
          <rect x={pl + 18 * hb} y={0} width={6 * hb} height={HH - 20} style={{ fill: 'var(--sub)' }} />
          <text x={pl + 3 * hb} y={12} fontSize={10.5} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>Night</text>
          <text x={pl + 12 * hb} y={12} fontSize={10.5} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>Day</text>
          <text x={pl + 21 * hb} y={12} fontSize={10.5} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>Night</text>
          {hours.map((o) => { const x0 = pl + o.h * hb; let acc = 0;
            return (
              <g key={o.h} style={{ opacity: dim('sf-hour', String(o.h)) ? 0.3 : 1 }}>
                <title>{`${hl(o.h)}: ${vi(o.n)} incidents · ${TYPES.map((ty, k) => `${ty.k} ${vi(o.t[k])}`).join(' · ')}`}</title>
                {TYPES.map((ty, k) => { const v = o.t[k], hh = (v / hMax) * (HH - 50), y = HH - 20 - ((acc + v) / hMax) * (HH - 50); acc += v;
                  return <rect key={ty.k} x={x0 + 3} y={y} width={Math.max(1, hb - 6)} height={Math.max(0, hh)} onClick={v ? click('sf-hour', `${o.h}:${ty.k}`, `Incidents at ${hl(o.h)} · ${ty.k.toLowerCase()}`, [['Hour', String(o.h)], ['Incident type', ty.k]]) : undefined}
                               style={{ fill: ty.col, cursor: x ? 'pointer' : undefined, opacity: xfDim(x, 'sf-hour').seg(String(o.h), ty.k) && !dim('sf-hour', String(o.h)) ? 0.35 : 1 }} />; })}
                <g onClick={o.n ? click('sf-hour', String(o.h), `Incidents at ${hl(o.h)}`, [['Hour', String(o.h)]]) : undefined} style={{ cursor: x && o.n ? 'pointer' : undefined }}>
                  <rect x={x0} y={HH - 20} width={hb} height={20} style={{ fill: 'transparent' }} />
                  {o.n > 0 && <text x={x0 + hb / 2} y={HH - 24 - (o.n / hMax) * (HH - 50)} fontSize={10} textAnchor="middle" style={{ fill: 'var(--ink2)' }}>{o.n}</text>}
                  {o.h % 3 === 0 && <text x={x0 + hb / 2} y={HH - 4} fontSize={10} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{hl(o.h)}</text>}
                </g>
              </g>
            ); })}
        </svg>
      </ChartCard>
    </div>
  );
}
