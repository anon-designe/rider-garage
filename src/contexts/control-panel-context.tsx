"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { ref, onValue, set, update, remove, get, db } from "@/lib/rtdb";
import type { User } from "@/types/user";
import type { Garage } from "@/types/garage";
import type { DeliveryCategory } from "@/types/delivery-category";
import { DELIVERY_CATEGORIES } from "@/types/delivery-category";
import { hashPassword, isHashedPassword } from "@/lib/crypto";
import { useAuth } from "@/contexts/auth-context";

let seedCategoriesRequested = false;

/** Strip the password hash before exposing a user record to the UI. */
function sanitizeUser(id: string, user: Omit<User, "id">): User {
  const safe: Omit<User, "id"> = { ...user };
  delete safe.password;
  return { ...safe, id };
}

/* ── helpers ── */
function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as Partial<T>;
}

function generateUserId(existingIds: string[]): string {
  const prefix = "USR-";
  let counter = 1;
  let newId = `${prefix}${String(counter).padStart(3, "0")}`;
  while (existingIds.includes(newId)) {
    counter++;
    newId = `${prefix}${String(counter).padStart(3, "0")}`;
  }
  return newId;
}

function generateGarageId(existingIds: string[]): string {
  const prefix = "GRG-";
  let counter = 1;
  let newId = `${prefix}${String(counter).padStart(3, "0")}`;
  while (existingIds.includes(newId)) {
    counter++;
    newId = `${prefix}${String(counter).padStart(3, "0")}`;
  }
  return newId;
}

function generateDeliveryCategoryId(existingIds: string[]): string {
  const prefix = "DC-";
  let counter = 1;
  let newId = `${prefix}${String(counter).padStart(3, "0")}`;
  while (existingIds.includes(newId)) {
    counter++;
    newId = `${prefix}${String(counter).padStart(3, "0")}`;
  }
  return newId;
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
  const { isAuthenticated } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [garages, setGarages] = useState<Garage[]>([]);
  const [deliveryCategories, setDeliveryCategories] = useState<DeliveryCategory[]>([]);
  const [loading, setLoading] = useState(true);

  /* ── Real-time listeners (only while authenticated) ── */
  useEffect(() => {
    if (!isAuthenticated) {
      setUsers([]);
      setGarages([]);
      setDeliveryCategories([]);
      setLoading(false);
      return;
    }

    setLoading(true);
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
        setUsers(Object.entries(data).map(([id, u]) => sanitizeUser(id, u)));
      } else {
        setUsers([]);

        /* Seed default delivery categories on first run */
        if (!seedCategoriesRequested) {
          seedCategoriesRequested = true;
          const categoriesRef = ref(db, "deliveryCategories");
          get(categoriesRef)
            .then((catSnap) => {
              if (!catSnap.exists()) {
                const promises = DELIVERY_CATEGORIES.map(async (cat) => {
                  const { id, ...catData } = cat;
                  await set(ref(db, `deliveryCategories/${id}`), catData);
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
  }, [isAuthenticated]);

  const refresh = useCallback(async () => {
    if (!isAuthenticated) return;
    const [usersSnap, garagesSnap, categoriesSnap] = await Promise.all([
      get(ref(db, "users")),
      get(ref(db, "garages")),
      get(ref(db, "deliveryCategories")),
    ]);

    const usersData = usersSnap.val() as Record<string, Omit<User, "id">> | null;
    const garagesData = garagesSnap.val() as Record<string, Omit<Garage, "id">> | null;
    const categoriesData = categoriesSnap.val() as Record<string, Omit<DeliveryCategory, "id">> | null;

    setUsers(usersData ? Object.entries(usersData).map(([id, u]) => sanitizeUser(id, u)) : []);
    setGarages(garagesData ? Object.entries(garagesData).map(([id, g]) => ({ ...g, id })) : []);
    setDeliveryCategories(categoriesData ? Object.entries(categoriesData).map(([id, c]) => ({ ...c, id })) : []);
    setLoading(false);
  }, [isAuthenticated]);

  /* ── Users CRUD ── */
  const addUser = useCallback(async (user: Omit<User, "id">, customId?: string): Promise<string> => {
    const userId = customId || generateUserId(users.map(u => u.id));
    const userRef = ref(db, `users/${userId}`);
    const password =
      user.password && !isHashedPassword(user.password)
        ? await hashPassword(user.password)
        : user.password;
    await set(userRef, stripUndefined({ ...user, password }));
    if (user.garageId) {
      await update(ref(db, `garages/${user.garageId}`), { managerId: userId });
    }
    return userId;
  }, [users]);

  const updateUser = useCallback(async (id: string, changes: Partial<Omit<User, "id">>) => {
    const oldUser = users.find((u) => u.id === id);
    if (oldUser?.role === "admin" && changes.role && changes.role !== "admin") {
      throw new Error("Cannot change the role of an Admin user.");
    }
    const safeChanges = { ...changes };
    if (safeChanges.password && !isHashedPassword(safeChanges.password)) {
      safeChanges.password = await hashPassword(safeChanges.password);
    }
    await update(ref(db, `users/${id}`), stripUndefined(safeChanges));

    const newGarageId = changes.garageId !== undefined ? changes.garageId : oldUser?.garageId;

    if (oldUser?.garageId && oldUser.garageId !== newGarageId) {
      await update(ref(db, `garages/${oldUser.garageId}`), { managerId: null });
    }
    if (newGarageId) {
      await update(ref(db, `garages/${newGarageId}`), { managerId: id });
    }
    if (changes.garageId === undefined && oldUser?.garageId) {
      await update(ref(db, `users/${id}`), { garageId: null });
    }
  }, [users]);

  const changeUserId = useCallback(async (oldId: string, newId: string) => {
    const oldUser = users.find((u) => u.id === oldId);
    if (oldUser?.role === "admin") {
      throw new Error("Cannot change the ID of an Admin user.");
    }
    // The password hash is never sent to the browser, so the ID move is done
    // server-side atomically (copy raw record + delete old).
    const response = await fetch("/api/users/move", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oldId, newId }),
    });
    let result: { success?: boolean; message?: string; garageId?: string } = {};
    try {
      result = (await response.json()) as typeof result;
    } catch {
      // Ignore non-JSON response.
    }
    if (!response.ok || !result.success) {
      throw new Error(result.message || "Could not change user ID");
    }

    // Update garage reference if user is a manager
    if (result.garageId) {
      await update(ref(db, `garages/${result.garageId}`), { managerId: newId });
    }
  }, [users]);

  const deleteUser = useCallback(async (id: string) => {
    const user = users.find((u) => u.id === id);
    if (user?.role === "admin") {
      throw new Error("Cannot delete an Admin user.");
    }
    if (user?.garageId) {
      await update(ref(db, `garages/${user.garageId}`), { managerId: null });
    }
    await remove(ref(db, `users/${id}`));
  }, [users]);

  /* ── Garages CRUD ── */
  const addGarage = useCallback(async (garage: Omit<Garage, "id">, customId?: string): Promise<string> => {
    const garageId = customId || generateGarageId(garages.map(g => g.id));
    const garageRef = ref(db, `garages/${garageId}`);
    await set(garageRef, stripUndefined(garage));
    if (garage.managerId) {
      await update(ref(db, `users/${garage.managerId}`), { garageId: garageId });
    }
    return garageId;
  }, [garages]);

  const updateGarage = useCallback(async (id: string, changes: Partial<Omit<Garage, "id">>) => {
    const oldGarage = garages.find((g) => g.id === id);
    await update(ref(db, `garages/${id}`), stripUndefined(changes));

    const newManagerId = changes.managerId !== undefined ? changes.managerId : oldGarage?.managerId;

    if (oldGarage?.managerId && oldGarage.managerId !== newManagerId) {
      await update(ref(db, `users/${oldGarage.managerId}`), { garageId: null });
    }
    if (newManagerId) {
      await update(ref(db, `users/${newManagerId}`), { garageId: id });
    }
  }, [garages]);

  const changeGarageId = useCallback(async (oldId: string, newId: string) => {
    const oldRef = ref(db, `garages/${oldId}`);
    const newRef = ref(db, `garages/${newId}`);
    const snapshot = await get(oldRef);
    if (!snapshot.exists()) throw new Error("Garage not found");
    const data = snapshot.val() as Omit<Garage, "id">;
    await set(newRef, data);
    await remove(oldRef);

    // Update user reference if garage has a manager
    if (data.managerId) {
      await update(ref(db, `users/${data.managerId}`), { garageId: newId });
    }
  }, []);

  const deleteGarage = useCallback(async (id: string) => {
    const garage = garages.find((g) => g.id === id);
    if (!garage) return;

    // Release the manager link so the user isn't orphaned in a deleted garage
    if (garage.managerId) {
      await update(ref(db, `users/${garage.managerId}`), { garageId: null });
    }
    await remove(ref(db, `garages/${id}`));
  }, [garages]);

  /* ── Delivery Categories CRUD ── */
  const addDeliveryCategory = useCallback(async (category: Omit<DeliveryCategory, "id">, customId?: string): Promise<string> => {
    const categoryId = customId || generateDeliveryCategoryId(deliveryCategories.map(c => c.id));
    const categoryRef = ref(db, `deliveryCategories/${categoryId}`);
    await set(categoryRef, stripUndefined(category));
    return categoryId;
  }, [deliveryCategories]);

  const updateDeliveryCategory = useCallback(async (id: string, changes: Partial<Omit<DeliveryCategory, "id">>) => {
    await update(ref(db, `deliveryCategories/${id}`), stripUndefined(changes));
  }, []);

  const changeDeliveryCategoryId = useCallback(async (oldId: string, newId: string) => {
    const oldRef = ref(db, `deliveryCategories/${oldId}`);
    const newRef = ref(db, `deliveryCategories/${newId}`);
    const snapshot = await get(oldRef);
    if (!snapshot.exists()) throw new Error("Delivery category not found");
    const data = snapshot.val();
    await set(newRef, data);
    await remove(oldRef);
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
