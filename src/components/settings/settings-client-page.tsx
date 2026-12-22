"use client";

import { useCallback } from "react";
import { SettingsProvider } from "@/contexts/settings-context";
import { useDrivers } from "@/contexts/drivers-context";
import { useBikes } from "@/contexts/bikes-context";
import { useUsers, useGarages } from "@/contexts/control-panel-context";
import { useAttendance } from "@/contexts/attendance-context";
import { SettingsSection } from "./settings-section";
import { BrowserNotificationsSection } from "./browser-notifications-section";
import { AccountSettingsSection } from "./account-settings-section";
import { GeneralSystemSection } from "./general-system-section";
import type { SiteData } from "@/lib/data-io";

export function SettingsClientPage() {
  const { addDriver } = useDrivers();
  const { addBike } = useBikes();
  const { addUser } = useUsers();
  const { addGarage } = useGarages();
  const { addRecord } = useAttendance();

  const handleImport = useCallback(
    async (data: Partial<SiteData>) => {
      for (const { id, ...rest } of data.garages ?? []) {
        await addGarage(rest, id || undefined);
      }
      for (const { id, ...rest } of data.users ?? []) {
        await addUser(rest, id || undefined);
      }
      for (const { id, ...rest } of data.drivers ?? []) {
        await addDriver(rest, id || undefined);
      }
      for (const { id, ...rest } of data.bikes ?? []) {
        await addBike(rest, id || undefined);
      }
      for (const { id, ...rest } of data.attendance ?? []) {
        await addRecord(rest, id || undefined);
      }
    },
    [addDriver, addBike, addUser, addGarage, addRecord]
  );

  return (
    <SettingsProvider>
      <div className="space-y-6 max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-surface-900">Settings</h2>
            <p className="mt-1 text-sm text-slate-500">
              Manage your account, notifications, and system preferences.
            </p>
          </div>
        </div>

        {/* Grid of setting cards */}
        <div className="grid gap-6 lg:grid-cols-4">
          {/* Account (left column - full height) */}
          <div className="lg:col-span-2 space-y-6">
            <AccountSettingsSection />
          </div>

          {/* Right column */}
          <div className="space-y-6 lg:col-span-2">
            <GeneralSystemSection />
            <BrowserNotificationsSection />
          </div>

          {/* Import & Export (full width at bottom) */}
          <div className="lg:col-span-4">
            <SettingsSection onImport={handleImport} />
          </div>
        </div>
      </div>
    </SettingsProvider>
  );
}