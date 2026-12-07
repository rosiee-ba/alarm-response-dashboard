'use client';
/* Area một chuỗi (trang Tổng quan) và line nhiều đường (trang theo dimension) — cùng một hàm vẽ.
   SVG tay, kích thước px cứng. Nhãn trục x cuối neo 'end' để không bị overflow:hidden của card xén. */
import { useId, type MouseEvent } from 'react';
import { maxOf } from '@/lib/tokens';
import { hideTip, showTip } from '../Tip';

export type Series = { name: string; color: string; values: number[]; area?: boolean; width?: number; dash?: string; dots?: boolean; notes?: string[]; gaps?: string[] }; // gaps: why a point is missing, shown in the tooltip

export function TrendChart({ w, h, labels, series, fmt, ticks, pos, tickAt, yMax, steps, onPick }: {
  w: number;
  h: number;
  labels: string[];
  series: Series[];
  fmt: (v: number) => string;
  ticks?: string[]; // optional sparse axis labels ('' = no label); tooltips keep `labels`
  pos?: number[]; // optional x position of each point, 0..1 (time scale)
  tickAt?: { p: number; label: string }[]; // optional axis labels at fixed positions 0..1
  yMax?: number; // fixed top of the y axis (e.g. 1 = 100% for rates)
  steps?: number[]; // allowed tick steps, smallest that gives at most 8 ticks (e.g. [50, 100, 200, 500])
  onPick?: (i: number) => void; // click on a period (cross-filter)
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const pr = 12, pt = 12, pb = 24;
  const n = labels.length;
  /* round axis steps (1, 2, 5 x 10^n) so ticks read 50 / 100 / 150, not 66 / 132 / 198 */
  const raw = yMax ?? maxOf(series.flatMap((s) => s.values).filter(Number.isFinite));
  const niceStep = (() => {
    if (steps?.length) return steps.find((st) => Math.ceil((raw * 1.02) / st) <= 8) ?? steps[steps.length - 1];
    /* counts step 1, 2, 5 x 10^n (no 25 / 250); rates on a fixed top keep 2.5 for 25% / 75% */
    const rough = raw / 4, p10 = Math.pow(10, Math.floor(Math.log10(rough || 1)));
    for (const m of yMax ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10]) if (m * p10 >= rough) return m * p10;
    return 10 * p10;
  })();
  const nTicks = yMax ? Math.max(1, Math.round(yMax / niceStep)) : Math.max(1, Math.ceil((raw * (labels.length === 1 ? 1.3 : 1.02)) / niceStep)); // one point: room for its label
  const max = nTicks * niceStep;
  /* left gutter sized to the widest y label (≈6.2 px a character at 10.5 px, plus the 9 px gap), not a fixed 56 px */
  const pl = Math.max(30, Math.ceil(Math.max(...Array.from({ length: nTicks + 1 }, (_, i) => fmt(niceStep * i).length)) * 6.2) + 14);
  const iw = Math.max(20, w - pl - pr), ih = Math.max(20, h - pt - pb);
  const x = (i: number) => pl + (pos ? pos[i] * iw : n < 2 ? iw / 2 : (i * iw) / (n - 1));
  const lift = 1.5; // line just touches the zero gridline without sitting on top of it
  const y = (v: number) => pt + ih - lift - (Math.max(0, v) / max) * (ih - lift);
  const step = Math.max(1, Math.ceil(n / Math.max(3, Math.floor(iw / 78))));
  /* one period with several series: label each dot on its right, nudged apart so labels never overlap */
  const single = new Map<number, number>();
  if (n === 1 && series.length > 1) {
    const ord = series.map((s, si) => ({ si, y: y(s.values[0]) + 4 })).filter((o) => Number.isFinite(o.y)).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ord.length; i++) ord[i].y = Math.max(ord[i].y, ord[i - 1].y + 14);
    const over = ord.length ? ord[ord.length - 1].y - (pt + ih) : 0;
    for (const o of ord) single.set(o.si, over > 0 ? o.y - over : o.y);
  }

  const idxAt = (e: MouseEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - b.left) / (b.width / w) - pl) / iw;
    let j = Math.round(fx * (n - 1));
    if (pos) { let best = 0; for (let i = 1; i < n; i++) if (Math.abs(pos[i] - fx) < Math.abs(pos[best] - fx)) best = i; j = best; }
    return j;
  };
  function onMove(e: MouseEvent<SVGSVGElement>) {
    const j = idxAt(e);
    if (j < 0 || j >= n) return hideTip();
    showTip(e, labels[j], series.map((s) => ({ name: s.name, color: s.color, v: Number.isFinite(s.values[j]) ? fmt(s.values[j]) + (s.notes?.[j] ? ` · ${s.notes[j]}` : '') : s.gaps?.[j] || 'no data' })));
  }

  return (
    <svg width={w} height={h} onMouseMove={onMove} onMouseLeave={hideTip} style={onPick ? { cursor: 'pointer' } : undefined}
         onClick={onPick ? (e) => { const j = idxAt(e); if (j >= 0 && j < n) onPick(j); } : undefined}>
      {Array.from({ length: nTicks + 1 }, (_, i) => i).map((i) => {
        const yy = pt + ih - (i * ih) / nTicks;
        return (
          <g key={i}>
            <line x1={pl} y1={yy} x2={w - pr} y2={yy} style={{ stroke: 'var(--fill4)' }} strokeWidth={1} />
            <text x={pl - 9} y={yy + 4} textAnchor="end" fontSize={10.5} style={{ fill: 'var(--label2)' }}>{fmt(niceStep * i)}</text>
          </g>
        );
      })}
      {series.map((s, si) => {
        /* a period with no value (e.g. no measured alarms) breaks the line instead of dropping it to zero */
        const ok = (i: number) => Number.isFinite(s.values[i]);
        const d = s.values.map((v, i) => (ok(i) ? `${i && ok(i - 1) ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}` : '')).join(' ').trim();
        const allOk = s.values.every((_, i) => ok(i));
        if (!d) return null;
        const gid = `g${uid}${si}`;
        return (
          <g key={s.name}>
            {s.area && allOk && (
              <>
                <defs>
                  <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" style={{ stopColor: s.color, stopOpacity: 0.22 }} />
                    <stop offset="1" style={{ stopColor: s.color, stopOpacity: 0 }} />
                  </linearGradient>
                </defs>
                <path d={`${d} L${x(n - 1)} ${pt + ih} L${x(0)} ${pt + ih}Z`} fill={`url(#${gid})`} />
              </>
            )}
            <path d={d} fill="none" style={{ stroke: s.color }} strokeWidth={s.width ?? 2.2} strokeDasharray={s.dash}
                  strokeLinecap="round" strokeLinejoin="round" />
            {/* few periods: a dot on every point · one period: a dot with its value, so the chart is never blank */}
            {s.dots !== false && s.values.map((v, i) => (ok(i) && (n <= 12 || (!ok(i - 1) && !ok(i + 1))) &&
              <circle key={i} cx={x(i)} cy={y(v)} r={n === 1 ? 6 : 3.2} style={{ fill: 'var(--card)', stroke: s.color, strokeWidth: 2 }} />
            ))}
            {n === 1 && Number.isFinite(s.values[0]) && (series.length === 1
              ? <text x={x(0)} y={y(s.values[0]) - 12} textAnchor="middle" fontSize={13} fontWeight={600} style={{ fill: 'var(--ink)' }}>{fmt(s.values[0])}</text>
              : <text x={x(0) + 12} y={single.get(si) ?? y(s.values[0]) + 4} fontSize={12} fontWeight={600} style={{ fill: s.color }}>{`${s.name} ${fmt(s.values[0])}`}</text>)}
          </g>
        );
      })}
      {tickAt
        ? (() => {
            /* keep a label only if it clears the previous kept one (≈6 px per character + gap); the last label wins */
            const wOf = (s: string) => s.length * 6.2 + 10;
            const kept: { p: number; label: string }[] = [];
            for (const t of tickAt) {
              const prev = kept[kept.length - 1];
              if (!prev || (t.p - prev.p) * iw >= (wOf(prev.label) + wOf(t.label)) / 2) kept.push(t);
            }
            const last = tickAt[tickAt.length - 1];
            if (last && kept[kept.length - 1] !== last) {
              while (kept.length && (last.p - kept[kept.length - 1].p) * iw < (wOf(kept[kept.length - 1].label) + wOf(last.label)) / 2) kept.pop();
              kept.push(last);
            }
            return kept;
          })().map((t) => (
            <text key={t.label + t.p} x={pl + t.p * iw} y={h - 7} textAnchor={t.p < 0.02 && tickAt.length > 1 ? 'start' : t.p > 0.98 && tickAt.length > 1 ? 'end' : 'middle'} fontSize={10.5} style={{ fill: 'var(--label2)' }}>{t.label}</text>
          ))
        : ticks
        ? ticks.map((l, i) => (l ? (
            <text key={i} x={x(i)} y={h - 7} textAnchor={i === 0 ? 'start' : 'middle'} fontSize={10.5} style={{ fill: 'var(--label2)' }}>{l}</text>
          ) : null))
        : labels.map((l, i) =>
            /* every step-th label, plus the last one; the step label just before the last is dropped if they would touch */
            (i % step === 0 && !(i !== n - 1 && n - 1 - i < Math.ceil(step * 0.75))) || i === n - 1 ? (
              <text key={i} x={x(i)} y={h - 7} textAnchor={i === n - 1 && n > 1 ? 'end' : 'middle'} fontSize={10.5}
                    style={{ fill: 'var(--label2)' }}>{l}</text>
            ) : null,
          )}
    </svg>
  );
}
