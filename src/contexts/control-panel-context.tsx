"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import {
  ref,
  onValue,
  push,
  set,
  update,
  remove,
  get,
} from "firebase/database";
import { db } from "@/lib/firebase";
import type { User } from "@/types/user";
import type { Garage } from "@/types/garage";
import type { DeliveryCategory } from "@/types/delivery-category";
import { DELIVERY_CATEGORIES } from "@/types/delivery-category";
import { hashPassword, isHashedPassword } from "@/lib/crypto";
import { allocateNextId, assertCustomIdUsable, reserveId } from "@/lib/sequential-id";
import { updateIfExists } from "@/lib/db-helpers";

async function assertIdNotTaken(path: string, id: string): Promise<void> {
  const snap = await get(ref(db, path));
  if (snap.exists()) throw new Error(`ID "${id}" already exists.`);
}

/* ── seed admin on first run ────────────────────────────────────── */
const SEED_ADMIN: Omit<User, "id"> = {
  name: "Ahmed Hassan",
  username: "ahmed",
  password: "admin123",
  email: "ahmed@ridergarage.com",
  phone: "+964 770 123 4567",
  role: "admin",
};

let seedAdminRequested = false;
let seedCategoriesRequested = false;

/* ── helpers ── */
function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as Partial<T>;
}

type ControlPanelContextValue = {
  users: User[];
  garages: Garage[];
  deliveryCategories: DeliveryCategory[];
  loading: boolean;
  /** Re-reads users, garages and categories (used by the dashboard Refresh button). */
  refresh: () => Promise<void>;
  addUser: (user: Omit<User, "id">, customId?: string) => Promise<string>;
  updateUser: (id: string, changes: Partial<Omit<User, "id">>) => Promise<void>;
  changeUserId: (oldId: string, newId: string) => Promise<void>;
  deleteUser: (id: string) => Promise<void>;
  addGarage: (garage: Omit<Garage, "id">, customId?: string) => Promise<string>;
  updateGarage: (id: string, changes: Partial<Omit<Garage, "id">>) => Promise<void>;
  changeGarageId: (oldId: string, newId: string) => Promise<void>;
  deleteGarage: (id: string) => Promise<void>;
  addDeliveryCategory: (category: Omit<DeliveryCategory, "id">, customId?: string) => Promise<string>;
  updateDeliveryCategory: (id: string, changes: Partial<Omit<DeliveryCategory, "id">>) => Promise<void>;
  changeDeliveryCategoryId: (oldId: string, newId: string) => Promise<void>;
  deleteDeliveryCategory: (id: string) => Promise<void>;
};

const ControlPanelContext = createContext<ControlPanelContextValue | null>(null);

export function ControlPanelProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<User[]>([]);
  const [garages, setGarages] = useState<Garage[]>([]);
  const [deliveryCategories, setDeliveryCategories] = useState<DeliveryCategory[]>([]);
  const [loading, setLoading] = useState(true);

  /* ── Real-time listeners ── */
  useEffect(() => {
    let usersReady = false;
    let garagesReady = false;
    let deliveryCategoriesReady = false;

    const checkDone = () => {
      if (usersReady && garagesReady && deliveryCategoriesReady) setLoading(false);
    };

    const usersRef = ref(db, "users");
    const unsubUsers = onValue(usersRef, (snap) => {
      const data = snap.val() as Record<string, Omit<User, "id">> | null;
      if (data) {
        setUsers(Object.entries(data).map(([id, u]) => ({ ...u, id })));
      } else if (!seedAdminRequested) {
        /* Seed admin on first run (guard against duplicate seeding from repeated null snapshots) */
        seedAdminRequested = true;
        const adminRef = push(ref(db, "users"));
        const adminId = adminRef.key!;
        void (async () => {
          try {
            const seededAdmin = { ...SEED_ADMIN, password: await hashPassword(SEED_ADMIN.password) };
            await set(adminRef, seededAdmin);
            setUsers([{ ...seededAdmin, id: adminId }]);
          } catch (err) {
            seedAdminRequested = false;
            console.warn("Failed to seed admin user", err);
          }
        })();

        /* Seed default delivery categories on first run */
        if (!seedCategoriesRequested) {
          seedCategoriesRequested = true;
          const categoriesRef = ref(db, "deliveryCategories");
          get(categoriesRef)
            .then((catSnap) => {
              if (!catSnap.exists()) {
                const promises = DELIVERY_CATEGORIES.map(async (cat) => {
                  const catRef = push(ref(db, "deliveryCategories"));
                  await set(catRef, cat);
                });
                return Promise.all(promises);
              }
            })
            .catch((err) => {
              seedCategoriesRequested = false;
              console.warn("Failed to seed delivery categories", err);
            });
        }
      }
      usersReady = true;
      checkDone();
    });

    const garagesRef = ref(db, "garages");
    const unsubGarages = onValue(garagesRef, (snap) => {
      const data = snap.val() as Record<string, Omit<Garage, "id">> | null;
      setGarages(data ? Object.entries(data).map(([id, g]) => ({ ...g, id })) : []);
      garagesReady = true;
      checkDone();
    });

    const deliveryCategoriesRef = ref(db, "deliveryCategories");
    const unsubDeliveryCategories = onValue(deliveryCategoriesRef, (snap) => {
      const data = snap.val() as Record<string, Omit<DeliveryCategory, "id">> | null;
      setDeliveryCategories(data ? Object.entries(data).map(([id, c]) => ({ ...c, id })) : []);
      deliveryCategoriesReady = true;
      checkDone();
    });

    return () => {
      unsubUsers();
      unsubGarages();
      unsubDeliveryCategories();
    };
  }, []);

  const refresh = useCallback(async () => {
    const [usersSnap, garagesSnap, categoriesSnap] = await Promise.all([
      get(ref(db, "users")),
      get(ref(db, "garages")),
      get(ref(db, "deliveryCategories")),
    ]);

    const usersData = usersSnap.val() as Record<string, Omit<User, "id">> | null;
    const garagesData = garagesSnap.val() as Record<string, Omit<Garage, "id">> | null;
    const categoriesData = categoriesSnap.val() as Record<string, Omit<DeliveryCategory, "id">> | null;

    setUsers(usersData ? Object.entries(usersData).map(([id, u]) => ({ ...u, id })) : []);
    setGarages(garagesData ? Object.entries(garagesData).map(([id, g]) => ({ ...g, id })) : []);
    setDeliveryCategories(categoriesData ? Object.entries(categoriesData).map(([id, c]) => ({ ...c, id })) : []);
    setLoading(false);
  }, []);

  /* ── Users CRUD ── */
  const addUser = useCallback(async (user: Omit<User, "id">, customId?: string): Promise<string> => {
    const trimmedCustomId = customId?.trim();
    if (trimmedCustomId) {
      await assertIdNotTaken(`users/${trimmedCustomId}`, trimmedCustomId);
      await assertCustomIdUsable("USR", "users", trimmedCustomId);
    }
    const userId = trimmedCustomId || await allocateNextId("USR", "users", users.map(u => u.id));
    const userRef = ref(db, `users/${userId}`);
    const password =
      user.password && !isHashedPassword(user.password)
        ? await hashPassword(user.password)
        : user.password;
    await set(userRef, stripUndefined({ ...user, password }));
    if (trimmedCustomId) await reserveId("USR", "users", userId);
    if (user.garageId) {
      await updateIfExists(`garages/${user.garageId}`, { managerId: userId });
    }
    return userId;
  }, [users]);

  const updateUser = useCallback(async (id: string, changes: Partial<Omit<User, "id">>) => {
    const currentSnap = await get(ref(db, `users/${id}`));
    if (!currentSnap.exists()) throw new Error("User not found.");
    const oldUser = currentSnap.val() as User;
    if (oldUser.role === "admin" && changes.role && changes.role !== "admin") {
      throw new Error("Cannot change the role of an Admin user.");
    }
    const safeChanges = { ...changes };
    if (safeChanges.password && !isHashedPassword(safeChanges.password)) {
      safeChanges.password = await hashPassword(safeChanges.password);
    }
    await update(ref(db, `users/${id}`), stripUndefined(safeChanges));

    const newGarageId =
      changes.garageId !== undefined
        ? changes.garageId
        : changes.role && changes.role !== "garage"
          ? null
          : oldUser.garageId ?? null;

    if (oldUser.garageId && oldUser.garageId !== newGarageId) {
      await updateIfExists(`garages/${oldUser.garageId}`, { managerId: null });
    }
    if (newGarageId) {
      await updateIfExists(`garages/${newGarageId}`, { managerId: id });
    }
    if (!newGarageId && oldUser.garageId) {
      await updateIfExists(`users/${id}`, { garageId: null });
    }
  }, []);

  const changeUserId = useCallback(async (oldId: string, newId: string) => {
    const oldRef = ref(db, `users/${oldId}`);
    const newRef = ref(db, `users/${newId}`);
    const snapshot = await get(oldRef);
    if (!snapshot.exists()) throw new Error("User not found");
    const data = snapshot.val() as User;
    if (data.role === "admin") {
      throw new Error("Cannot change the ID of an Admin user.");
    }
    await assertIdNotTaken(`users/${newId}`, newId);
    await set(newRef, data);
    await remove(oldRef);
    await Promise.all([
      reserveId("USR", "users", oldId),
      reserveId("USR", "users", newId),
    ]);

    // Update garage reference if user is a manager
    if (data.garageId) {
      await updateIfExists(`garages/${data.garageId}`, { managerId: newId });
    }
  }, []);

  const deleteUser = useCallback(async (id: string) => {
    const userSnap = await get(ref(db, `users/${id}`));
    if (!userSnap.exists()) throw new Error("User not found.");
    if ((userSnap.val() as User).role === "admin") {
      throw new Error("Cannot delete an Admin user.");
    }

    const garagesSnap = await get(ref(db, "garages"));
    const garagesData = (garagesSnap.val() ?? {}) as Record<string, { managerId?: string | null }>;
    const updates: Record<string, null> = { [`users/${id}`]: null };

    for (const [garageId, garage] of Object.entries(garagesData)) {
      if (garage?.managerId === id) {
        updates[`garages/${garageId}/managerId`] = null;
      }
    }

    await update(ref(db), updates);
    await reserveId("USR", "users", id);
  }, []);

  /* ── Garages CRUD ── */
  const addGarage = useCallback(async (garage: Omit<Garage, "id">, customId?: string): Promise<string> => {
    const trimmedCustomId = customId?.trim();
    if (trimmedCustomId) {
      await assertIdNotTaken(`garages/${trimmedCustomId}`, trimmedCustomId);
      await assertCustomIdUsable("GRG", "garages", trimmedCustomId);
    }
    const garageId = trimmedCustomId || await allocateNextId("GRG", "garages", garages.map(g => g.id));
    const garageRef = ref(db, `garages/${garageId}`);
    await set(garageRef, stripUndefined(garage));
    if (trimmedCustomId) await reserveId("GRG", "garages", garageId);
    if (garage.managerId) {
      await updateIfExists(`users/${garage.managerId}`, { garageId });
    }
    return garageId;
  }, [garages]);

  const updateGarage = useCallback(async (id: string, changes: Partial<Omit<Garage, "id">>) => {
    const currentSnap = await get(ref(db, `garages/${id}`));
    if (!currentSnap.exists()) throw new Error("Garage not found.");
    const oldGarage = currentSnap.val() as Garage;
    await update(ref(db, `garages/${id}`), stripUndefined(changes));

    const newManagerId = changes.managerId !== undefined ? changes.managerId : oldGarage.managerId;

    if (oldGarage.managerId && oldGarage.managerId !== newManagerId) {
      await updateIfExists(`users/${oldGarage.managerId}`, { garageId: null });
    }
    if (newManagerId) {
      await updateIfExists(`users/${newManagerId}`, { garageId: id });
    }
  }, []);

  const changeGarageId = useCallback(async (oldId: string, newId: string) => {
    const oldRef = ref(db, `garages/${oldId}`);
    const snapshot = await get(oldRef);
    if (!snapshot.exists()) throw new Error("Garage not found");
    await assertIdNotTaken(`garages/${newId}`, newId);
    const data = snapshot.val();

    const [bikesSnap, driversSnap, usersSnap] = await Promise.all([
      get(ref(db, "bikes")),
      get(ref(db, "drivers")),
      get(ref(db, "users")),
    ]);

    const updates: Record<string, unknown> = {
      [`garages/${newId}`]: data,
      [`garages/${oldId}`]: null,
    };

    const bikesData = (bikesSnap.val() ?? {}) as Record<string, { garageId?: string }>;
    for (const [bikeId, bike] of Object.entries(bikesData)) {
      if (bike?.garageId === oldId) updates[`bikes/${bikeId}/garageId`] = newId;
    }
    const driversData = (driversSnap.val() ?? {}) as Record<string, { garageId?: string }>;
    for (const [driverId, driver] of Object.entries(driversData)) {
      if (driver?.garageId === oldId) updates[`drivers/${driverId}/garageId`] = newId;
    }
    const usersData = (usersSnap.val() ?? {}) as Record<string, { garageId?: string }>;
    for (const [userId, user] of Object.entries(usersData)) {
      if (user?.garageId === oldId) updates[`users/${userId}/garageId`] = newId;
    }
    // Update the manager reference even if their own garageId was not set
    if (data.managerId && usersData[data.managerId]) {
      updates[`users/${data.managerId}/garageId`] = newId;
    }

    await update(ref(db), updates);
    await Promise.all([
      reserveId("GRG", "garages", oldId),
      reserveId("GRG", "garages", newId),
    ]);
  }, []);

  const deleteGarage = useCallback(async (id: string) => {
    const [bikesSnap, driversSnap, usersSnap] = await Promise.all([
      get(ref(db, "bikes")),
      get(ref(db, "drivers")),
      get(ref(db, "users")),
    ]);

    const updates: Record<string, null> = { [`garages/${id}`]: null };

    // Detach every record pointing at the deleted garage so no dangling
    // references remain (they become "Unassigned" instead of broken data).
    const bikesData = (bikesSnap.val() ?? {}) as Record<string, { garageId?: string }>;
    for (const [bikeId, bike] of Object.entries(bikesData)) {
      if (bike?.garageId === id) updates[`bikes/${bikeId}/garageId`] = null;
    }
    const driversData = (driversSnap.val() ?? {}) as Record<string, { garageId?: string }>;
    for (const [driverId, driver] of Object.entries(driversData)) {
      if (driver?.garageId === id) updates[`drivers/${driverId}/garageId`] = null;
    }
    const usersData = (usersSnap.val() ?? {}) as Record<string, { garageId?: string }>;
    for (const [userId, user] of Object.entries(usersData)) {
      if (user?.garageId === id) updates[`users/${userId}/garageId`] = null;
    }

    await update(ref(db), updates);
    await reserveId("GRG", "garages", id);
  }, []);

  /* ── Delivery Categories CRUD ── */
  const addDeliveryCategory = useCallback(async (category: Omit<DeliveryCategory, "id">, customId?: string): Promise<string> => {
    const trimmedCustomId = customId?.trim();
    if (trimmedCustomId) {
      await assertIdNotTaken(`deliveryCategories/${trimmedCustomId}`, trimmedCustomId);
      await assertCustomIdUsable("DC", "deliveryCategories", trimmedCustomId);
    }
    const categoryId = trimmedCustomId || await allocateNextId("DC", "deliveryCategories", deliveryCategories.map(c => c.id));
    const categoryRef = ref(db, `deliveryCategories/${categoryId}`);
    await set(categoryRef, stripUndefined(category));
    if (trimmedCustomId) await reserveId("DC", "deliveryCategories", categoryId);
    return categoryId;
  }, [deliveryCategories]);

  const updateDeliveryCategory = useCallback(async (id: string, changes: Partial<Omit<DeliveryCategory, "id">>) => {
    const updated = await updateIfExists(`deliveryCategories/${id}`, stripUndefined(changes));
    if (!updated) throw new Error("Delivery category not found.");
  }, []);

  const changeDeliveryCategoryId = useCallback(async (oldId: string, newId: string) => {
    const oldRef = ref(db, `deliveryCategories/${oldId}`);
    const snapshot = await get(oldRef);
    if (!snapshot.exists()) throw new Error("Delivery category not found");
    await assertIdNotTaken(`deliveryCategories/${newId}`, newId);
    const data = snapshot.val();

    const driversSnap = await get(ref(db, "drivers"));
    const driversData = (driversSnap.val() ?? {}) as Record<string, {
      deliveryCategoryIds?: string[];
      deliveryCategoryId?: string;
    }>;

    const updates: Record<string, unknown> = {
      [`deliveryCategories/${newId}`]: data,
      [`deliveryCategories/${oldId}`]: null,
    };

    for (const [driverId, driver] of Object.entries(driversData)) {
      if (Array.isArray(driver?.deliveryCategoryIds) && driver.deliveryCategoryIds.includes(oldId)) {
        updates[`drivers/${driverId}/deliveryCategoryIds`] = driver.deliveryCategoryIds.map((cid) =>
          cid === oldId ? newId : cid
        );
      }
      if (driver?.deliveryCategoryId === oldId) {
        updates[`drivers/${driverId}/deliveryCategoryId`] = newId;
      }
    }

    await update(ref(db), updates);
    await Promise.all([
      reserveId("DC", "deliveryCategories", oldId),
      reserveId("DC", "deliveryCategories", newId),
    ]);
  }, []);

  const deleteDeliveryCategory = useCallback(async (id: string) => {
    // Check if any drivers are using this category
    const driversRef = ref(db, "drivers");
    const driversSnap = await get(driversRef);
    if (driversSnap.exists()) {
      const drivers = driversSnap.val() as Record<string, { deliveryCategoryIds?: string[]; deliveryCategoryId?: string }>;
      const driversUsingCategory = Object.entries(drivers).filter(([, driver]) => {
        const ids = driver.deliveryCategoryIds || [];
        return ids.includes(id) || driver.deliveryCategoryId === id;
      });
      if (driversUsingCategory.length > 0) {
        throw new Error(`Cannot delete delivery category: ${driversUsingCategory.length} driver(s) are using it`);
      }
    }
    await remove(ref(db, `deliveryCategories/${id}`));
    await reserveId("DC", "deliveryCategories", id);
  }, []);

  return (
    <ControlPanelContext.Provider
      value={{
        users, garages, deliveryCategories, loading, refresh,
        addUser, updateUser, changeUserId, deleteUser,
        addGarage, updateGarage, changeGarageId, deleteGarage,
        addDeliveryCategory, updateDeliveryCategory, changeDeliveryCategoryId, deleteDeliveryCategory,
      }}
    >
      {children}
    </ControlPanelContext.Provider>
  );
}

export function useUsers() {
  const ctx = useContext(ControlPanelContext);
  if (!ctx) throw new Error("useUsers must be used within ControlPanelProvider");
  const { users, loading, addUser, updateUser, changeUserId, deleteUser } = ctx;
  return { users, loading, addUser, updateUser, changeUserId, deleteUser };
}

export function useGarages() {
  const ctx = useContext(ControlPanelContext);
  if (!ctx) throw new Error("useGarages must be used within ControlPanelProvider");
  const { garages, loading, refresh, addGarage, updateGarage, changeGarageId, deleteGarage } = ctx;
  return { garages, loading, refresh, addGarage, updateGarage, changeGarageId, deleteGarage };
}

export function useDeliveryCategories() {
  const ctx = useContext(ControlPanelContext);
  if (!ctx) throw new Error("useDeliveryCategories must be used within ControlPanelProvider");
  const { deliveryCategories, loading, addDeliveryCategory, updateDeliveryCategory, changeDeliveryCategoryId, deleteDeliveryCategory } = ctx;
  return { deliveryCategories, loading, addDeliveryCategory, updateDeliveryCategory, changeDeliveryCategoryId, deleteDeliveryCategory };
}
