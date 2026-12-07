/* Cover page (Rosie 2026-12-08): what the dashboard shows, for which organisation, why and for whom, before opening it.
   No figures on purpose: the dashboard answers those. Data period and record count are read from the dataset.
   Shown at / in the public copy, and in the sandbox when sign-in is off; same file in both. */
import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { Shell } from '@/components/Shell';
import { loadData } from '@/lib/data-source';
import type { IconName } from '@/lib/icons';

const QUESTIONS: { icon: IconName; t: string; d: string }[] = [
  { icon: 'clock', t: 'Are patrols arriving on time?', d: 'Share of dispatches on site within target, against the 80% KPI.' },
  { icon: 'gauge', t: 'How are alarms handled?', d: 'How effectively officers handle alarms: closed remotely versus patrol sent, by cause.' },
  { icon: 'coins', t: 'What do contractors cost?', d: 'Contractor spend, including what is paid for late arrivals.' },
  { icon: 'triangle-alert', t: 'Are sites safe?', d: 'Where sites are at risk: security incidents, sites left unsecured and how they were found.' },
];

const AUDIENCE: { t: string; d: string }[] = [
  { t: 'Head of Security and leadership', d: 'Executive summary: is performance on track, at a glance.' },
  { t: 'Security operations managers', d: 'Operations review and deep dives: where, when and why to act.' },
];

const monthYear = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });

export async function CoverLanding() {
  let data: string | null = null;
  try {
    const { meta } = await loadData();
    data = `${monthYear(meta.from)} – ${monthYear(meta.to)} · ${meta.count.toLocaleString('en-US')} records`;
  } catch { data = null; }

  return (
    <Shell id="login">
      <div className="cv-card">
        <div className="cv-top">
          <div className="loginbrand"><div className="lmark"><Icon name="activity" /></div><b>Metro Water · Security Operations</b></div>
          <span className="cv-syn"><Icon name="database" className="lu-sm" />Synthetic data modelled on a real security operation</span>
        </div>

        <h1 className="cv-h1">Alarm Response Dashboard</h1>
        <p className="cv-lead">Four questions about security alarm response at <b>Metro Water</b>:</p>
        <div className="cv-qs">
          {QUESTIONS.map((q) => (
            <div key={q.t} className="cv-q"><Icon name={q.icon} /><div><b>{q.t}</b><p>{q.d}</p></div></div>
          ))}
        </div>

        <div className="cv-cols">
          <div>
            <div className="cv-label">The organisation</div>
            <p className="cv-org">
              <b>Metro Water</b> is a <b>water utility</b> with many <b>critical infrastructure sites</b> across{' '}
              <b>four operating areas</b>: North, East, South and West. The sites are monitored by security alarms{' '}
              <b>around the clock</b>, and patrols respond when an alarm needs it.
            </p>
          </div>
          <div>
            <div className="cv-label">Who it is for</div>
            {AUDIENCE.map((a) => <div key={a.t} className="cv-aud"><b>{a.t}</b><p>{a.d}</p></div>)}
          </div>
        </div>

        <div className="cv-label">The process</div>
        <Link className="cv-how" href="/dashboard?page=guide">
          <Icon name="activity" />
          <span>To understand how security alarm response runs, from the alarm to the patrol on site, <b>read How it works</b></span>
          <Icon name="chevron-right" className="cv-howarrow" />
        </Link>

        <div className="cv-foot">
          <span className="cv-data">{data ? <><Icon name="database" className="lu-sm" />Data: {data}</> : null}</span>
          <Link className="dbtn pri cv-open" href="/dashboard">Open the dashboard<Icon name="chevron-right" className="lu-sm" /></Link>
        </div>
        <div className="cv-by">Built by Rosie Nguyen · Business Analyst</div>
      </div>
    </Shell>
  );
}
