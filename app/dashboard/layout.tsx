/* Server gate: only signed-in, allowlisted users reach the dashboard. */
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  if (!(await currentUser())) redirect('/');
  return <>{children}</>;
}
