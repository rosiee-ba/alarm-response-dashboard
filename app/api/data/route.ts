/* GET /api/data           → { rows, meta }  (trình duyệt gọi một lần khi mở dashboard, và khi bấm Refresh)
   GET /api/data?summary=1 → { meta, summary } (script check.mjs dùng để đối chiếu số tham chiếu)
   Không bao giờ trả về khoá: meta.env chỉ cho biết biến nào CÓ, không cho biết giá trị. */
import { NextResponse } from 'next/server';
import { summary } from '@/lib/aggregate';
import { SourceError, loadData } from '@/lib/data-source';
import { currentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!(await currentUser())) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  try {
    const data = await loadData();
    if (new URL(req.url).searchParams.has('summary')) {
      return NextResponse.json({ meta: data.meta, summary: summary(data.rows, data.meta) });
    }
    return NextResponse.json(data);
  } catch (e) {
    const error = e instanceof Error ? e.message : 'Unknown error';
    const hint = e instanceof SourceError ? e.hint : undefined;
    return NextResponse.json({ error, hint }, { status: 500 });
  }
}
