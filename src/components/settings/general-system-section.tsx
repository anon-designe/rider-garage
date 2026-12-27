"use client";

import { Info, Users, Bike, Warehouse, ClipboardList, Package } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDrivers } from "@/contexts/drivers-context";
import { useBikes } from "@/contexts/bikes-context";
import { useUsers, useGarages, useDeliveryCategories } from "@/contexts/control-panel-context";
import { useAttendanceSummary } from "@/hooks/use-attendance-summary";

const APP_VERSION = "1.4.2";

function StatTile({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: React.ElementType;
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-surface-50/80 px-3.5 py-3 ring-1 ring-surface-200/70">
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", tone)}>
        <Icon className="h-4.5 w-4.5" strokeWidth={1.8} />
      </span>
      <div className="min-w-0">
        <p className="text-lg font-bold leading-tight text-surface-900">{value}</p>
        <p className="truncate text-xs text-slate-500">{label}</p>
      </div>
    </div>
  );
}

export function GeneralSystemSection() {
  const { drivers } = useDrivers();
  const { bikes } = useBikes();
  const { users } = useUsers();
  const { garages } = useGarages();
  const { summary: attendanceSummary } = useAttendanceSummary();
  const { deliveryCategories } = useDeliveryCategories();

  return (
    <div className="glass-panel rounded-2xl p-6 ring-1 ring-white/60">
      {/* Header */}
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-200/40">
          <Package className="h-5 w-5" />
        </div>
        <div className="flex-1">
          <h3 className="text-sm font-bold text-surface-900">System Overview</h3>
          <p className="mt-1 text-sm text-slate-500">
            A snapshot of the data currently stored in your workspace.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700 ring-1 ring-brand-200">
          <Info className="h-3.5 w-3.5" />
          v{APP_VERSION}
        </span>
      </div>

      {/* Stats grid */}
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <StatTile
          icon={Users}
          label="Drivers"
          value={drivers.length}
          tone="bg-sky-50 text-sky-600"
        />
        <StatTile
          icon={Bike}
          label="Fleet bikes"
          value={bikes.length}
          tone="bg-brand-50 text-brand-600"
        />
        <StatTile
          icon={Warehouse}
          label="Garages"
          value={garages.length}
          tone="bg-amber-50 text-amber-600"
        />
        <StatTile
          icon={Users}
          label="System users"
          value={users.length}
          tone="bg-violet-50 text-violet-600"
        />
        <StatTile
          icon={ClipboardList}
          label="Attendance records"
          value={attendanceSummary?.totalRecords ?? 0}
          tone="bg-emerald-50 text-emerald-600"
        />
        <StatTile
          icon={Package}
          label="Delivery categories"
          value={deliveryCategories.length}
          tone="bg-rose-50 text-rose-600"
        />
      </div>
    </div>
  );
}
