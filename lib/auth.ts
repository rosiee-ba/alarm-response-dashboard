/* Google sign-in with an email allowlist. Server only.
   Session = HMAC-signed cookie (AUTH_SECRET). Allowed emails come from ALLOWED_EMAILS (comma separated).
   No secret is ever sent to the browser. */
import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

export const SESSION_COOKIE = 'ar_session';
export const STATE_COOKIE = 'ar_oauth_state';
export const SESSION_HOURS = 8;

const secret = (): string => {
  const s = process.env.AUTH_SECRET?.trim();
  if (!s) throw new Error('AUTH_SECRET is not set');
  return s;
};

const sign = (payload: string): string => createHmac('sha256', secret()).update(payload).digest('base64url');

export function allowedEmails(): string[] {
  return (process.env.ALLOWED_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export function isAllowed(email: string): boolean {
  return allowedEmails().includes(email.trim().toLowerCase());
}

export function makeSession(email: string): string {
  const body = Buffer.from(JSON.stringify({ email, exp: Date.now() + SESSION_HOURS * 3600_000 })).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function readSession(token: string | undefined): { email: string } | null {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { email, exp } = JSON.parse(Buffer.from(body, 'base64url').toString()) as { email: string; exp: number };
    if (!email || Date.now() > exp || !isAllowed(email)) return null;
    return { email };
  } catch {
    return null;
  }
}

/* Public portfolio copy: synthetic data only, so there is no sign-in. */
export const authDisabled = (): boolean => true;

export async function currentUser(): Promise<{ email: string } | null> {
  if (authDisabled()) return { email: 'local-design' };
  const jar = await cookies();
  return readSession(jar.get(SESSION_COOKIE)?.value);
}

export function baseUrl(req: Request): string {
  const h = req.headers;
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? new URL(req.url).host;
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
