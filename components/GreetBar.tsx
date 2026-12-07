'use client';
/* Thanh chào 52px: lời chào + bối cảnh theo giờ địa phương bên trái, chip bộ lọc đang áp bên phải. */
import { useEffect, useState, type ReactNode } from 'react';
import { CFG } from '@/lib/config';
import { clockVN, greetVN, nowVN, todayVN } from '@/lib/format';
import { Icon } from './Icon';

export type Chip = { key: string; label: string; remove: () => void };

/* summary: the Leadership page puts its 'At a glance' lines here instead of the greeting */
export function GreetBar({ context, chips, onClear, summary }: { context: string; chips: Chip[]; onClear: () => void; summary?: ReactNode }) {
  // Giờ chỉ tính ở trình duyệt (giờ server khác giờ máy ⇒ lệch khi hydrate). Tự đổi lời chào khi qua mốc giờ.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(nowVN());
    const id = setInterval(() => setNow(nowVN()), 30_000);
    return () => clearInterval(id);
  }, []);
  const first = CFG.app.user?.first ?? 'team';
  return (
    <div id="greet">
      {summary ? (
        <>
          <div style={{ flex: '0 0 auto' }}>
            <div className="ghi gsm">At a glance</div>
            <div className="gday">{context}</div>
          </div>
          {summary}
        </>
      ) : (
      <div style={{ minWidth: 0 }}>
        <div className="ghi">{now ? `${greetVN(now)}, ${first}!` : ' '}</div>
        <div className="gday">{context}{now ? ` · Today: ${todayVN(now)}, ${clockVN(now)} local time` : ''}</div>
      </div>
      )}
      <div className="chips">
        {chips.map((c) => (
          <span className="chip" key={c.key}>
            {c.label}
            <button onClick={c.remove} aria-label={`Remove ${c.label}`}><Icon name="x" className="lu-xs" /></button>
          </span>
        ))}
        {chips.length > 1 && <button className="chip" onClick={onClear}>Clear all</button>}
      </div>
    </div>
  );
}
