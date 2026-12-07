/* Header 46px: breadcrumb bên trái, hành động bên phải.
   "Filters" là nút brand DUY NHẤT trên màn hình dashboard. */
import type { Alert } from '@/lib/aggregate';
import type { IconName } from '@/lib/icons';
import { Icon } from './Icon';

export function TopBar({ icon, label, synced, syncing, onRefresh, alerts, notifOpen, onNotif, onAlert, onExport, onDrawer, filterCount }: {
  icon: IconName;
  label: string;
  synced: string;
  syncing: boolean;
  onRefresh: () => void;
  alerts: Alert[];
  notifOpen: boolean;
  onNotif: () => void;
  onAlert: (a: Alert) => void;
  onExport: () => void;
  onDrawer: () => void;
  filterCount: number;
}) {
  void alerts; void notifOpen; void onNotif; void onAlert;
  return (
    <header id="top">
      <div className="htitle"><Icon name={icon} className="lu-sm" /><b>{label}</b></div>
      <div className="topright">
        <div className="sync"><span className={syncing ? 'led busy' : 'led'} />Updated <b>{synced}</b></div>
        <button className={syncing ? 'ibtn icon spin' : 'ibtn icon'} onClick={onRefresh} disabled={syncing} title="Refresh" aria-label="Refresh">
          <Icon name="refresh-cw" className="lu-sm" />
        </button>
        {/* alerts bell removed (Rosie 2026-12-07) */}
        <button className="ibtn" onClick={onExport}><Icon name="download" className="lu-sm" />Export</button>
        <button className="ibtn pri" onClick={onDrawer}>
          <Icon name="sliders-horizontal" className="lu-sm" />Filters{filterCount ? <b>{' ' + filterCount}</b> : null}
        </button>
      </div>
    </header>
  );
}
