/* Sign-in page. Same 1600×900 box and tokens as the dashboard. Google sign-in, allowlisted emails only. */
import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { Shell } from '@/components/Shell';
import { CFG } from '@/lib/config';
import { redirect } from 'next/navigation';
import { authDisabled, currentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const ERRORS: Record<string, string> = {
  denied: 'This Google account is not on the access list. Ask the dashboard owner for access.',
  cancelled: 'Sign-in was cancelled.',
  state: 'Sign-in expired. Please try again.',
  google: 'Google could not confirm the sign-in. Please try again.',
  config: 'Sign-in is not configured on this server.',
};

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (authDisabled()) redirect('/dashboard'); // local design mode: no sign-in page
  const { error } = await searchParams;
  const user = await currentUser();
  return (
    <Shell id="login">
      <div className="logincard">
        <div className="loginbrand"><div className="lmark"><Icon name="activity" /></div><b>{CFG.app.name}</b></div>
        <h1>Alarm response and patrol performance</h1>
        <p className="lead">
          Alarm volume, patrol dispatch, external patrol use and KPI against each site&apos;s response target, Oct 2024 – Nov 2026.
        </p>
        {user ? (
          <>
            <Link className="dbtn pri" href="/dashboard" style={{ width: '100%', height: 46, fontSize: 14 }}>
              Open dashboard<Icon name="chevron-right" className="lu-sm" />
            </Link>
            <p className="lead" style={{ marginTop: 14, marginBottom: 0 }}>
              Signed in as <b>{user.email}</b> · <a href="/api/auth/signout">Sign out</a>
            </p>
          </>
        ) : (
          <a id="gbtn" href="/api/auth/signin" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, textDecoration: 'none' }}>
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
              <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>
            </svg>
            <span>Sign in with Google</span>
          </a>
        )}
        {error && ERRORS[error] ? <div className="note" style={{ color: '#C62828' }}><span>{ERRORS[error]}</span></div> : null}
        <div className="note"><i><Icon name="database" className="lu-sm" /></i>
          <span>Access is limited to approved Google accounts. Data is read from Google Sheets with a read-only service account; keys stay on the server.</span>
        </div>
      </div>
    </Shell>
  );
}
