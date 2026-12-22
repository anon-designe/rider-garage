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
import type { Bike } from "@/types/bike";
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

type BikesContextValue = {
  bikes: Bike[];
  loading: boolean;
  /** Re-reads the bikes node from Firebase (used by the dashboard Refresh button). */
  refresh: () => Promise<void>;
  addBike: (bike: Omit<Bike, "id">, customId?: string) => Promise<string>;
  updateBike: (id: string, changes: Partial<Omit<Bike, "id">>) => Promise<void>;
  changeBikeId: (oldId: string, newId: string) => Promise<void>;
  deleteBike: (id: string) => Promise<void>;
};

const BikesContext = createContext<BikesContextValue | null>(null);

export function BikesProvider({ children }: { children: ReactNode }) {
  const [bikes, setBikes] = useState<Bike[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const bikesRef = ref(db, "bikes");
    const unsub = onValue(bikesRef, (snap) => {
      const data = snap.val() as Record<string, Omit<Bike, "id">> | null;
      setBikes(data ? Object.entries(data).map(([id, b]) => ({ ...b, id })) : []);
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const refresh = useCallback(async () => {
    const snap = await get(ref(db, "bikes"));
    const data = snap.val() as Record<string, Omit<Bike, "id">> | null;
    setBikes(data ? Object.entries(data).map(([id, b]) => ({ ...b, id })) : []);
    setLoading(false);
  }, []);

  const addBike = useCallback(async (bike: Omit<Bike, "id">, customId?: string): Promise<string> => {
    const trimmedCustomId = customId?.trim();
    if (trimmedCustomId) {
      await assertIdNotTaken(`bikes/${trimmedCustomId}`, trimmedCustomId);
      await assertCustomIdUsable("BK", "bikes", trimmedCustomId);
    }
    const bikeId = trimmedCustomId || await allocateNextId("BK", "bikes", bikes.map(b => b.id));
    const bikeRef = ref(db, `bikes/${bikeId}`);
    await set(bikeRef, stripUndefined(bike));
    if (trimmedCustomId) await reserveId("BK", "bikes", bikeId);

    // If driver assigned, update driver record with bikeId (only if it exists)
    if (bike.driverId) {
      await updateIfExists(`drivers/${bike.driverId}`, { bikeId });
    }

    return bikeId;
  }, [bikes]);

  const updateBike = useCallback(async (id: string, changes: Partial<Omit<Bike, "id">>) => {
    const bikeSnap = await get(ref(db, `bikes/${id}`));
    if (!bikeSnap.exists()) throw new Error("Bike not found.");
    const currentData = bikeSnap.val() as Bike;

    // If driverId changed, update old and new driver records
    if (changes.driverId !== undefined) {
      const oldDriverId = currentData.driverId;

      // Remove bikeId from old driver
      if (oldDriverId && oldDriverId !== changes.driverId) {
        await updateIfExists(`drivers/${oldDriverId}`, { bikeId: null });
      }

      // Add bikeId to new driver
      if (changes.driverId) {
        await updateIfExists(`drivers/${changes.driverId}`, { bikeId: id });
      }
    }

    await update(ref(db, `bikes/${id}`), stripUndefined(changes));
  }, []);

  const changeBikeId = useCallback(async (oldId: string, newId: string) => {
    const oldRef = ref(db, `bikes/${oldId}`);
    const snapshot = await get(oldRef);
    if (!snapshot.exists()) throw new Error("Bike not found");
    await assertIdNotTaken(`bikes/${newId}`, newId);
    const data = snapshot.val();

    const driversSnap = await get(ref(db, "drivers"));
    const driversData = (driversSnap.val() ?? {}) as Record<string, { bikeId?: string }>;
    const updates: Record<string, unknown> = {
      [`bikes/${newId}`]: data,
      [`bikes/${oldId}`]: null,
    };

    for (const [driverId, driver] of Object.entries(driversData)) {
      if (driver?.bikeId === oldId) updates[`drivers/${driverId}/bikeId`] = newId;
    }

    await update(ref(db), updates);
    await Promise.all([
      reserveId("BK", "bikes", oldId),
      reserveId("BK", "bikes", newId),
    ]);
  }, []);

  const deleteBike = useCallback(async (id: string) => {
    const driversSnap = await get(ref(db, "drivers"));
    const driversData = (driversSnap.val() ?? {}) as Record<string, { bikeId?: string }>;
    const updates: Record<string, null> = { [`bikes/${id}`]: null };

    // Detach every driver pointing at this bike
    for (const [driverId, driver] of Object.entries(driversData)) {
      if (driver?.bikeId === id) updates[`drivers/${driverId}/bikeId`] = null;
    }

    await update(ref(db), updates);
    await reserveId("BK", "bikes", id);
  }, []);

  return (
    <BikesContext.Provider value={{ bikes, loading, refresh, addBike, updateBike, changeBikeId, deleteBike }}>
      {children}
    </BikesContext.Provider>
  );
}

export function useBikes() {
  const ctx = useContext(BikesContext);
  if (!ctx) throw new Error("useBikes must be used within BikesProvider");
  return ctx;
}
