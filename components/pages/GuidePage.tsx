'use client';
/* "How it works" page: the alarm response process drawn as an animated isometric scene, revealed one step at a time
   (Rosie 2026-11-25). It opens on the alarm notification only; the arrow shows the next step (SRC with its three
   outcomes, then patrol, on site, inspection, KPI result) and the restart button starts again. The step box says the
   role of the step, what it shows and how it is counted. Numbers are counted from the same rows as the dashboard
   (full data period, no filters). Previous version: log/GuidePage_v2_backup.tsx.txt. */
import { useMemo, useState, type ReactNode } from 'react';
import type { Row } from '@/lib/types';

type StepId = 'received' | 'protocol' | 'sro' | 'noPatrol' | 'dispatch' | 'onsite' | 'inspect' | 'result';

const fmt = (n: number) => n.toLocaleString('en-AU', { maximumFractionDigits: 0 });
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '–');
function median(v: number[]) {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/* ---------- isometric helpers (screen px; x runs right-down, y runs left-down, z up) ---------- */
type Pt = [number, number];
const K = 0.866;
const P = (o: Pt, x: number, y: number, z = 0): Pt => [o[0] + (x - y) * K, o[1] + (x + y) * 0.5 - z];
const pts = (a: Pt[]) => a.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

function Box({ o, x, y, z = 0, w, d, h, c = '' }: { o: Pt; x: number; y: number; z?: number; w: number; d: number; h: number; c?: string }) {
  const p = (X: number, Y: number, Z: number) => P(o, X, Y, Z);
  return (
    <g className={`ib ${c}`}>
      <polygon className="fl" points={pts([p(x, y + d, z), p(x + w, y + d, z), p(x + w, y + d, z + h), p(x, y + d, z + h)])} />
      <polygon className="fr" points={pts([p(x + w, y, z), p(x + w, y + d, z), p(x + w, y + d, z + h), p(x + w, y, z + h)])} />
      <polygon className="ft" points={pts([p(x, y, z + h), p(x + w, y, z + h), p(x + w, y + d, z + h), p(x, y + d, z + h)])} />
    </g>
  );
}
function Plat({ o, L }: { o: Pt; L: number }) {
  return (
    <g>
      <ellipse cx={o[0]} cy={o[1] + 14} rx={L * 0.95} ry={L * 0.36} className="ishadow" />
      <Box o={o} x={-L / 2} y={-L / 2} w={L} d={L} h={10} c="plat" />
    </g>
  );
}
function Person({ s, c = '', headset = false }: { s: Pt; c?: string; headset?: boolean }) {
  return (
    <g transform={`translate(${s[0].toFixed(1)},${s[1].toFixed(1)})`} className={`iperson ${c}`}>
      <ellipse rx="8" ry="3.6" className="ishadow" />
      <rect x="-6.5" y="-19" width="13" height="19" rx="6" className="body" />
      <circle cy="-24.5" r="5.8" className="head" />
      {headset && <path d="M-6,-25 A6.2,6.2 0 0 1 6,-25" className="hs" />}
    </g>
  );
}
function Car({ o, x, y, kind }: { o: Pt; x: number; y: number; kind: 'int' | 'ext' }) {
  const w1 = P(o, x + 8, y + 18, 11), w2 = P(o, x + 30, y + 18, 11);
  return (
    <g>
      <Box o={o} x={x} y={y} z={10} w={38} d={18} h={10} c={`car ${kind}`} />
      <Box o={o} x={x + 10} y={y + 2} z={20} w={17} d={14} h={8} c="cab" />
      <Box o={o} x={x + 16} y={y + 4} z={28} w={5} d={10} h={3} c={`lite ${kind}`} />
      <circle cx={w1[0]} cy={w1[1]} r="3.2" className="wheel" />
      <circle cx={w2[0]} cy={w2[1]} r="3.2" className="wheel" />
    </g>
  );
}

function At({ p, anim, children }: { p: Pt; anim?: 'bob' | 'pop'; children: ReactNode }) {
  return (
    <g transform={`translate(${p[0].toFixed(1)},${p[1].toFixed(1)})`}>
      <g>
        {children}
        {anim === 'bob' && <animateTransform attributeName="transform" type="translate" values="0,0;0,-4;0,0" dur="2.4s" repeatCount="indefinite" />}
        {anim === 'pop' && <animateTransform attributeName="transform" type="scale" values="1;1.12;1" dur="2.6s" repeatCount="indefinite" />}
      </g>
    </g>
  );
}
function Cyl({ o, x, y, z = 10, r, h }: { o: Pt; x: number; y: number; z?: number; r: number; h: number }) {
  const [bx, by] = P(o, x, y, z);
  const rx = r * 1.22, ry = r * 0.71, ty = by - h;
  return (
    <g className="icyl">
      <path className="side" d={`M${bx - rx},${ty} L${bx - rx},${by} A${rx},${ry} 0 0 0 ${bx + rx},${by} L${bx + rx},${ty} Z`} />
      <path className="band" d={`M${bx - rx},${ty + h * 0.45} A${rx},${ry} 0 0 0 ${bx + rx},${ty + h * 0.45}`} />
      <ellipse className="top" cx={bx} cy={ty} rx={rx} ry={ry} />
      <ellipse className="water" cx={bx} cy={ty} rx={rx * 0.78} ry={ry * 0.78} />
    </g>
  );
}

/* scene layout: platform centres and sizes */
const O: Record<StepId | 'src', Pt> = {
  received: [100, 185], src: [365, 185], sro: [365, 185], dispatch: [645, 185], onsite: [865, 185],
  inspect: [1055, 185], result: [1235, 185], protocol: [218, 383], noPatrol: [512, 383],
};
const L: Record<StepId, number> = { received: 90, sro: 150, dispatch: 110, onsite: 90, inspect: 90, result: 80, protocol: 76, noPatrol: 76 };
const MAIN: StepId[] = ['received', 'sro', 'dispatch', 'onsite', 'inspect', 'result'];

function mainPath() {
  let d = `M${O.received[0]},185`;
  for (let i = 0; i < MAIN.length - 1; i++) {
    const a = O[MAIN[i]][0] + L[MAIN[i]] * K, b = O[MAIN[i + 1]][0] - L[MAIN[i + 1]] * K;
    d += ` L${a.toFixed(1)},185 L${((a + b) / 2).toFixed(1)},${(185 + ((b - a) / 2) * 0.577).toFixed(1)} L${b.toFixed(1)},185`;
  }
  return `${d} L${O.result[0]},185`;
}
const MAIN_D = mainPath();
/* track from the first step to step k (index in MAIN) */
function mainPathTo(k: number) {
  let d = `M${O.received[0]},185`;
  for (let i = 0; i < Math.min(k, MAIN.length - 1); i++) {
    const a = O[MAIN[i]][0] + L[MAIN[i]] * K, b = O[MAIN[i + 1]][0] - L[MAIN[i + 1]] * K;
    d += ` L${a.toFixed(1)},185 L${((a + b) / 2).toFixed(1)},${(185 + ((b - a) / 2) * 0.577).toFixed(1)} L${b.toFixed(1)},185`;
  }
  return `${d} L${O[MAIN[Math.min(k, MAIN.length - 1)]][0]},185`;
}
/* where the "next" arrow sits: the low point of the track between step k and step k+1 */
function nextAt(k: number): Pt {
  const a = O[MAIN[k]][0] + L[MAIN[k]] * K, b = O[MAIN[k + 1]][0] - L[MAIN[k + 1]] * K;
  return [(a + b) / 2, 185 + ((b - a) / 2) * 0.577];
}
/* stage at which each step appears: 0 notification · 1 SRC and its outcomes · 2 patrol · 3 on site · 4 inspection · 5 result */
const STAGE: Record<StepId, number> = { received: 0, sro: 1, protocol: 1, noPatrol: 1, dispatch: 2, onsite: 3, inspect: 4, result: 5 };
const LAST = 5;
const BR_P = 'M365,185 L365,260 L217.8,345 L217.8,383';
const BR_N = 'M365,185 L365,260 L512.2,345 L512.2,383';

export function GuidePage({ rows }: { rows: Row[] }) {
  const n = useMemo(() => {
    const s = (k: string, f: (r: Row) => boolean = () => true) => rows.reduce((a, r) => a + (f(r) ? r.m[k] ?? 0 : 0), 0);
    const disp = rows.filter((r) => (r.m['Alarm Dispatch'] ?? 0) === 1);
    const meas = disp.filter((r) => (r.m['KPI Measured'] ?? 0) === 1);
    return {
      received: s('Alarm Record'),
      protocol: s('Protocol Closure'),
      sro: s('SRO Alarm'),
      noPatrol: rows.filter((r) => r.m['SRO Alarm'] === 1 && r.m['Alarm Dispatch'] !== 1).length,
      dispatch: disp.length,
      external: s('Contractor Alarm'),
      /* every alarm is assessed by an SRO (Rosie 2026-11-27): outcomes = protocol closure + closed remotely + patrol.
         dispFlow = patrols sent on alarms the SRO did not close under the protocol, so the three outcomes add up */
      dispFlow: rows.filter((r) => r.m['SRO Alarm'] === 1 && r.m['Alarm Dispatch'] === 1).length,
      extFlow: rows.filter((r) => r.m['SRO Alarm'] === 1 && r.m['Alarm Dispatch'] === 1 && r.m['Contractor Alarm'] === 1).length,
      dispProtocol: rows.filter((r) => r.m['Protocol Closure'] === 1 && r.m['Alarm Dispatch'] === 1).length,
      dispNoAlarm: rows.filter((r) => r.m['Alarm Record'] !== 1 && r.m['Alarm Dispatch'] === 1).length,
      measured: meas.length,
      met: meas.reduce((a, r) => a + (r.m['KPI Met'] ?? 0), 0),
      resp: median(meas.map((r) => r.m['Response (min)'] ?? 0).filter((v) => v > 0)),
      onsite: median(meas.map((r) => r.m['Time on Site (min)'] ?? 0).filter((v) => v > 0)),
      cost: s('Invoice Amount (ex GST)', (r) => r.m['Contractor Alarm'] === 1),
    };
  }, [rows]);

  const STEPS: Record<StepId, { title: string; role: string; shows: string; showsNote: string; count: string }> = {
    received: { title: 'Alarm notification',
      role: 'The starting point. Every alarm from a Metro Water site enters the process here: the alarm monitoring provider sends it to the Security Response Centre.',
      shows: `${fmt(n.received)} alarms received`, showsNote: 'All alarms the Security Response Centre received in the selected period.',
      count: 'One per alarm. Duplicate records (same site code and call time) are counted once.' },
    sro: { title: 'Security Response Centre: the SRO assesses',
      role: 'The decision point. Every alarm is assessed by a Security Response Officer (SRO), who decides one of three outcomes: close it under the protocol, close it remotely, or send a patrol.',
      shows: `${fmt(n.received)} alarms assessed by SROs`, showsNote: `Outcomes: ${fmt(n.protocol)} protocol + ${fmt(n.noPatrol)} closed remotely + ${fmt(n.dispFlow)} patrol = ${fmt(n.protocol + n.noPatrol + n.dispFlow)}.`,
      count: 'All alarms received. The dashboard card "Alarms handled by SROs" shows only the alarms left after protocol closure.' },
    protocol: { title: 'Outcome 1 · Closed under the protocol',
      role: 'The SRO sees a single alarm where the device restored itself within 10 seconds and closes it under the protocol, with no patrol.',
      shows: `${fmt(n.protocol)} alarms (${pct(n.protocol, n.received)} of assessed)`, showsNote: 'Alarms the SRO closed under the protocol.',
      count: 'Alarms closed as "Device Restored within 10 secs - Protocol Used".' },
    noPatrol: { title: 'Outcome 2 · Closed remotely by the SRO',
      role: 'An exit without a patrol: the SRO can explain the alarm (for example a known fault) and sees no threat.',
      shows: `${fmt(n.noPatrol)} alarms (${pct(n.noPatrol, n.received)} of assessed)`, showsNote: 'Alarms an SRO closed without sending anyone.',
      count: 'Alarms not closed under the protocol that did not get a patrol.' },
    dispatch: { title: 'Outcome 3 · Patrol dispatched',
      role: 'The hand-off to a patrol: an internal car (SR1, SR2) or an external provider (Patis, Ozy). External patrol cost starts here.',
      shows: `${fmt(n.dispFlow)} alarms (${pct(n.dispFlow, n.received)} of assessed), ${fmt(n.extFlow)} by external patrols`,
      showsNote: 'Alarms an SRO sent a patrol to.',
      count: 'Alarms not closed under the protocol with a patrol job of work type Alarm. External = the job is on a Patis or Ozy invoice.' },
    onsite: { title: 'Patrol on site',
      role: 'The arrival. The response time measured here is what decides the KPI.',
      shows: `Typical response ${n.resp.toFixed(0)} min`, showsNote: 'Median time from dispatch to arrival.',
      count: 'Dispatch to on site, plus 5 minutes grace. Median over dispatches with a KPI result.' },
    inspect: { title: 'Inspection, then off site',
      role: 'The check. The patrol inspects the site, records what it found and leaves. Not part of the KPI.',
      shows: `Typical inspection ${n.onsite.toFixed(0)} min`, showsNote: 'Median time spent on site.',
      count: 'On site to off site. Median over dispatches with a KPI result.' },
    result: { title: 'KPI result',
      role: 'The outcome. The response is judged against the site\'s own response target (most sites 90 min by day, 45 min at night).',
      shows: `${pct(n.met, n.measured)} KPI met (${fmt(n.met)} of ${fmt(n.measured)})`, showsNote: `${fmt(n.dispatch - n.measured)} dispatches have no KPI result (cancelled or times out of order).`,
      count: 'Dispatches on site within target ÷ dispatches with a KPI result.' },
  };

  const TERMS: { term: string; step: StepId; def: string }[] = [
    { term: 'SRC', step: 'sro', def: 'Security Response Centre. Every alarm arrives here first.' },
    { term: 'SRO', step: 'sro', def: 'Security Response Officer, who reviews each alarm in the Security Response Centre and decides the next step.' },
    { term: 'Protocol closure', step: 'protocol', def: 'Single alarm, device restored within 10 seconds. The SRO closes it without a patrol.' },
    { term: 'Known false alarm', step: 'noPatrol', def: 'An alarm caused by a known device or gate fault.' },
    { term: 'External patrol', step: 'dispatch', def: 'Patis or Ozy, identified from the contractor invoice.' },
    { term: 'SR1 / SR2', step: 'dispatch', def: 'The two internal patrol cars. SR1 runs 24/7, SR2 half the day.' },
    { term: 'Response time', step: 'onsite', def: 'Dispatch to on site, plus 5 minutes grace.' },
    { term: 'Site response target', step: 'result', def: 'Each site\'s own target, e.g. 90 min by day, 45 min at night.' },
    { term: 'KPI met', step: 'result', def: 'Response time within the site\'s target.' },
    { term: 'No KPI result', step: 'result', def: 'No on-site time (often cancelled) or times out of order.' },
    { term: 'Time on site', step: 'inspect', def: 'On site to off site. The inspection, not part of KPI.' },
    { term: 'Incident', step: 'inspect', def: 'Counted only when the cause is a security event (trespass, vandalism, suspicious activity, theft) or a site left unsecured (door, gate or vehicle left open).' },
    { term: 'External patrol cost', step: 'dispatch', def: `Invoice amount ex GST for external alarm jobs (A$${fmt(n.cost)} in total).` },
  ];

  const [stage, setStage] = useState(0);
  const [sel, setSel] = useState<StepId>('received');
  const [term, setTerm] = useState<string | null>(null);
  const shown = (id: StepId) => STAGE[id] <= stage;
  const next = () => { const s2 = Math.min(LAST, stage + 1); setStage(s2); setSel(s2 === 1 ? 'sro' : MAIN[s2]); setTerm(null); };
  const restart = () => { setStage(0); setSel('received'); setTerm(null); };
  const st = STEPS[sel];
  const tdef = TERMS.find((t) => t.term === term);
  const isOn = (id: StepId) => sel === id || tdef?.step === id;
  const pick = (id: StepId) => { setSel(id); setTerm(null); };

  const Node = ({ id, children }: { id: StepId; children: ReactNode }) => (shown(id) ? (
    <g className={`gd-node${STAGE[id] === stage ? ' gd-in' : ''}${isOn(id) ? ' on' : ''}`} onClick={() => pick(id)} role="button" aria-label={STEPS[id].title}>
      {children}
    </g>
  ) : null);
  const Lbl = ({ id, title, value }: { id: StepId; title: string; value: string }) => (
    <g className="gd-lbl">
      <text x={O[id][0]} y="44" textAnchor="middle" className="t">{title}</text>
      <text x={O[id][0]} y="64" textAnchor="middle" className="v">{value}</text>
    </g>
  );

  const oR = O.received, oS = O.src, oD = O.dispatch, oO = O.onsite, oI = O.inspect, oX = O.result, oP = O.protocol, oN = O.noPatrol;
  const bell = P(oR, -6, 6, 52);
  const mast = P(oR, 13.5, -16.5, 80);
  const badge = P(oS, 0, 6, 56);
  const sroA = P(oS, -14, 6, 10);
  const sroB = P(oS, 14, 6, 10);
  const pin = P(oO, 22, 14, 34);
  const officer = P(oI, 16, 12, 10);
  const torch = P(oI, 16, 12, 24);
  const chk = P(oX, 0, 0, 64);
  const timer = P(oP, 0, 0, 42);
  const tick = P(oN, 0, 0, 40);

  return (
    <div className="gd">
      <style>{CSS}</style>
      <div className="gd-head">
        <div>
          <p className="gd-kick">How it works</p>
          <h2>From alarm to inspection: what each number in the dashboard means</h2>
        </div>
        <p className="gd-hint">{stage < LAST ? 'Click the arrow for the next step' : 'That is the whole flow · click a step to read it again'}</p>
      </div>

      <div className="card gd-flow">
        <div className="gd-ctrl">
          <span>{`Step ${stage + 1} of ${LAST + 1}`}</span>
          <button onClick={restart} title="Start the flow again" aria-label="Start the flow again">↻ Restart</button>
        </div>
        <svg viewBox="0 0 1320 440" className="gd-svg" role="img" aria-label="Alarm response process">
          <defs>
            <pattern id="gd-dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.1" className="gd-dot" /></pattern>
          </defs>
          <rect width="1320" height="440" fill="url(#gd-dots)" />

          {/* tracks and moving alarms (drawn first, so they pass under the platforms) */}
          {stage > 0 && (() => {
            const k = Math.min(stage, LAST), d = mainPathTo(k), dur = 1.6 * k + 1;
            return (
              <g key={`trk${k}`} className="gd-in">
                <path d={d} className="gd-track" />
                <path d={d} className="gd-dash" />
                {Array.from({ length: k + 1 }, (_, i) => (
                  <circle key={i} r="5" className="gd-pulse"><animateMotion dur={`${dur}s`} begin={`-${(i * dur) / (k + 1)}s`} repeatCount="indefinite" path={d} /></circle>
                ))}
              </g>
            );
          })()}
          {stage >= 1 && (
            <g className="gd-in">
              <path d={BR_P} className="gd-track br" />
              <path d={BR_N} className="gd-track br" />
              <path d={BR_P} className="gd-dash br" />
              <path d={BR_N} className="gd-dash br" />
              {[0, 1.8].map((b) => (
                <circle key={`p${b}`} r="4.5" className="gd-pulse2"><animateMotion dur="3.6s" begin={`-${b}s`} repeatCount="indefinite" path={BR_P} /></circle>
              ))}
              {[0.9, 2.7].map((b) => (
                <circle key={`n${b}`} r="4.5" className="gd-pulse2"><animateMotion dur="3.6s" begin={`-${b}s`} repeatCount="indefinite" path={BR_N} /></circle>
              ))}
            </g>
          )}

          {/* 1 · alarm notification: site building with a ringing alarm bell on the roof */}
          <Node id="received">
            <Plat o={oR} L={L.received} />
            <Box o={oR} x={-20} y={-20} z={10} w={40} d={40} h={34} c="bld" />
            <Box o={oR} x={-23} y={-23} z={44} w={46} d={46} h={4} c="roof" />
            <Box o={oR} x={12} y={-18} z={48} w={3} d={3} h={30} c="post" />
            <circle cx={mast[0]} cy={mast[1]} r="3" className="gd-bell" />
            <path d={`M${mast[0] + 7},${mast[1] - 6} A8,8 0 0 1 ${mast[0] + 7},${mast[1] + 6} M${mast[0] + 12},${mast[1] - 10} A13,13 0 0 1 ${mast[0] + 12},${mast[1] + 10}`} className="gd-sig" />
            <At p={bell}>
              <circle cy="-11" r="10" className="gd-ring"><animate attributeName="r" values="10;30" dur="1.6s" repeatCount="indefinite" /><animate attributeName="opacity" values=".7;0" dur="1.6s" repeatCount="indefinite" /></circle>
              <circle cy="-11" r="10" className="gd-ring"><animate attributeName="r" values="10;30" dur="1.6s" begin="-.8s" repeatCount="indefinite" /><animate attributeName="opacity" values=".7;0" dur="1.6s" begin="-.8s" repeatCount="indefinite" /></circle>
              <g>
                <path d="M-10,0 C-10,-5 -8,-7 -8,-14 A8,8 0 0 1 8,-14 C8,-7 10,-5 10,0 Z" className="gd-bell" />
                <rect x="-12" y="-1" width="24" height="3.5" rx="1.75" className="gd-bell" />
                <circle cy="5" r="2.8" className="gd-bell" />
                <circle cy="-23" r="2.2" className="gd-bell" />
                <animateTransform attributeName="transform" type="rotate" values="-14 0 -23;14 0 -23;-14 0 -23" dur=".7s" repeatCount="indefinite" />
              </g>
              <path d="M-16,-18 A10,10 0 0 0 -16,-4 M-21,-21 A15,15 0 0 0 -21,-1" className="gd-wave" />
              <path d="M16,-18 A10,10 0 0 1 16,-4 M21,-21 A15,15 0 0 1 21,-1" className="gd-wave" />
            </At>
            <Lbl id="received" title="Alarm notification" value={`${fmt(n.received)} alarms`} />
            <rect x="8" y="246" width="184" height="20" rx="10" className="gd-tag" />
            <text x="100" y="260" textAnchor="middle" className="gd-tagt">ALARM MONITORING PROVIDER</text>
          </Node>

          {/* 2 · Security Response Centre with the SRO */}
          <Node id="sro">
            <rect x="265" y="4" width="200" height="20" rx="10" className="gd-pill" />
            <text x="365" y="18" textAnchor="middle" className="gd-pillt">SECURITY RESPONSE CENTRE</text>
            <Plat o={oS} L={L.sro} />
            <polygon className="gd-floor" points={pts([P(oS, -62, -62, 10), P(oS, 62, -62, 10), P(oS, 62, 62, 10), P(oS, -62, 62, 10)])} />
            {/* back walls */}
            <polygon className="gd-wallb" points={pts([P(oS, -50, -40, 10), P(oS, -50, 40, 10), P(oS, -50, 40, 60), P(oS, -50, -40, 60)])} />
            <polygon className="gd-wallb" points={pts([P(oS, -50, -40, 10), P(oS, 50, -40, 10), P(oS, 50, -40, 60), P(oS, -50, -40, 60)])} />
            {/* desk and screens in the middle of the room, two SROs at the desk */}
            <Box o={oS} x={-30} y={-16} z={10} w={60} d={12} h={12} c="desk" />
            <Box o={oS} x={-24} y={-18} z={22} w={16} d={2} h={13} c="scr" />
            <Box o={oS} x={-4} y={-18} z={22} w={16} d={2} h={13} c="scr" />
            <Box o={oS} x={16} y={-18} z={22} w={10} d={2} h={13} c="scr" />
            <Person s={sroA} headset c="sro" />
            <Person s={sroB} headset c="sro" />
            <At p={badge} anim="bob">
              <path d="M0,-11 L11,0 L0,11 L-11,0 Z" className="gd-diam" />
              <text y="4" textAnchor="middle" className="gd-diamt">?</text>
            </At>
            <rect x={badge[0] + 16} y={badge[1] - 8} width="40" height="16" rx="8" className="gd-tag" />
            <text x={badge[0] + 36} y={badge[1] + 3.5} textAnchor="middle" className="gd-tagt">SROs</text>
            {/* front glass */}
            <polygon className="gd-glass" points={pts([P(oS, -50, 40, 10), P(oS, 50, 40, 10), P(oS, 50, 40, 60), P(oS, -50, 40, 60)])} />
            <polygon className="gd-glass" points={pts([P(oS, 50, -40, 10), P(oS, 50, 40, 10), P(oS, 50, 40, 60), P(oS, 50, -40, 60)])} />
            <polygon className="gd-roofline" points={pts([P(oS, -50, -40, 60), P(oS, 50, -40, 60), P(oS, 50, 40, 60), P(oS, -50, 40, 60)])} />
            <Lbl id="sro" title="SRO assesses and decides" value={`${fmt(n.received)} assessed by SROs`} />
          </Node>

          {/* 3 · patrol dispatched */}
          <Node id="dispatch">
            <Plat o={oD} L={L.dispatch} />
            <Car o={oD} x={-36} y={-28} kind="int" />
            <Car o={oD} x={-8} y={8} kind="ext" />
            <Lbl id="dispatch" title="Patrol dispatched" value={`${fmt(n.dispFlow)} alarms · ${fmt(n.extFlow)} external`} />
            <g className="gd-legend">
              <circle cx="582" cy="254" r="4.5" className="gd-li" /><text x="592" y="258">Internal · SR1, SR2</text>
              <circle cx="582" cy="272" r="4.5" className="gd-le" /><text x="592" y="276">External · Patis, Ozy</text>
            </g>
          </Node>

          {/* 4 · on site */}
          <Node id="onsite">
            <Plat o={oO} L={L.onsite} />
            <Cyl o={oO} x={-20} y={-14} r={15} h={22} />
            <Box o={oO} x={8} y={-34} z={10} w={22} d={18} h={18} c="bld" />
            <Box o={oO} x={7} y={-35} z={28} w={24} d={20} h={3} c="roof" />
            <Cyl o={oO} x={-12} y={20} r={11} h={14} />
            <At p={pin} anim="bob">
              <path d="M0,14 C-4,7 -11,1 -11,-7 A11,11 0 1 1 11,-7 C11,1 4,7 0,14 Z" className="gd-pin" />
              <circle cy="-7" r="5.5" className="gd-pinc" />
              <path d="M0,-10 V-7 H2.5" className="gd-pinh" />
            </At>
            <Lbl id="onsite" title="Patrol on site" value={`${n.resp.toFixed(0)} min response`} />
          </Node>

          {/* 5 · inspection */}
          <Node id="inspect">
            <Plat o={oI} L={L.inspect} />
            <Box o={oI} x={-32} y={-30} z={10} w={30} d={28} h={26} c="bld" />
            <polygon className="gd-beam" points={pts([torch, P(oI, -2, -12, 34), P(oI, -2, -2, 14)])} />
            <Person s={officer} c="po" />
            <Lbl id="inspect" title="Inspection, then off site" value={`${n.onsite.toFixed(0)} min on site`} />
          </Node>

          {/* 6 · KPI result */}
          <Node id="result">
            <Plat o={oX} L={L.result} />
            <Box o={oX} x={-14} y={-6} z={10} w={28} d={5} h={36} c="slab" />
            <At p={chk} anim="pop">
              <circle r="13" className="gd-ok" />
              <path d="M-6,0 L-2,4.5 L6,-4.5" className="gd-okt" />
            </At>
            <Lbl id="result" title="KPI result" value={`${pct(n.met, n.measured)} met target`} />
          </Node>

          {/* response vs inspection braces */}
          {stage >= 3 && (
            <g className="gd-in">
              <path d="M645,284 V293 H865 V284" className="gd-brace2" />
              <text x="755" y="310" textAnchor="middle" className="gd-note b">Response time · decides KPI</text>
            </g>
          )}
          {stage >= 4 && (
            <g className="gd-in">
              <path d="M869,284 V293 H1055 V284" className="gd-brace" />
              <text x="962" y="310" textAnchor="middle" className="gd-note">Time on site · not in KPI</text>
            </g>
          )}

          {/* SRO decision branches */}
          {stage >= 1 && (
            <g className="gd-in">
              <text x="282" y="300" textAnchor="end" className="gd-why">single alarm, restored ≤10 s</text>
              <text x="448" y="300" className="gd-why">cause known, no threat</text>
              <text x="512" y="228" textAnchor="middle" className="gd-why">threat possible → patrol</text>
            </g>
          )}

          <Node id="protocol">
            <Plat o={oP} L={L.protocol} />
            <Box o={oP} x={-10} y={-10} z={10} w={20} d={20} h={12} c="dev" />
            <g transform={`translate(${timer[0].toFixed(1)},${timer[1].toFixed(1)})`}>
              <circle r="13" className="gd-timer" />
              <path d="M0,-13 A13,13 0 0 1 13,0" className="gd-timerarc"><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="2.5s" repeatCount="indefinite" /></path>
              <text y="4" textAnchor="middle" className="gd-timert">10s</text>
            </g>
            <text x="140" y="378" textAnchor="end" className="gd-bt">Protocol closure</text>
            <text x="140" y="398" textAnchor="end" className="gd-bv">{`${fmt(n.protocol)} alarms`}</text>
          </Node>

          <Node id="noPatrol">
            <Plat o={oN} L={L.noPatrol} />
            <Box o={oN} x={-14} y={-12} z={10} w={28} d={24} h={6} c="file" />
            <Box o={oN} x={-12} y={-10} z={16} w={24} d={20} h={6} c="file2" />
            <g transform={`translate(${tick[0].toFixed(1)},${tick[1].toFixed(1)})`}>
              <circle r="11" className="gd-ok2" />
              <path d="M-5,0 L-1.5,3.5 L5,-3.5" className="gd-okt" />
            </g>
            <text x="592" y="378" className="gd-bt">Closed remotely by the SRO</text>
            <text x="592" y="398" className="gd-bv">{`${fmt(n.noPatrol)} alarms`}</text>
          </Node>
          {stage < LAST && (() => {
            const k = stage === 0 ? 0 : stage;
            const [ax0, ay0] = nextAt(k);
            const ax = ax0 + (k === 0 ? 8 : 0), ay = ay0 - 26; // above the track, clear of the platforms
            return (
              <g key={`nx${stage}`} className="gd-next" onClick={next} role="button" aria-label="Show the next step" transform={`translate(${ax.toFixed(1)},${ay.toFixed(1)})`}>
                <circle r="26" className="gd-next-halo" />
                <circle r="18" className="gd-next-btn" />
                <path d="M-6,0 H6 M1,-6 L7,0 L1,6" className="gd-next-ar" />
                <text y="-32" textAnchor="middle" className="gd-next-t">Next step</text>
              </g>
            );
          })()}
        </svg>
      </div>

      <div className="gd-bottom">
        <div className={`card gd-detail${tdef ? ' has-def' : ''}`}>
          <p className="gd-kick">{tdef ? `Key term · ${tdef.term}` : `Step ${STAGE[sel] + 1} of ${LAST + 1}`}</p>
          <h3>{st.title}</h3>
          {tdef && <p className="gd-def">{tdef.def}</p>}
          <div className="gd-grid3">
            <div><p className="gd-l">Role in the process</p><p>{st.role}</p></div>
            <div><p className="gd-l">What it shows</p><p className="gd-big">{st.shows}</p><p className="gd-sm">{st.showsNote}</p></div>
            <div><p className="gd-l">How it is counted</p><p>{st.count}</p></div>
          </div>
        </div>
        <div className="card gd-terms">
          <p className="gd-kick">Key terms</p>
          <div className="gd-chips">
            {TERMS.map((t) => (
              <button key={t.term} className={`gd-chip${term === t.term ? ' on' : ''}`} onClick={() => { setTerm(t.term); setSel(t.step); setStage((v) => Math.max(v, STAGE[t.step])); }}>{t.term}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.gd{--it:#F4FBFC;--il:#D8EEF2;--ir:#BCE1E8;--is:#2F7489;--ia:#C4892B;--ia2:#F3E3C4;--itr:#D3E9EE;--iacc:#1F7A92;--ibg1:#EAF7F9;--ibg2:#F7FBFC;--isel:#CDEFF5;
  display:flex;flex-direction:column;gap:12px;flex:1;min-height:0}
[data-theme="dark"] .gd{--it:#1B2C63;--il:#15245A;--ir:#101C4A;--is:#7FCFE0;--ia:#E2A94A;--ia2:#4A3A1E;--itr:#22386F;--iacc:#7FCFE0;--ibg1:#0F1B4A;--ibg2:#101D4E;--isel:#245A80}
.gd-head{display:flex;align-items:flex-end;justify-content:space-between}
.gd-head h2{margin:2px 0 0;font-size:20px;color:var(--ink);letter-spacing:-.02em}
.gd-kick{margin:0;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--brand)}
.gd-hint{margin:0;font-size:12px;color:var(--ink3)}
.gd-flow{padding:6px 10px;background:linear-gradient(135deg,var(--ibg1),var(--ibg2) 60%)}
.gd-svg{width:100%;height:auto;display:block;font-family:inherit}
.gd-dot{fill:var(--is);opacity:.18}
.ib polygon{stroke:var(--is);stroke-width:1.1;stroke-linejoin:round}
.ib .ft{fill:var(--it)}.ib .fl{fill:var(--il)}.ib .fr{fill:var(--ir)}
.ib.roof .ft{fill:var(--ir)}
.ib.desk .ft{fill:var(--ia2)}.ib.desk .fl,.ib.desk .fr{fill:var(--ia2);filter:brightness(.93)}
.ib.scr .fl{fill:var(--iacc)}.ib.scr .fr,.ib.scr .ft{fill:var(--is)}
.ib.car.int .ft{fill:var(--it)}.ib.car.ext .ft,.ib.car.ext .fl,.ib.car.ext .fr{fill:var(--ia2)}
.ib.cab .ft{fill:var(--il)}
.ib.lite polygon{stroke:none}.ib.lite.int polygon{fill:var(--iacc)}.ib.lite.ext polygon{fill:var(--ia)}
.ib.lite{animation:gdBlink 1s steps(2) infinite}.ib.lite.ext{animation-delay:.5s}
@keyframes gdBlink{50%{opacity:.25}}
.ib.post polygon{fill:var(--ir)}
.ib.slab .fl{fill:var(--it)}
.ib.dev .ft{fill:var(--ia2)}
.ib.file .ft,.ib.file2 .ft{fill:var(--it)}
.wheel{fill:var(--is)}
.ishadow{fill:var(--is);opacity:.08}
.iperson .body{fill:var(--iacc);stroke:var(--is);stroke-width:1}
.iperson .head{fill:var(--it);stroke:var(--is);stroke-width:1.2}
.iperson .hs{fill:none;stroke:var(--ia);stroke-width:2.2}
.iperson.po .body{fill:var(--ia)}
.gd-floor{fill:none;stroke:var(--is);stroke-width:1;stroke-dasharray:3 4;opacity:.5}
.gd-wallb{fill:var(--il);opacity:.55;stroke:var(--is);stroke-width:1}
.gd-glass{fill:var(--ir);opacity:.22;stroke:var(--is);stroke-width:1.1}
.gd-roofline{fill:none;stroke:var(--is);stroke-width:1.1}
.gd-pill{fill:var(--is)}
.gd-pillt{font-size:10.5px;font-weight:700;letter-spacing:.12em;fill:#fff}
[data-theme="dark"] .gd-pillt{fill:#0F1B4A}
.gd-tag{fill:var(--card);stroke:var(--is);stroke-width:1}
.gd-tagt{font-size:9.5px;font-weight:700;letter-spacing:.06em;fill:var(--is)}
.gd-diam{fill:var(--ia);stroke:#fff;stroke-width:1.5}
.gd-diamt{font-size:12px;font-weight:800;fill:#fff}
.gd-ring{fill:none;stroke:var(--ia);stroke-width:2}
.gd-bell{fill:var(--ia);stroke:#fff;stroke-width:1.2}
.gd-sig{fill:none;stroke:var(--iacc);stroke-width:2;stroke-linecap:round;animation:gdFlick 1.2s ease-in-out infinite}
.gd-wave{fill:none;stroke:var(--ia);stroke-width:2;stroke-linecap:round;animation:gdFlick 1s ease-in-out infinite}
.icyl .side{fill:var(--il);stroke:var(--is);stroke-width:1.1}.icyl .band{fill:none;stroke:var(--is);stroke-width:1;opacity:.5}
.icyl .top{fill:var(--it);stroke:var(--is);stroke-width:1.1}.icyl .water{fill:var(--ir);stroke:var(--is);stroke-width:.8;opacity:.8}
.gd-pin{fill:var(--iacc);stroke:#fff;stroke-width:1.5}
.gd-pinc{fill:#fff}.gd-pinh{fill:none;stroke:var(--iacc);stroke-width:1.5;stroke-linecap:round}
.gd-beam{fill:var(--ia);opacity:.28;animation:gdFlick 2.2s ease-in-out infinite}
@keyframes gdFlick{50%{opacity:.1}}
.gd-ok{fill:var(--iacc);stroke:#fff;stroke-width:2}
.gd-ok2{fill:var(--it);stroke:var(--iacc);stroke-width:1.6}
.gd-ok2 + .gd-okt{stroke:var(--iacc)}
.gd-okt{fill:none;stroke:#fff;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.gd-timer{fill:var(--card);stroke:var(--ia);stroke-width:1.6}
.gd-timerarc{fill:none;stroke:var(--ia);stroke-width:3;stroke-linecap:round}
.gd-timert{font-size:9px;font-weight:800;fill:var(--ia)}
.gd-track{fill:none;stroke:var(--itr);stroke-width:11;stroke-linejoin:round;stroke-linecap:round}
.gd-track.br{stroke-width:8}
.gd-dash{fill:none;stroke:var(--is);stroke-width:1.6;stroke-dasharray:2 7;stroke-linecap:round;opacity:.55;animation:gdDash 1s linear infinite}
@keyframes gdDash{to{stroke-dashoffset:-18}}
.gd-pulse{fill:var(--iacc);stroke:#fff;stroke-width:1.5}
.gd-pulse2{fill:var(--ia);stroke:#fff;stroke-width:1.2}
.gd-node{cursor:pointer}
.gd-node .ib.plat polygon{transition:fill .2s,stroke-width .2s}
.gd-node:hover .ib.plat .ft{fill:var(--isel)}
.gd-node.on .ib.plat .ft{fill:var(--isel);stroke-width:2.2}
.gd-node.on .ib.plat{animation:gdGlow 1.8s ease-in-out infinite}
@keyframes gdGlow{0%,100%{filter:drop-shadow(0 0 0 rgba(31,122,146,0))}50%{filter:drop-shadow(0 0 10px rgba(31,122,146,.45))}}
.gd-lbl .t{font-size:13.5px;font-weight:700;fill:var(--ink)}
.gd-lbl .v{font-size:14px;font-weight:700;fill:var(--iacc)}
.gd-node.on .gd-lbl .t,.gd-node.on .gd-bt{fill:var(--iacc)}
.gd-bt{font-size:13px;font-weight:700;fill:var(--ink)}
.gd-bv{font-size:14px;font-weight:700;fill:var(--ia)}
.gd-why{font-size:11px;font-style:italic;fill:var(--ink3)}
.gd-legend text{font-size:11px;fill:var(--ink2)}
.gd-li{fill:var(--iacc)}.gd-le{fill:var(--ia)}
.gd-note{font-size:11px;fill:var(--ink3)}.gd-note.b{font-weight:700;fill:var(--iacc)}
.gd-brace{fill:none;stroke:var(--ink3);stroke-width:1.5;stroke-dasharray:4 3}
.gd-brace2{fill:none;stroke:var(--iacc);stroke-width:2}
.gd-bottom{display:grid;grid-template-columns:1.9fr 1fr;gap:12px;flex:1;min-height:0}
.gd-detail,.gd-terms{padding:12px 16px;overflow:auto}
.gd-detail h3{margin:2px 0 4px;font-size:17px;color:var(--ink)}
.gd-def{margin:0 0 6px;padding:6px 10px;border-radius:8px;background:var(--sub);color:var(--ink);font-size:13px}
.gd-what{margin:0 0 10px;font-size:13px;color:var(--ink2)}
.gd-grid{display:grid;grid-template-columns:1.2fr 1fr 1fr 1.2fr;gap:10px 16px;font-size:12.5px;color:var(--ink2)}
.gd-grid p{margin:0}.gd-grid ul{margin:0;padding-left:16px}
.gd-l{font-size:10.5px !important;font-weight:700;color:var(--ink3) !important;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px !important}
.gd-big{font-size:14px;font-weight:700;color:var(--ink)}
.gd-cols{display:flex;flex-wrap:wrap;gap:5px}.gd-cols code{font-size:11px;background:var(--sub);border:1px solid var(--line);border-radius:6px;padding:1px 6px;color:var(--ink)}
.gd-chips{display:flex;flex-wrap:wrap;gap:7px;margin-top:8px}
.gd-chip{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:5px 11px;font-size:12px;cursor:pointer}
.gd-chip:hover{border-color:var(--brand)}.gd-chip.on{background:var(--brand);color:#fff;border-color:var(--brand)}
.gd-flow{position:relative}
.gd-ctrl{position:absolute;top:10px;right:12px;display:flex;align-items:center;gap:10px;z-index:2;font-size:11.5px;color:var(--ink3)}
.gd-ctrl button{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:4px 11px;font-size:12px;cursor:pointer}
.gd-ctrl button:hover{border-color:var(--brand);color:var(--brand)}
.gd-in{animation:gdIn .55s ease-out both}
@keyframes gdIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.gd-next{cursor:pointer}
.gd-next-halo{fill:var(--brand);opacity:.18;animation:gdHalo 1.6s ease-in-out infinite;transform-origin:center;transform-box:fill-box}
@keyframes gdHalo{50%{opacity:.05;transform:scale(1.25)}}
.gd-next-btn{fill:var(--brand);stroke:#fff;stroke-width:2}
.gd-next:hover .gd-next-btn{filter:brightness(1.15)}
.gd-next-ar{fill:none;stroke:#fff;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.gd-next-t{font-size:11px;font-weight:700;fill:var(--brand)}
/* step card fills its box: bigger, airier text, columns run to the bottom (Rosie 2026-12-07) */
.gd-detail{display:flex;flex-direction:column;padding-top:10px !important;padding-bottom:10px !important}
.gd-detail.has-def .gd-grid3{font-size:13px;line-height:1.38}.gd-detail.has-def .gd-big{font-size:15px}.gd-detail.has-def .gd-sm{font-size:12px}.gd-detail.has-def h3{margin-bottom:4px}
.gd-detail h3{font-size:18px;margin:2px 0 6px}
.gd-grid3{flex:1;display:grid;grid-template-columns:1.3fr 1fr 1.1fr;gap:10px 24px;font-size:14px;line-height:1.5;color:var(--ink2);margin-top:6px;align-content:start}
.gd-grid3 > div{border-left:3px solid var(--line);padding-left:12px}
.gd-grid3 p{margin:0}
.gd-grid3 .gd-l{font-size:11px !important;margin-bottom:6px !important}
.gd-grid3 .gd-big{font-size:17px;line-height:1.3}
.gd-sm{font-size:13px;line-height:1.5;color:var(--ink3);margin-top:6px !important}
.gd-detail .gd-def{font-size:13px;margin:0 0 4px;padding:5px 10px}
`;
