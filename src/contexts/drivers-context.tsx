"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { ref, onValue, set, update, remove, get } from "firebase/database";
import { db } from "@/lib/firebase";
import { useAuth } from "@/contexts/auth-context";
import type { Driver } from "@/types/driver";

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as Partial<T>;
}

function generateDriverId(existingIds: string[]): string {
  const prefix = "DRV-";
  let counter = 1;
  let newId = `${prefix}${String(counter).padStart(3, "0")}`;
  while (existingIds.includes(newId)) {
    counter++;
    newId = `${prefix}${String(counter).padStart(3, "0")}`;
  }
  return newId;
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
  const { isAuthenticated } = useAuth();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isAuthenticated) {
      setDrivers([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const driversRef = ref(db, "drivers");
    const unsub = onValue(driversRef, (snap) => {
      const data = snap.val() as Record<string, Omit<Driver, "id">> | null;
      setDrivers(data ? Object.entries(data).map(([id, d]) => ({ ...d, id })) : []);
      setLoading(false);
    });
    return () => unsub();
  }, [isAuthenticated]);

  const refresh = useCallback(async () => {
    if (!isAuthenticated) return;
    const snap = await get(ref(db, "drivers"));
    const data = snap.val() as Record<string, Omit<Driver, "id">> | null;
    setDrivers(data ? Object.entries(data).map(([id, d]) => ({ ...d, id })) : []);
    setLoading(false);
  }, [isAuthenticated]);

  const addDriver = useCallback(async (driver: Omit<Driver, "id">, customId?: string): Promise<string> => {
    const driverId = customId || generateDriverId(drivers.map(d => d.id));
    const driverRef = ref(db, `drivers/${driverId}`);
    await set(driverRef, stripUndefined(driver));

    // If bike assigned, update bike record with driverId
    if (driver.bikeId) {
      await update(ref(db, `bikes/${driver.bikeId}`), { driverId });
    }

    return driverId;
  }, [drivers]);

  const updateDriver = useCallback(async (id: string, changes: Partial<Omit<Driver, "id">>) => {
    // If bikeId changed, update old and new bike records
    if (changes.bikeId !== undefined) {
      // Get current driver data to find old bike
      const driverSnap = await get(ref(db, `drivers/${id}`));
      const currentData = driverSnap.val() as Driver | null;
      const oldBikeId = currentData?.bikeId;

      // Remove driverId from old bike
      if (oldBikeId && oldBikeId !== changes.bikeId) {
        await update(ref(db, `bikes/${oldBikeId}`), { driverId: null });
      }

      // Add driverId to new bike
      if (changes.bikeId) {
        await update(ref(db, `bikes/${changes.bikeId}`), { driverId: id });
      }
    }

    await update(ref(db, `drivers/${id}`), stripUndefined(changes));
  }, []);

  const changeDriverId = useCallback(async (oldId: string, newId: string) => {
    const oldRef = ref(db, `drivers/${oldId}`);
    const newRef = ref(db, `drivers/${newId}`);

    // 1) Write the new record FIRST. Only after it is confirmed written do we remove the old one.
    const snapshot = await get(oldRef);
    if (!snapshot.exists()) throw new Error("Driver not found");
    const data = snapshot.val();

    const nextId = newId || oldId;
    if (nextId === oldId) return; // no-op

    // Refuse to overwrite an existing record with the target ID
    const targetExists = (await get(newRef)).exists();
    if (targetExists) throw new Error(`Driver ID "${newId}" already exists`);

    // Write new node and verify it landed before removing the old one
    await set(newRef, data);
    const verify = await get(newRef);
    if (!verify.exists()) throw new Error("Failed to copy driver to new ID (new record missing). Old record preserved.");

    // Now safe to remove the old record
    await remove(oldRef);
  }, []);

  const deleteDriver = useCallback(async (id: string) => {
    if (!id) return;

    const driverSnap = await get(ref(db, `drivers/${id}`));
    const driverData = driverSnap.val() as Driver | null;

    if (!driverData) return; // already gone

    // Release the bike link BEFORE removing the driver so the bike stays consistent
    if (driverData?.bikeId) {
      await update(ref(db, `bikes/${driverData.bikeId}`), { driverId: null });
    }

    await remove(ref(db, `drivers/${id}`));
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
