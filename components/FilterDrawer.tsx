'use client';
/* Drawer bộ lọc: trượt từ phải, nền sau tối đi, ẩn HOÀN TOÀN khi đóng (CSS #stage.drawer).
   Mọi thay đổi trong drawer là NHÁP — chỉ áp dụng khi bấm "Apply".
   Order (Rosie 2026-12-07): period → operating area → provider → shift → footer. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { defaultFilters, latestStart, spanEnd } from '@/lib/aggregate';
import { ALERT_DIM, FILTER_DIM, LOSS, PRIMARY, SECONDARY, labelOf, lower, metric } from '@/lib/config';
import { DAY, ddmmyyyy, fmt, isoAt, isoToUtc, vi } from '@/lib/format';
import type { Filters, Preset, Row } from '@/lib/types';
import { Icon } from './Icon';
import { DimName } from './charts/Tables';
import { ALARM_CAUSES, alarmCause, causeLabel } from '@/lib/causes';
import { siteName } from '@/lib/sites';

export function FilterDrawer({ open, filters, rows, days, from, onApply, onClose }: {
  open: boolean;
  filters: Filters;
  rows: Row[];
  days: number;
  from: string;
  onApply: (f: Filters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Filters>(filters);
  useEffect(() => {
    if (open) setDraft(filters); // mở drawer = chụp lại bộ lọc đang áp làm nháp
  }, [open, filters]);
  const fromRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');

  const { prim, sec, parent, extra } = useMemo(() => {
    const cnt = new Map<string, number>();
    const par = new Map<string, Set<string>>();
    const ext = new Set<string>();
    /* counts follow the period picked in the drawer, same order as the area chart (Rosie 2026-12-07) */
    const inP = rows.filter((r) => r.t >= draft.from && r.t <= draft.to), AORD = ['North', 'East', 'South', 'West', 'Not recorded'];
    for (const r of rows) {
      if (r.t >= draft.from && r.t <= draft.to) cnt.set(r.d[PRIMARY], (cnt.get(r.d[PRIMARY]) ?? 0) + 1); else if (!cnt.has(r.d[PRIMARY])) cnt.set(r.d[PRIMARY], 0);
      let s = par.get(r.d[SECONDARY]);
      if (!s) par.set(r.d[SECONDARY], (s = new Set()));
      s.add(r.d[PRIMARY]);
      if (FILTER_DIM) ext.add(r.d[FILTER_DIM]);
    }
    const nested = [...par.values()].every((s) => s.size === 1); // mỗi giá trị phụ thuộc đúng một nhóm chính
    return {
      prim: [...cnt].sort((a, b) => b[1] - a[1]),
      sec: [...par.keys()].map((k) => [k, inP.filter((r) => r.d[SECONDARY] === k).length] as [string, number])
        .sort((a, b) => AORD.indexOf(a[0]) - AORD.indexOf(b[0])),
      parent: (k: string) => (nested ? [...(par.get(k) ?? [])][0] : ''),
      extra: [...ext].sort((a, b) => a.localeCompare(b, 'vi')),
    };
  }, [rows, draft.from, draft.to]);

  const more = useMemo(() => {
    const inP = rows.filter((r) => r.t >= draft.from && r.t <= draft.to);
    const cnt = (f: (r: Row) => string) => { const m = new Map<string, number>(); for (const r of inP) { const k = f(r); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
    const ca = cnt(alarmCause), tg = cnt((r) => r.d['Site Response Target']), st = cnt((r) => r.d['LOC #']);
    const area = new Map<string, string>(); for (const r of rows) if (!area.has(r.d['LOC #'])) area.set(r.d['LOC #'], r.d['Operating Area']);
    const TORD = ['90 day / 45 night', '60 all day', '75 all day', '90 all day', '100 all day', '120 all day', 'Not set'];
    return {
      causes: ALARM_CAUSES.map((c) => [c.k, ca.get(c.k) ?? 0] as [string, number]),
      targets: [...tg].sort((a, b) => (TORD.indexOf(a[0]) + 99 * +(TORD.indexOf(a[0]) < 0)) - (TORD.indexOf(b[0]) + 99 * +(TORD.indexOf(b[0]) < 0))),
      sites: [...new Set(rows.map((r) => r.d['LOC #']))].filter(Boolean).map((k) => ({ k, name: siteName(k), area: area.get(k) ?? '', n: st.get(k) ?? 0 }))
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
    };
  }, [rows, draft.from, draft.to]);
  const qq = q.trim().toLowerCase();
  const siteList = [...more.sites.filter((o) => draft.sites.includes(o.k)), ...more.sites.filter((o) => !draft.sites.includes(o.k) && (!qq || o.name.toLowerCase().includes(qq)))].slice(0, 60);

  const set = (p: Partial<Filters>) => setDraft((d) => ({ ...d, ...p }));
  const toggle = (list: string[], k: string) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);
  const idx = (iso: string) => Math.round((isoToUtc(iso) - isoToUtc(from)) / DAY);
  const clamp = (t: number) => Math.max(0, Math.min(days - 1, t));

  /* Length presets keep the chosen start date: pick "1 month", then move the start date and the end follows.
     Months are calendar months (1 Nov + 3 months = 31 Jan). Coming from "All", the window sits at the end of the data. */
  const fixed = (p: Preset): boolean => p === 7 || p === 'm1' || p === 'm3' || p === 'm6' || p === 'm12';
  const maxStart = fixed(draft.preset) ? latestStart(from, draft.preset, days) : draft.to;
  function preset(p: Preset) {
    if (p === 'custom') return fromRef.current?.focus();
    if (p === 'all') return set({ preset: 'all', from: 0, to: days - 1 });
    const last = latestStart(from, p, days);
    const start = draft.preset === 'all' ? last : Math.min(draft.from, last);
    set({ preset: p, from: start, to: spanEnd(from, start, p, days) });
  }
  function date(which: 'from' | 'to', v: string) {
    if (!v) return;
    const t = clamp(idx(v));
    if (!Number.isFinite(t)) return;
    if (which === 'from') {
      if (fixed(draft.preset)) { const start = Math.min(t, latestStart(from, draft.preset, days)); set({ from: start, to: spanEnd(from, start, draft.preset, days) }); }
      else set({ from: Math.min(t, draft.to), preset: draft.preset === 'all' ? 'custom' : draft.preset });
    } else set({ to: Math.max(t, draft.from), preset: 'custom' });
  }

  const presets: [Preset, string][] = [[7, '7 days'], ['m1', '1 month'], ['m3', '3 months'], ['m6', '6 months'], ['m12', '12 months'], ['all', 'All']];
  const lossM = LOSS ? metric(LOSS.metric) : null;

  return (
    <aside id="drawer" role="dialog" aria-label="Filters">
      <div className="dh"><b>Filters</b><button className="ibtn icon" onClick={onClose} aria-label="Close"><Icon name="x" className="lu-sm" /></button></div>

      <div className="fl">Period</div>
      <div className="seg sm" style={{ flexWrap: 'wrap' }}>
        {presets.map(([p, l]) => (
          <button key={String(p)} className={draft.preset === p ? 'on' : undefined} onClick={() => preset(p)}>{l}</button>
        ))}
        <button className={draft.preset === 'custom' ? 'on' : undefined} onClick={() => preset('custom')}>Custom</button>
      </div>
      {/* min/max giao nhau ⇒ trình duyệt tự chặn chọn khoảng ngược */}
      <div className="dates">
        <label>Start date<input ref={fromRef} type="date" value={isoAt(from, draft.from)} min={isoAt(from, 0)} max={isoAt(from, maxStart)}
                             onChange={(e) => date('from', e.target.value)} /></label>
        <label>End date<input type="date" value={isoAt(from, draft.to)} min={isoAt(from, draft.from)} max={isoAt(from, days - 1)}
                              onChange={(e) => date('to', e.target.value)} /></label>
      </div>
      <div className="cs" style={{ marginTop: 7 }}>
        {ddmmyyyy(isoAt(from, draft.from))} → {ddmmyyyy(isoAt(from, draft.to))} · {draft.to - draft.from + 1} days{fixed(draft.preset) ? ' · change the start date to move the window' : ''}
      </div>

      {/* Rosie 2026-12-07: the drawer follows the dashboard as it is now: period, operating area, provider, shift */}
      <div className="fl">Operating area <span style={{ color: 'var(--label3)', fontWeight: 400 }}>{draft.secondary.length ? `(${draft.secondary.length})` : '(all)'}</span></div>
      <div>
        {sec.map(([k, n]) => (
          <button className="cbx" key={k} onClick={() => set({ secondary: toggle(draft.secondary, k) })}>
            <span className={draft.secondary.includes(k) ? 'box on' : 'box'}><Icon name="check" /></span>
            {k}<span className="n">{vi(n)}</span>
          </button>
        ))}
      </div>

      <div className="fl">Provider <span style={{ color: 'var(--label3)', fontWeight: 400 }}>{draft.primary.length ? `(${draft.primary.length})` : '(all)'}</span></div>
      <div>
        {prim.map(([k, n]) => (
          <button className="cbx" key={k} onClick={() => set({ primary: toggle(draft.primary, k) })}>
            <span className={draft.primary.includes(k) ? 'box on' : 'box'}><Icon name="check" /></span>
            <DimName dim={PRIMARY} value={k} /><span className="n">{vi(n)}</span>
          </button>
        ))}
      </div>
      <div className="cs" style={{ marginTop: 7 }}>Incident counts ignore this filter: incidents found by a routine patrol or a call have no provider.</div>

      {FILTER_DIM && (
        <>
          <div className="fl">Shift</div>
          <div className="seg sm">
            {['all', ...extra].map((v) => (
              <button key={v} className={draft.filter === v ? 'on' : undefined} onClick={() => set({ filter: v })}>{v === 'all' ? 'All' : v}</button>
            ))}
          </div>
        </>
      )}

      <div className="fl">Alarm cause <span style={{ color: 'var(--label3)', fontWeight: 400 }}>{draft.causes.length ? `(${draft.causes.length})` : '(all)'}</span></div>
      <div>
        {more.causes.map(([k, n]) => (
          <button className="cbx" key={k} onClick={() => set({ causes: toggle(draft.causes, k) })}>
            <span className={draft.causes.includes(k) ? 'box on' : 'box'}><Icon name="check" /></span>
            {causeLabel(k)}<span className="n">{vi(n)}</span>
          </button>
        ))}
      </div>
      <div className="cs" style={{ marginTop: 7 }}>Incident counts ignore this filter: an incident found by a patrol or a call has no alarm cause.</div>

      <div className="fl">Site response target <span style={{ color: 'var(--label3)', fontWeight: 400 }}>{draft.targets.length ? `(${draft.targets.length})` : '(all)'}</span></div>
      <div>
        {more.targets.map(([k, n]) => (
          <button className="cbx" key={k} onClick={() => set({ targets: toggle(draft.targets, k) })}>
            <span className={draft.targets.includes(k) ? 'box on' : 'box'}><Icon name="check" /></span>
            {k === 'Not set' ? 'Not set' : `${k.replace(' all day', ' min')}${k.includes('night') ? ' min' : ''}`}<span className="n">{vi(n)}</span>
          </button>
        ))}
      </div>

      <div className="fl">Site <span style={{ color: 'var(--label3)', fontWeight: 400 }}>{draft.sites.length ? `(${draft.sites.length})` : '(all)'}</span></div>
      <input className="fin" type="search" placeholder="Search a suburb" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search sites" style={{ width: '100%', marginBottom: 6, flex: '0 0 auto' }} />
      {/* 168 = 6 rows × 28px */}
      <div style={{ maxHeight: 168, overflowY: 'auto', flex: '0 0 auto' }}>
        {siteList.map((o) => (
          <button className="cbx" key={o.k} onClick={() => set({ sites: toggle(draft.sites, o.k) })}>
            <span className={draft.sites.includes(o.k) ? 'box on' : 'box'}><Icon name="check" /></span>
            {o.name}<span className="n">{`${o.area === 'Not recorded' ? '' : o.area + ' · '}${vi(o.n)}`}</span>
          </button>
        ))}
        {!siteList.length && <div className="cs">No site matches</div>}
      </div>

      {LOSS && lossM && (
        <>
          <div className="fl">Only {lower(labelOf(ALERT_DIM))} below threshold</div>
          <button className="cbx" onClick={() => set({ losing: !draft.losing })} style={{ padding: '2px 0' }}>
            <span style={{ fontSize: 13, color: 'var(--label2)' }}>{lossM.label} {LOSS.op} {fmt(lossM.format, LOSS.value)}</span>
            <span className={draft.losing ? 'sw on' : 'sw'}><i /></span>
          </button>
        </>
      )}

      <div className="dfoot">
        <button className="dbtn ghost" onClick={() => setDraft(defaultFilters(days, from))}>Clear</button>
        <button className="dbtn pri" onClick={() => onApply(draft)}>Apply</button>
      </div>
    </aside>
  );
}
