'use client';
/* Insights and next steps (Rosie 2026-11-27): one page that brings together what the Executive overview and the
   Operations review show, and the decisions they point to. Every number is counted live from the selected period;
   each next step appears only when the finding behind it holds. Next steps are proposals for Rosie to confirm. */
import type { ReactNode } from 'react';
import { fmt, pct, vi } from '@/lib/format';
import { siteName } from '@/lib/sites';
import { isIncident } from '@/lib/causes';
import type { Row } from '@/lib/types';

const sum = (rs: Row[], c: string) => rs.reduce((a, r) => a + (r.m[c] ?? 0), 0);
const ratio = (n: number, d: number) => (d ? n / d : NaN);
const measured = (rs: Row[]) => rs.filter((r) => (r.m['KPI Measured'] ?? 0) > 0);
const kpi = (rs: Row[]) => { const m = measured(rs); return { rate: ratio(sum(m, 'KPI Met'), m.length), n: m.length }; };
const ext = (rs: Row[]) => rs.filter((r) => (r.m['Contractor Alarm'] ?? 0) > 0);
const cost = (rs: Row[]) => ext(rs).reduce((a, r) => a + (r.m['Invoice Amount (ex GST)'] ?? 0), 0);
const TARGET = 0.8, MINN = 20;
const PROVS = ['Internal', 'Patis', 'Ozy'], AREAS = ['North', 'East', 'South', 'West'];

type Insight = { key: string; tag: 'Response' | 'Cost' | 'Safety' | 'Workload'; head: ReactNode; detail: string; page: string };
type Step = { key: string; action: string; owner: string; when: string; track: string; from: string };

export function InsightsSummary({ rows, prev, inc, prevLabel, hasPrev }: { rows: Row[]; prev: Row[]; inc: Row[]; prevLabel: string; hasPrev: boolean }) {
  const period = prevLabel.replace(/^Prev\.\s*/, '');
  const d = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) > 0);
  const k = kpi(rows), kp = kpi(prev);
  const ins: Insight[] = [], steps: Step[] = [];

  /* 1 · KPI against target */
  if (k.n >= MINN) {
    const gap = TARGET - k.rate, ch = hasPrev && kp.n >= MINN ? k.rate - kp.rate : NaN;
    ins.push({ key: 'kpi', tag: 'Response', page: 'Executive overview',
      head: <>KPI met <b>{pct(k.rate, 0)}</b>{gap > 0.005 ? <>, <b className="bad">{vi(gap * 100, 0)} pts</b> below the 80% target</> : ', at or above the 80% target'}</>,
      detail: Number.isFinite(ch) ? `${Math.abs(ch) < 0.01 ? 'No change' : `${ch > 0 ? 'Up' : 'Down'} ${vi(Math.abs(ch) * 100, 0)} pts`} vs ${period} · ${vi(k.n)} dispatches with a KPI result` : `${vi(k.n)} dispatches with a KPI result` });
  }
  /* 2 · providers: lowest KPI and its share of external spend */
  const prov = PROVS.map((p) => { const rs = d.filter((r) => r.d['Provider'] === p); return { p, k: kpi(rs), paid: cost(rs) }; }).filter((o) => o.k.n >= MINN).sort((a, b) => a.k.rate - b.k.rate);
  const paidAll = cost(rows);
  /* compare the weakest external provider with the other external one, since this finding is about spend */
  const low = prov.find((o) => o.p !== 'Internal'), best = [...prov].reverse().find((o) => o.p !== 'Internal' && o.p !== low?.p);
  if (low && low.p !== 'Internal' && paidAll > 0) {
    ins.push({ key: 'prov', tag: 'Cost', page: 'Executive overview',
      head: <><b>{low.p}</b> takes <b>{pct(ratio(low.paid, paidAll), 0)}</b> of external spend at <b className="bad">{pct(low.k.rate, 0)}</b> KPI met</>,
      detail: `${best && best.p !== low.p ? `${best.p} reaches ${pct(best.k.rate, 0)}` : ''}${best && best.p !== low.p ? ' · ' : ''}External spend ${fmt('money', paidAll)}` });
    steps.push({ key: 'prov', action: `Review ${low.p}'s performance against the contract and agree an improvement plan`, owner: 'Manager, Security Operations', when: 'Next contract meeting', track: `${low.p} KPI met (now ${pct(low.k.rate, 0)})`, from: 'prov' });
  }
  /* 3 · weakest area × provider */
  const cells = AREAS.flatMap((a) => PROVS.map((p) => ({ a, p, k: kpi(d.filter((r) => r.d['Operating Area'] === a && r.d['Provider'] === p)) }))).filter((c) => c.k.n >= MINN).sort((u, v) => u.k.rate - v.k.rate);
  const wc = cells[0];
  if (wc && wc.k.rate < TARGET) {
    const same = cells.filter((c) => c.p === wc.p).slice(-1)[0];
    ins.push({ key: 'cell', tag: 'Response', page: 'Executive overview',
      head: <><b>{wc.a} × {wc.p}</b> is the weakest group at <b className="bad">{pct(wc.k.rate, 0)}</b></>,
      detail: `${vi(wc.k.n)} dispatches with a KPI result${same && same.a !== wc.a ? ` · ${wc.p} in ${same.a}: ${pct(same.k.rate, 0)}` : ''}` });
    steps.push({ key: 'cell', action: wc.p === 'Internal' ? `Check internal car coverage and travel times in ${wc.a}` : `Ask ${wc.p} for a ${wc.a} recovery plan; consider moving ${wc.a} jobs to a better-performing provider`, owner: wc.p === 'Internal' ? 'Manager, Security Operations' : 'Manager, then Head of PS&EM to decide', when: 'Within 30 days', track: `${wc.a} × ${wc.p} KPI met (now ${pct(wc.k.rate, 0)})`, from: 'cell' });
  }
  /* 4 · largest day-to-night fall */
  const sh = PROVS.map((p) => { const rs = d.filter((r) => r.d['Provider'] === p); return { p, day: kpi(rs.filter((r) => r.d['Shift'] === 'Day')), night: kpi(rs.filter((r) => r.d['Shift'] === 'Night')) }; })
    .filter((o) => o.day.n >= MINN && o.night.n >= MINN).sort((u, v) => (v.day.rate - v.night.rate) - (u.day.rate - u.night.rate));
  const nd = sh[0];
  if (nd && nd.day.rate - nd.night.rate >= 0.1) {
    ins.push({ key: 'night', tag: 'Response', page: 'Operations review',
      head: <><b>{nd.p} at night</b>: KPI met <b className="bad">{pct(nd.night.rate, 0)}</b> vs {pct(nd.day.rate, 0)} by day</>,
      detail: `${vi(nd.night.n)} night dispatches with a KPI result` });
    steps.push({ key: 'night', action: nd.p === 'Internal' ? 'Review the night roster: number and placement of internal cars 6pm to 6am' : `Raise night response with ${nd.p}`, owner: 'Manager, Security Operations', when: 'Next roster review', track: `${nd.p} night KPI met (now ${pct(nd.night.rate, 0)})`, from: 'night' });
  }
  /* 5 · incidents not found by an alarm, and the site with the most */
  const incs = inc.filter((r) => isIncident(r)), byAlarm = incs.filter((r) => (r.m['Alarm Record'] ?? 0) > 0).length;
  const noAl = new Map<string, Row[]>();
  for (const r of incs.filter((x) => !(x.m['Alarm Record'] ?? 0))) { const kk = r.d['LOC #']; const l = noAl.get(kk); if (l) l.push(r); else noAl.set(kk, [r]); }
  const site = [...noAl.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  if (incs.length >= MINN) {
    ins.push({ key: 'det', tag: 'Safety', page: 'Executive overview',
      head: <>Alarms found <b>{pct(ratio(byAlarm, incs.length), 0)}</b> of incidents; <b className="bad">{vi(incs.length - byAlarm)}</b> were found by patrol or call</>,
      detail: site ? `${siteName(site[0])} (${site[1][0].d['Operating Area']}): ${vi(site[1].length)} incidents, none raised by an alarm` : `${vi(incs.length)} incidents in the period` });
    if (site && site[1].length >= 5) steps.push({ key: 'det', action: `Survey alarm coverage at ${siteName(site[0])} and the other sites where patrols find incidents`, owner: 'Head of PS&EM with site owners', when: 'Within 90 days', track: `Alarm detection rate (now ${pct(ratio(byAlarm, incs.length), 0)})`, from: 'det' });
  }
  /* 6 · workload: alarms with no cause, and staff on site */
  const al = rows.filter((r) => (r.m['Alarm Record'] ?? 0) > 0);
  const noCause = al.filter((r) => r.d['Contributing Cause'] === 'Misc - No cause apparent');
  const staff = al.filter((r) => r.d['Contributing Cause'] === 'Staff Onsite');
  if (al.length >= MINN) {
    ins.push({ key: 'work', tag: 'Workload', page: 'Operations review',
      head: <><b>{pct(ratio(noCause.length, al.length), 0)}</b> of alarms had no apparent cause and <b>{pct(ratio(staff.length, al.length), 0)}</b> came from staff on site</>,
      detail: `${vi(al.length)} alarms · ${pct(ratio(sum(rows, 'Alarm Dispatch'), sum(rows, 'SRO Alarm')), 0)} of SRO-handled alarms needed a patrol` });
    if (noCause.length >= MINN) steps.push({ key: 'nc', action: 'Check sensor sensitivity and maintenance where alarms repeat with no cause', owner: 'Manager with the technical team', when: 'Within 90 days', track: `Alarms with no apparent cause (now ${vi(noCause.length)})`, from: 'work' });
    if (staff.length >= MINN) steps.push({ key: 'st', action: 'Remind site staff and contractors to tell the SRC before entering or leaving a site', owner: 'Manager, Security Operations', when: 'Within 30 days', track: `Alarms from staff on site (now ${vi(staff.length)})`, from: 'work' });
  }

  return (
    <div id="insum">
      <section className="card ins-col">
        <div className="ins-h"><h3>What the data says</h3><span>{`${vi(ins.length)} findings · counted for the selected period`}</span></div>
        <div className="ins-list">
          {ins.map((o) => (
            <div key={o.key} className="ins-item">
              <span className={`ins-tag t-${o.tag.toLowerCase()}`}>{o.tag}</span>
              <div className="ins-body"><div className="ins-head">{o.head}</div><div className="ins-det">{o.detail}<span className="ins-src">{` · ${o.page}`}</span></div></div>
            </div>
          ))}
          {!ins.length && <div className="ins-empty">Too few results in this period for findings. Choose a longer period.</div>}
        </div>
      </section>
      <section className="card ins-col wide">
        <div className="ins-h"><h3>Decisions and next steps</h3><span>Proposed · each appears only while its finding holds</span></div>
        <table className="ins-tab">
          <colgroup><col style={{ width: '5%' }} /><col style={{ width: '37%' }} /><col style={{ width: '22%' }} /><col style={{ width: '15%' }} /><col style={{ width: '21%' }} /></colgroup>
          <thead><tr><th>#</th><th>Next step</th><th>Owner</th><th>When</th><th>How we track it</th></tr></thead>
          <tbody>
            {steps.map((s, i) => (
              <tr key={s.key}><td className="n">{i + 1}</td><td className="a">{s.action}</td><td>{s.owner}</td><td className="w">{s.when}</td><td>{s.track}</td></tr>
            ))}
            {!steps.length && <tr><td colSpan={5} className="ins-empty">No next steps for this period.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
