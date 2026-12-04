import { RefreshCw } from "lucide-react";
import { Button, Explain } from "@/app/components/rd";
import { businessClock, businessZone } from "@/lib/admin/business-time";

export function E6ReadTime({ at }: { at?: number }) {
  if (!at) return null;
  return <span role="status" className="rd-panel-sub">
    {`${businessClock(at)} 加载（${businessZone().label}）`}
    <Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" />
  </span>;
}

export function E6RefreshButton({ id, loading, disabled, onClick }: {
  id?: string;
  loading: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return <Button id={id} variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={loading} disabled={disabled} onClick={onClick}>刷新</Button>;
}
