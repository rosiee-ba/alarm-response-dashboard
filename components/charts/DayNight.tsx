/* Day / night background for charts by hour (Rosie 2026-12-08). Day = 6am–5:59pm, night = 6pm–5:59am, the Shift
   column's split. Drawn first so bars sit on top; ignores the mouse so clicks reach the bars. */
export function DayNight({ x0, hb, h, y0 = 0 }: { x0: number; hb: number; h: number; y0?: number }) {
  const lab = (cx: number, t: string) => <text x={cx} y={y0 + 11} fontSize={10} textAnchor="middle" style={{ fill: 'var(--ink3)' }}>{t}</text>;
  return (
    <g pointerEvents="none">
      <rect x={x0} y={y0} width={6 * hb} height={h} style={{ fill: 'var(--sub)' }} />
      <rect x={x0 + 18 * hb} y={y0} width={6 * hb} height={h} style={{ fill: 'var(--sub)' }} />
      {lab(x0 + 3 * hb, 'Night')}{lab(x0 + 12 * hb, 'Day')}{lab(x0 + 21 * hb, 'Night')}
    </g>
  );
}
