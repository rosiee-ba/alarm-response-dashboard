'use client';
/* Trang dashboard: CHỈ giữ state và bố cục. Toán ở lib/aggregate.ts, hình vẽ ở components/.
   Dữ liệu tải MỘT lần từ /api/data; mọi thao tác lọc chạy trên mảng đã có trong bộ nhớ. */
import { registerSites, siteName } from '@/lib/sites';
import { causeLabel } from '@/lib/causes';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FilterDrawer } from '@/components/FilterDrawer';
import { ExportModal } from '@/components/ExportModal';
import { GreetBar, type Chip } from '@/components/GreetBar';
import { KpiBand } from '@/components/KpiBand';
import { Shell } from '@/components/Shell';
import { Sidebar, navItems } from '@/components/Sidebar';
import { Tip } from '@/components/Tip';
import { TopBar } from '@/components/TopBar';
import { DimPage } from '@/components/pages/DimPage';
import { OverviewPage } from '@/components/pages/OverviewPage';
import { SourcePage } from '@/components/pages/SourcePage';
import { GuidePage } from '@/components/pages/GuidePage';
import { LeadershipBands, ManagerDraftPage } from '@/components/pages/LeadershipPage';
import { ManagementFlow, ManagementPage } from '@/components/pages/InsightPages';
import { InsightsSummary } from '@/components/pages/InsightsSummary';
import { SafeDivePage } from '@/components/pages/SafeDivePage';
import { SpendDivePage } from '@/components/pages/SpendDivePage';
import { DeepDivePage } from '@/components/pages/DeepDivePage';
import { CapacityPage, SitesPage, CoverPage, FaultsPage, OverviewStory, PAGE_CARDS, ResponsePage, WhatIfPage, WhenPage } from '@/components/pages/InsightPages';
import { ALERT_DIM, FILTER_DIM, PRIMARY, SECONDARY, labelOf, lower } from '@/lib/config';
import { alertTotal, alerts as alertsOf, applyFilters, defaultFilters, filterCount, latestStart, prevRows, prevWindow, type Alert } from '@/lib/aggregate';
import { clockOf, ddmm, isoAt, vi } from '@/lib/format';
import { SIDE_RAIL, SIDE_WIDE, layout } from '@/lib/tokens';
import { applyXF, toggleXF, type XCtx, type XF } from '@/lib/crossfilter';
import type { DataErr, DataOk, Filters, Grain, Meta, PageId, Row } from '@/lib/types';

type Load = 'loading' | 'error' | 'ready';

export default function DashboardPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [load, setLoad] = useState<Load>('loading');
  const [err, setErr] = useState<DataErr | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [filters, setFilters] = useState<Filters>(() => defaultFilters(0));
  const [page, setPage] = useState<PageId>('leadership') /* opens on Executive summary (Rosie 2026-12-07) */;
  /* /dashboard?page=guide opens How it works: the public cover links there (Rosie 2026-12-08) */
  useEffect(() => { if (new URLSearchParams(location.search).get('page') === 'guide') setPage('guide'); }, []);
  const [grain, setGrain] = useState<Grain>('month');
  const [rail, setRail] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [drawer, setDrawer] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pop, setPop] = useState<'notif' | 'acct' | null>(null);
  const [xf, setXf] = useState<XF[]>([]);
  const [askReload, setAskReload] = useState(false);
  const allowUnload = useRef(false);

  const fetchData = useCallback(async (first: boolean) => {
    if (first) setLoad('loading');
    else setSyncing(true);
    try {
      const res = await fetch('/api/data', { cache: 'no-store' });
      const json = (await res.json()) as DataOk | DataErr;
      if ('error' in json) throw json;
      registerSites(json.rows);
      setRows(json.rows);
      setMeta(json.meta);
      // khoảng ngày mặc định tính từ NGÀY CUỐI TRONG DỮ LIỆU, không phải từ hôm nay
      /* every page opens on the same period, the last 12 months, so a number reads the same on each page (Rosie 2026-12-07) */
      if (first) setFilters({ ...defaultFilters(json.meta.days, json.meta.from), preset: 'm12', from: latestStart(json.meta.from, 'm12', json.meta.days), to: json.meta.days - 1 });
      setErr(null);
      setLoad('ready');
    } catch (e) {
      setErr(e && typeof e === 'object' && 'error' in e ? (e as DataErr) : { error: e instanceof Error ? e.message : 'Could not reach /api/data' });
      if (first) setLoad('error');
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => { void fetchData(true); }, [fetchData]);

  /* Two windows side by side: date filters and click-to-filter selections stay in sync between open dashboard windows
     (same browser). A new window asks the others for their state once its data has loaded. */
  const chan = useRef<BroadcastChannel | null>(null);
  const synced = useRef<string | null>(null);
  const stateRef = useRef({ xf, filters });
  stateRef.current = { xf, filters };
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const c = new BroadcastChannel('patrol-dashboard-filters');
    chan.current = c;
    c.onmessage = (e: MessageEvent) => {
      const m = e.data as { type: 'hello' } | { type: 'state'; xf: XF[]; filters: Filters };
      if (m.type === 'hello') { if (synced.current !== null) c.postMessage({ type: 'state', ...stateRef.current }); return; }
      synced.current = JSON.stringify({ xf: m.xf, filters: m.filters });
      setXf(m.xf); setFilters(m.filters);
    };
    return () => { c.close(); chan.current = null; };
  }, []);
  useEffect(() => {
    if (load !== 'ready') return;
    const s = JSON.stringify({ xf, filters });
    if (synced.current === null) {
      synced.current = s;
      let fresh = false;
      try { fresh = sessionStorage.getItem('fresh-reload') === '1'; sessionStorage.removeItem('fresh-reload'); } catch { /* private mode */ }
      if (fresh) chan.current?.postMessage({ type: 'state', xf, filters }); else chan.current?.postMessage({ type: 'hello' });
      return;
    }
    if (s === synced.current) return;
    synced.current = s;
    chan.current?.postMessage({ type: 'state', xf, filters });
  }, [xf, filters, load]);

  useEffect(() => {
    if (document.documentElement.dataset.theme === 'dark') setTheme('dark');
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setDrawer(false); setExporting(false); setPop(null); } };
    const onClick = (e: MouseEvent) => { if (!(e.target as Element).closest?.('.wrap')) setPop(null); };
    addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => { removeEventListener('keydown', onKey); document.removeEventListener('click', onClick); };
  }, []);

  function toggleTheme() {
    const t = theme === 'light' ? 'dark' : 'light';
    setTheme(t);
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('theme', t); } catch { /* chế độ riêng tư: bỏ qua */ }
  }

  const base = useMemo(() => applyFilters(rows, filters), [rows, filters]);
  const filtered = useMemo(() => applyXF(base, xf), [base, xf]);
  /* same filters and chart clicks over every date: the Leadership page needs earlier months (rolling windows, last year) */
  /* deep dives (Rosie 2026-12-03): history without a chart's own click, and the group list without deep-dive clicks */
  const histBase = useMemo(() => applyFilters(rows, { ...filters, from: 0, to: Number.MAX_SAFE_INTEGER }), [rows, filters]);
  const hist = useMemo(() => applyXF(histBase, xf), [histBase, xf]);
  const histFor = useCallback((chart: string) => applyXF(histBase, xf, chart), [histBase, xf]);
  const periodMonths = useMemo(() => [...new Set(base.map((r) => r.date.slice(0, 7)))].sort(), [base]);
  const ddGroupRows = useMemo(() => applyXF(base, xf.filter((sl) => !sl.chart.startsWith('dd-'))), [base, xf]);
  const prevBase = useMemo(() => prevRows(rows, filters, meta?.from ?? ''), [rows, filters, meta]);
  const prev = useMemo(() => applyXF(prevBase, xf), [prevBase, xf]);
  /* Incident measures ignore provider and work-type filters: an incident found on a routine patrol or by a call has
     no patrol provider, so filtering by provider would keep only the dispatched ones (detection rate would read 100%). */
  const NO_INC = ['Provider', 'Work Type', 'KPI Met', 'KPI Measured', 'Contractor Alarm'];
  const incXf = useMemo(() => xf.map((s) => ({ ...s, conds: s.conds.filter(([c]) => !NO_INC.includes(c)) })).filter((s) => s.conds.length), [xf]);
  const incFilters = useMemo(() => ({ ...filters, primary: NO_INC.includes(PRIMARY) ? [] : filters.primary,
    secondary: NO_INC.includes(SECONDARY) ? [] : filters.secondary, filter: FILTER_DIM && NO_INC.includes(FILTER_DIM) ? 'all' : filters.filter,
    causes: [] /* an incident found by a patrol or a call has no alarm cause */ }), [filters]);
  const incBase = useMemo(() => applyFilters(rows, incFilters), [rows, incFilters]);
  /* bases without chart clicks are memoised apart, so an incident click only re-runs the cheap click filter (Rosie 2026-12-07: How found felt slow) */
  const incHistBase = useMemo(() => applyFilters(rows, { ...incFilters, from: 0, to: Number.MAX_SAFE_INTEGER }), [rows, incFilters]);
  const incHist = useMemo(() => applyXF(incHistBase, incXf), [incHistBase, incXf]);
  const incRows = useMemo(() => applyXF(incBase, incXf), [incBase, incXf]);
  const incPrevBase = useMemo(() => prevRows(rows, incFilters, meta?.from ?? ''), [rows, incFilters, meta]);
  const incPrev = useMemo(() => applyXF(incPrevBase, incXf), [incPrevBase, incXf]);
  const x: XCtx = useMemo(() => ({
    xf,
    rowsFor: (chart: string) => applyXF(base, xf, chart),
    sel: (chart: string) => xf.find((s) => s.chart === chart),
    toggle: (s: XF) => setXf((l) => toggleXF(l, s)),
  }), [base, xf]);
  const pw = useMemo(() => (meta ? prevWindow(filters, meta.from) : null), [filters, meta]);
  const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
  /* whole calendar months → "Prev. Oct 25–Mar 26" (short, fits the card on one line); otherwise days with dates */
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthsLabel = (a: string, b: string) => {
    const end = new Date(Date.UTC(+b.slice(0, 4), +b.slice(5, 7), 0)).getUTCDate();
    if (a.slice(8) !== '01' || +b.slice(8) !== end) return null;
    const m = (s: string) => `${MON3[+s.slice(5, 7) - 1]} ${s.slice(2, 4)}`;
    if (a.slice(0, 7) === b.slice(0, 7)) return m(a);
    return a.slice(0, 4) === b.slice(0, 4) ? `${MON3[+a.slice(5, 7) - 1]}–${m(b)}` : `${m(a)}–${m(b)}`;
  };
  const prevLabel = pw && meta
    ? (() => { const a = isoAt(meta.from, pw.a), b = isoAt(meta.from, pw.b); const ml = monthsLabel(a, b); const dm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`; return ml ? `Prev. ${ml}` : a.slice(0, 4) === b.slice(0, 4) ? `Prev. ${dm(a)}–${dm(b)}/${b.slice(2, 4)}` : `Prev. ${dmy(a)}–${dmy(b)}`; })()
    : 'Previous period';
  const curDays = filters.to - filters.from + 1;
  const al = useMemo(() => alertsOf(filtered, rows), [filtered, rows]);
  const L = useMemo(() => layout(rail ? SIDE_RAIL : SIDE_WIDE), [rail]);
  const days = meta?.days ?? 0;
  const from = meta?.from ?? '2000-01-01';
  const hourSel = xf.flatMap((s) => s.conds).find(([c]) => c === 'Hour');
  const env = { from, a: filters.from, b: filters.to, hour: hourSel ? Number(hourSel[1]) : undefined, inc: incRows };
  const penv = { from, a: pw?.a ?? 0, b: pw?.b ?? -1, hour: env.hour, inc: incPrev };

  const items = navItems({
    alerts: alertTotal(al),
    primary: new Set(rows.map((r) => r.d[PRIMARY])).size,
    secondary: new Set(rows.map((r) => r.d[SECONDARY])).size,
  });
  const current = items.find((p) => p.id === page) ?? items[0];

  /* Leadership compares year on year: opening it sets the last 12 months (vs the 12 months before) */
  const go = (p: PageId) => {
    setPage(p); setPop(null);
    /* a filter set by opening the Manager draft from the risk table does not follow you back to Leadership */
    if (p === 'leadership') setXf((l) => l.filter((s) => s.chart !== 'drill'));
    /* filters are kept as set when coming back (Rosie 2026-12-08); the default period is already 12 months */
    const b = document.getElementById('body'); if (b) scrollAt.current[page] = b.scrollTop;
  };
  /* each page reopens where it was scrolled to */
  const scrollAt = useRef<Record<string, number>>({});
  useEffect(() => { const b = document.getElementById('body'); if (b) b.scrollTop = scrollAt.current[page] ?? 0; }, [page]);
  const toggleIn = (list: string[], k: string) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);
  function onToggle(dim: string, key: string) {
    if (dim === PRIMARY) setFilters((f) => ({ ...f, primary: toggleIn(f.primary, key) }));
    else if (dim === SECONDARY) setFilters((f) => ({ ...f, secondary: toggleIn(f.secondary, key) }));
  }
  function onAlert(a: Alert) {
    setPop(null);
    if (!a.keys.length) return;
    // bấm cảnh báo = lọc tới đúng các nhóm đó + nhảy sang trang của dimension đó
    if (ALERT_DIM === PRIMARY) { setFilters((f) => ({ ...f, primary: a.keys, secondary: [] })); setPage('primary'); }
    else { setFilters((f) => ({ ...f, secondary: a.keys, primary: [] })); setPage('secondary'); }
  }
  /* Reload guard: a page reload resets every filter. When filters differ from the default, F5 / Cmd+R / Ctrl+R open
     a Yes/No dialog; the browser's own reload button can only show the browser's standard "Reload site?" prompt. */
  const dirty = load === 'ready' && (xf.length > 0 || JSON.stringify(filters) !== JSON.stringify(defaultFilters(days, meta?.from)));
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isReload = e.key === 'F5' || ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'r');
      if (isReload && dirtyRef.current) { e.preventDefault(); setAskReload(true); }
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (dirtyRef.current && !allowUnload.current) { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('keydown', onKey);
    addEventListener('beforeunload', onUnload);
    return () => { removeEventListener('keydown', onKey); removeEventListener('beforeunload', onUnload); };
  }, []);
  function confirmReload() {
    allowUnload.current = true;
    try { sessionStorage.setItem('fresh-reload', '1'); } catch { /* private mode */ }
    location.reload();
  }
  const reset = () => { setFilters(defaultFilters(days, meta?.from)); setXf([]); setPop(null); };

  const chips: Chip[] = [
    ...filters.primary.map((k) => ({ key: 'p' + k, label: k, remove: () => onToggle(PRIMARY, k) })),
    ...filters.secondary.map((k) => ({ key: 's' + k, label: k, remove: () => onToggle(SECONDARY, k) })),
    ...(FILTER_DIM && filters.filter !== 'all' ? [{ key: 'f', label: filters.filter, remove: () => setFilters((f) => ({ ...f, filter: 'all' })) }] : []),
    ...(filters.losing ? [{ key: 'l', label: 'Below threshold', remove: () => setFilters((f) => ({ ...f, losing: false })) }] : []),
    ...filters.sites.map((k) => ({ key: 'site' + k, label: siteName(k), remove: () => setFilters((f) => ({ ...f, sites: f.sites.filter((v) => v !== k) })) })),
    ...filters.targets.map((k) => ({ key: 'tg' + k, label: `Target ${k}`, remove: () => setFilters((f) => ({ ...f, targets: f.targets.filter((v) => v !== k) })) })),
    ...filters.causes.map((k) => ({ key: 'ca' + k, label: `Cause: ${causeLabel(k)}`, remove: () => setFilters((f) => ({ ...f, causes: f.causes.filter((v) => v !== k) })) })),
    ...xf.map((s) => ({ key: 'x' + s.chart, label: s.label, remove: () => setXf((l) => l.filter((y) => y.chart !== s.chart)) })),
  ];
  const n = filters.to - filters.from + 1;
  const period = filters.preset === 'custom' ? `${n} days (custom)` : filters.preset === 'all' ? `All ${n} days` : filters.preset === 'm1' ? `1 month (${n} days)` : filters.preset === 'm3' ? `3 months (${n} days)` : filters.preset === 'm6' ? `6 months (${n} days)` : filters.preset === 'm12' ? `12 months (${n} days)` : `${n} days`;
  const context = meta
    ? `${period} (${ddmm(isoAt(from, filters.from))} → ${ddmm(isoAt(from, filters.to))})`
    : 'Loading data';

  const isSource = page === 'source' || page === 'guide';
  let body: ReactNode;
  if (load === 'loading') {
    body = <div id="row2"><div className="card empty" style={{ flex: 1 }}><span className="spin" style={{ marginBottom: 10 }} />Loading data…</div></div>;
  } else if (load === 'error' || !meta) {
    body = (
      <div id="row2">
        <div className="card empty" style={{ flex: 1 }}>
          <div className="err" style={{ maxWidth: 560 }}>
            <b>Could not load data</b>
            {err?.error}
            {err?.hint && <div style={{ marginTop: 6 }}>{err.hint}</div>}
            <button onClick={() => void fetchData(true)}>Retry</button>
          </div>
        </div>
      </div>
    );
  } else if (isSource) {
    body = page === 'guide' ? <GuidePage rows={filtered} /* same period and filters as the other pages (Rosie 2026-12-07) */ /> : <SourcePage rows={rows} meta={meta} L={L} />;
  } else if (!filtered.length) {
    body = (
      <>
        <KpiBand rows={[]} prev={prev} kpiW={L.kpiW} from={from} prevLabel={prevLabel} curDays={curDays} prevDays={pw?.days ?? 0} cards={PAGE_CARDS[page]} env={env} penv={penv} />
        <div id="row2"><div className="card empty" style={{ flex: 1 }}><b>No rows match the filters</b>Widen the date range or select “Clear all”.</div></div>
        <div id="row3" />
      </>
    );
  } else {
    const common = { rows: filtered, L, param: filters.param, grain, onGrain: setGrain, from, onToggle };
    body = (
      <>
        {page === 'management' && <ManagementFlow rows={filtered} prev={prev} prevLabel={prevLabel} hasPrev={prev.length > 0} w={L.innerW} />}
        {page === 'insights' && <InsightsSummary rows={filtered} prev={prev} inc={incRows} prevLabel={prevLabel} hasPrev={prev.length > 0} />}
        {page !== 'leadership' && page !== 'management' && page !== 'insights' && <KpiBand rows={filtered} prev={prev} kpiW={L.kpiW} from={from} prevLabel={prevLabel} curDays={curDays} prevDays={pw?.days ?? 0} cards={PAGE_CARDS[page]} env={env} penv={penv} />}
        {page === 'leadership' && <LeadershipBands rows={filtered} prev={prev} inc={incRows} incPrev={incPrev} hist={hist} prevLabel={prevLabel} hasPrev={prev.length > 0} env={env} L={L} x={x} incFor={(chart) => applyXF(incBase, incXf, chart)}
          deep={{ time: <DeepDivePage rows={filtered} hist={hist} histAll={histBase} periodMonths={periodMonths} groupRows={ddGroupRows} histFor={histFor} L={{ ...L, innerW: L.innerW - 26 }} x={x} />,
                  money: <SpendDivePage rows={filtered} hist={hist} histFor={histFor} L={{ ...L, innerW: L.innerW - 26 }} x={x} />,
                  safe: <SafeDivePage rows={filtered} inc={incRows} incFor={(chart) => applyXF(incBase, incXf, chart)} L={{ ...L, innerW: L.innerW - 26 }} x={x} /> }} />}
        {/* earlier Leadership charts: LeadershipPage in components/pages/LeadershipPage.tsx (kept, not shown) */}
        {page === 'mgrdraft' && <ManagerDraftPage rows={filtered} hist={hist} L={L} x={x} incFor={(chart) => applyXF(incBase, incXf, chart)} />}
        {page === 'management' && <ManagementPage rows={filtered} L={L} x={x} grain={grain} onGrain={setGrain} from={from} range={[filters.from, filters.to]} />}
        {page === 'home' && <OverviewStory rows={filtered} L={L} x={x} param={filters.param} grain={grain} onGrain={setGrain} from={from} range={[filters.from, filters.to]} />}
        {page === 'primary' && <DimPage {...common} dim={PRIMARY} />}
        {page === 'secondary' && <DimPage {...common} dim={SECONDARY} />}
        {page === 'when' && <WhenPage rows={filtered} L={L} />}
        {page === 'response' && <ResponsePage rows={filtered} L={L} x={x} grain={grain} onGrain={setGrain} from={from} range={[filters.from, filters.to]} />}
        {page === 'capacity' && <CapacityPage rows={filtered} L={L} x={x} />}
        {page === 'sites' && <SitesPage rows={filtered} L={L} x={x} />}
        {page === 'whatif' && <WhatIfPage rows={filtered} L={L} />}
        {page === 'cover' && <CoverPage rows={filtered} L={L} />}
        {page === 'faults' && <FaultsPage rows={filtered} L={L} x={x} />}
      </>
    );
  }

  const stageClass = [rail && 'rail', drawer && 'drawer', exporting && 'modal'].filter(Boolean).join(' ');

  return (
    <>
      <Shell className={stageClass}>
        <Sidebar items={items} page={page} onPage={go} onRail={() => setRail((v) => !v)}
                 shown={filtered.length} total={rows.length}
                 note={meta ? `${vi(days)} days of data` : '—'}
                 theme={theme} onTheme={toggleTheme} onReset={reset}
                 acctOpen={pop === 'acct'} onAcct={() => setPop((p) => (p === 'acct' ? null : 'acct'))} />
        <main id="main">
          <TopBar icon={current.icon} label={current.label}
                  synced={meta ? clockOf(meta.fetchedAt) : '—'} syncing={syncing} onRefresh={() => void fetchData(false)}
                  alerts={al} notifOpen={pop === 'notif'} onNotif={() => setPop((p) => (p === 'notif' ? null : 'notif'))} onAlert={onAlert}
                  onExport={() => { setDrawer(false); setPop(null); setExporting(true); }}
                  onDrawer={() => { setExporting(false); setPop(null); setDrawer(true); }}
                  filterCount={filterCount(filters)} />
          <div id="body" className={[isSource ? 'nokpi' : '', page === 'leadership' ? 'scroll' : ''].filter(Boolean).join(' ') || undefined}>
            <GreetBar context={context} chips={chips} onClear={reset}
                      summary={undefined} />
            {body}
          </div>
        </main>
        <div id="scrim" onClick={() => setDrawer(false)} />
        <FilterDrawer open={drawer} filters={filters} rows={rows} days={Math.max(1, days)} from={from}
                      onApply={(f) => { setFilters(f); setDrawer(false); }} onClose={() => setDrawer(false)} />
        <ExportModal open={exporting} filtered={filtered} rows={rows} filters={filters} days={Math.max(1, days)} from={from}
                     onClose={() => setExporting(false)} />
      </Shell>
      {askReload && (
        <div className="rmodal" onClick={(e) => { if (e.target === e.currentTarget) setAskReload(false); }}>
          <div className="sheet rsheet" role="dialog" aria-label="Reload page">
            <div className="sh"><b>Reload the page?</b></div>
            <div className="sb"><p style={{ fontSize: 13, color: 'var(--ink2)', lineHeight: 1.5, margin: '10px 0 6px' }}>Reloading resets all filters to the default view (last 6 months, no selections).</p></div>
            <div className="sf">
              <span className="cs" />
              <button className="dbtn ghost" onClick={() => setAskReload(false)}>No</button>
              <button className="dbtn pri" onClick={confirmReload}>Yes, reload</button>
            </div>
          </div>
        </div>
      )}
      <Tip />
    </>
  );
}
