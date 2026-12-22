"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { ref, onValue, set, update, get } from "firebase/database";
import { db } from "@/lib/firebase";
import type { Driver } from "@/types/driver";
import { allocateNextId, assertCustomIdUsable, reserveId } from "@/lib/sequential-id";
import { updateIfExists } from "@/lib/db-helpers";

async function assertIdNotTaken(path: string, id: string): Promise<void> {
  const snap = await get(ref(db, path));
  if (snap.exists()) throw new Error(`ID "${id}" already exists.`);
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as Partial<T>;
}

type DriversContextValue = {
  drivers: Driver[];
  loading: boolean;
  /** Re-reads the drivers node from Firebase (used by the dashboard Refresh button). */
  refresh: () => Promise<void>;
  addDriver: (driver: Omit<Driver, "id">, customId?: string) => Promise<string>;
  updateDriver: (id: string, changes: Partial<Omit<Driver, "id">>) => Promise<void>;
  changeDriverId: (oldId: string, newId: string) => Promise<void>;
  deleteDriver: (id: string) => Promise<void>;
};

const DriversContext = createContext<DriversContextValue | null>(null);

export function DriversProvider({ children }: { children: ReactNode }) {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const driversRef = ref(db, "drivers");
    const unsub = onValue(driversRef, (snap) => {
      const data = snap.val() as Record<string, Omit<Driver, "id">> | null;
      setDrivers(data ? Object.entries(data).map(([id, d]) => ({ ...d, id })) : []);
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const refresh = useCallback(async () => {
    const snap = await get(ref(db, "drivers"));
    const data = snap.val() as Record<string, Omit<Driver, "id">> | null;
    setDrivers(data ? Object.entries(data).map(([id, d]) => ({ ...d, id })) : []);
    setLoading(false);
  }, []);

  const addDriver = useCallback(async (driver: Omit<Driver, "id">, customId?: string): Promise<string> => {
    const trimmedCustomId = customId?.trim();
    if (trimmedCustomId) {
      await assertIdNotTaken(`drivers/${trimmedCustomId}`, trimmedCustomId);
      await assertCustomIdUsable("DRV", "drivers", trimmedCustomId);
    }
    const driverId = trimmedCustomId || await allocateNextId("DRV", "drivers", drivers.map(d => d.id));
    const driverRef = ref(db, `drivers/${driverId}`);
    await set(driverRef, stripUndefined(driver));
    if (trimmedCustomId) await reserveId("DRV", "drivers", driverId);

    // If bike assigned, update bike record with driverId (only if it still exists)
    if (driver.bikeId) {
      await updateIfExists(`bikes/${driver.bikeId}`, { driverId });
    }

    return driverId;
  }, [drivers]);

  const updateDriver = useCallback(async (id: string, changes: Partial<Omit<Driver, "id">>) => {
    const driverSnap = await get(ref(db, `drivers/${id}`));
    if (!driverSnap.exists()) throw new Error("Driver not found.");
    const currentData = driverSnap.val() as Driver;

    // If bikeId changed, update old and new bike records
    if (changes.bikeId !== undefined) {
      const oldBikeId = currentData.bikeId;

      // Remove driverId from old bike
      if (oldBikeId && oldBikeId !== changes.bikeId) {
        await updateIfExists(`bikes/${oldBikeId}`, { driverId: null });
      }

      // Add driverId to new bike
      if (changes.bikeId) {
        await updateIfExists(`bikes/${changes.bikeId}`, { driverId: id });
      }
    }

    await update(ref(db, `drivers/${id}`), stripUndefined(changes));
  }, []);

  const changeDriverId = useCallback(async (oldId: string, newId: string) => {
    const oldRef = ref(db, `drivers/${oldId}`);
    const snapshot = await get(oldRef);
    if (!snapshot.exists()) throw new Error("Driver not found");
    await assertIdNotTaken(`drivers/${newId}`, newId);
    const data = snapshot.val();

    const bikesSnap = await get(ref(db, "bikes"));
    const bikesData = (bikesSnap.val() ?? {}) as Record<string, { driverId?: string }>;
    const updates: Record<string, unknown> = {
      [`drivers/${newId}`]: data,
      [`drivers/${oldId}`]: null,
    };

    // Keep every bike pointing at this driver linked to the new ID
    for (const [bikeId, bike] of Object.entries(bikesData)) {
      if (bike?.driverId === oldId) updates[`bikes/${bikeId}/driverId`] = newId;
    }

    await update(ref(db), updates);
    await Promise.all([
      reserveId("DRV", "drivers", oldId),
      reserveId("DRV", "drivers", newId),
    ]);
  }, []);

  const deleteDriver = useCallback(async (id: string) => {
    const [bikesSnap, attendanceSnap, trackersSnap] = await Promise.all([
      get(ref(db, "bikes")),
      get(ref(db, "attendance")),
      get(ref(db, "couriertrack/iosTrackers")).catch(() => null),
    ]);
    const bikesData = (bikesSnap.val() ?? {}) as Record<string, { driverId?: string }>;
    const updates: Record<string, null> = { [`drivers/${id}`]: null };

    // Detach every bike assigned to this driver (not only driver.bikeId,
    // which may be stale or out of sync).
    for (const [bikeId, bike] of Object.entries(bikesData)) {
      if (bike?.driverId === id) updates[`bikes/${bikeId}/driverId`] = null;
    }

    // End any open shift for this driver; otherwise it stays "active" forever.
    const attendanceData = (attendanceSnap.val() ?? {}) as Record<
      string,
      { driverId?: string; clockOut?: string | null }
    >;
    for (const [recordId, record] of Object.entries(attendanceData)) {
      if (record?.driverId === id && !record.clockOut) {
        updates[`attendance/${recordId}`] = null;
      }
    }

    // Revoke OwnTracks devices linked to this driver so they stop posting
    // locations for a deleted record.
    const trackersData = (trackersSnap?.val() ?? {}) as Record<
      string,
      { driverId?: string }
    >;
    for (const [tokenHash, tracker] of Object.entries(trackersData)) {
      if (tracker?.driverId === id) {
        updates[`couriertrack/iosTrackers/${tokenHash}`] = null;
      }
    }

    await update(ref(db), updates);
    await reserveId("DRV", "drivers", id);
  }, []);

  return (
    <DriversContext.Provider value={{ drivers, loading, refresh, addDriver, updateDriver, changeDriverId, deleteDriver }}>
      {children}
    </DriversContext.Provider>
  );
}

export function useDrivers() {
  const ctx = useContext(DriversContext);
  if (!ctx) throw new Error("useDrivers must be used within DriversProvider");
  return ctx;
}
