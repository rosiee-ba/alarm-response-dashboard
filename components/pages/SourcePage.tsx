/* Trang 4 · Data source — không có băng KPI (#body.nokpi giãn hai hàng còn lại).
   Biến môi trường chỉ hiện TÊN và có/thiếu, không bao giờ hiện giá trị. */
import type { CSSProperties, ReactNode } from 'react';
import { COLUMNS, DATE_COL } from '@/lib/config';
import { ddmmyyyy, vi } from '@/lib/format';
import type { Layout } from '@/lib/tokens';
import type { Meta, Row } from '@/lib/types';
import { ChartCard } from '../ChartCard';
import { Icon } from '../Icon';

const ENV_NAMES = ['GOOGLE_SHEETS_SPREADSHEET_ID', 'GOOGLE_SERVICE_ACCOUNT_EMAIL', 'GOOGLE_PRIVATE_KEY'];
const kv: CSSProperties = { flex: '0 0 auto', minHeight: 0, padding: '9px 0', borderBottom: '1px solid var(--line2)' };

function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="rank" style={{ overflow: 'visible' }}>
      {items.map(([k, v]) => (
        <div className="rk" style={kv} key={k}><div className="rkh" style={{ margin: 0 }}><b>{k}</b><span>{v}</span></div></div>
      ))}
    </div>
  );
}

function quality(rows: Row[], meta: Meta): [string, number, string][] {
  const metrics = COLUMNS.filter((c) => c.role === 'METRIC').map((c) => c.name);
  const dims = COLUMNS.filter((c) => c.type === 'text').map((c) => c.name);
  const neg = rows.filter((r) => metrics.some((m) => (r.m[m] ?? 0) < 0)).length;
  const seen = new Set<string>();
  let dup = 0;
  for (const r of rows) {
    const key = [r.date, ...dims.map((d) => r.d[d])].join('|');
    if (seen.has(key)) dup++;
    else seen.add(key);
  }
  const gaps = meta.days - new Set(rows.map((r) => r.date)).size;
  let drift = 0;
  for (const c of COLUMNS.filter((x) => x.role === 'ATTRIBUTE')) {
    const per = new Map<string, Set<number>>();
    for (const r of rows) {
      const k = r.d[c.entity ?? ''] ?? '';
      let s = per.get(k);
      if (!s) per.set(k, (s = new Set()));
      s.add(r.m[c.name] ?? 0);
    }
    drift += [...per.values()].filter((s) => s.size > 1).length;
  }
  return [
    ['Blank rows skipped', meta.skipped, '—'],
    ['Invalid dates (skipped)', meta.badDates, `column ${DATE_COL}, format yyyy-mm-dd`],
    ['Unreadable numbers', meta.badNumbers, 'counted as 0'],
    ['Negative values in metric columns', neg, '—'],
    ['Duplicate keys (date + all text columns)', dup, '—'],
    ['Days with no records', gaps, `out of ${vi(meta.days)} days`],
    ['Attribute changes within an entity', drift, 'ATTRIBUTE columns should be fixed'],
  ];
}

export function SourcePage({ rows, meta, L }: { rows: Row[]; meta: Meta; L: Layout }) {
  const sheets = meta.source === 'sheets';
  const first = rows[0];
  // Example = first non-empty, non-zero value in the data. Columns holding only 0 and 1 are flags: say so.
  const example = (name: string, type: string): string => {
    if (!first) return '—';
    if (type === 'date') return first.date;
    if (type === 'text') return rows.find((r) => (r.d[name] ?? '').trim() !== '')?.d[name] ?? '—';
    if (rows.every((r) => { const v = r.m[name] ?? 0; return v === 0 || v === 1; })) return 'Flag: 1 = yes, 0 = no';
    const hit = rows.find((r) => (r.m[name] ?? 0) !== 0);
    if (!hit) return '0';
    const v = hit.m[name];
    return Number.isInteger(v) ? vi(v) : vi(v, 2);
  };

  return (
    <>
      <div id="row2">
        <ChartCard width={L.a} title="Connection" sub={sheets ? 'Google Sheets API v4' : 'Local CSV file'}>
          <KV items={[
            ['Status', <span className="ok" key="s"><Icon name="circle-check" className="lu-sm" />Connected</span>],
            [sheets ? 'Spreadsheet' : 'File', sheets ? meta.title || '—' : meta.sheet],
            ...(sheets ? [['Tab', meta.sheet || 'First tab'] as [string, ReactNode]] : []),
            ['Rows', vi(meta.count)],
            ['Date range', `${ddmmyyyy(meta.from)} → ${ddmmyyyy(meta.to)}`],
            ['Access', sheets ? 'Service account · read only' : 'File read'],
            ['Refresh', 'Each time the page opens or Refresh is clicked'],
          ]} />
        </ChartCard>
        <ChartCard width={L.b} title="Environment variables" sub="Names only. Values stay on the server and are never shown here">
          <KV items={ENV_NAMES.map((k) => [
            k,
            !sheets ? <span key={k} style={{ color: 'var(--ink3)' }}>not used (CSV)</span>
              : meta.env[k] ? <span className="ok" key={k}><Icon name="check" className="lu-sm" />set</span>
              : <span key={k} style={{ color: 'var(--red)' }}>missing</span>,
          ] as [string, ReactNode])} />
        </ChartCard>
      </div>
      <div id="row3">
        <ChartCard width={L.c + L.d + 14} title="Schema and column roles" sub="Column definitions are in the data dictionary">
          <div className="tscroll">
            <table>
              <thead><tr><th>Column</th><th style={{ textAlign: 'left' }}>Type</th><th style={{ textAlign: 'left' }}>Role</th><th>Example</th></tr></thead>
              <tbody>
                {COLUMNS.map((c) => (
                  <tr key={c.name}>
                    <td>{c.name}</td>
                    <td className="mono" style={{ textAlign: 'left', color: 'var(--ink3)' }}>{c.type}</td>
                    <td style={{ textAlign: 'left' }}><span className="role">{c.role}{c.role === 'ATTRIBUTE' ? ' · MAX' : ''}</span></td>
                    <td style={{ color: 'var(--label2)' }}>{example(c.name, c.type)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
        {/* Data quality card hidden (Rosie 2026-11-22); quality() kept above for later use. */}
      </div>
    </>
  );
}
