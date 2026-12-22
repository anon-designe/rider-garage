"use client";

import { useState, useEffect, useMemo } from "react";
import { X, Save, UserCog } from "lucide-react";
import type { Driver } from "@/types/driver";
import type { BikeTypeId } from "@/types/bike";
import { BIKE_TYPES } from "@/types/bike";
import { useBikes } from "@/contexts/bikes-context";
import { useGarages, useDeliveryCategories } from "@/contexts/control-panel-context";
import { useModalBehavior } from "@/hooks/use-modal";
import { driverEditSchema, type DriverEditFormData } from "@/lib/schemas";

type EditDriverModalProps = {
  driver: Driver | null;
  onSave: (id: string, changes: Partial<Omit<Driver, "id">>) => void | Promise<unknown>;
  onChangeId?: (oldId: string, newId: string) => Promise<void>;
  onClose: () => void;
  existingIds?: string[];
  existingNames?: string[];
  existingPhones?: string[];
  existingAppIds?: string[];
};

export function EditDriverModal({ driver, onSave, onChangeId, onClose, existingIds = [], existingNames = [], existingPhones = [], existingAppIds = [] }: EditDriverModalProps) {
  useModalBehavior(true, onClose);
  const { bikes } = useBikes();
  const { garages } = useGarages();
  const { deliveryCategories } = useDeliveryCategories();

  // Show unassigned bikes plus the driver's current bike
  const availableBikes = useMemo(() => {
    const unassigned = bikes.filter(b => !b.driverId);
    if (driver?.bikeId) {
      const currentBike = bikes.find(b => b.id === driver.bikeId);
      if (currentBike) {
        return [...unassigned, currentBike];
      }
    }
    return unassigned;
  }, [bikes, driver?.bikeId]);
  const [customId, setCustomId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [joinDate, setJoinDate] = useState("");
  const [appId, setAppId] = useState("");
  const [garageId, setGarageId] = useState("");
  const [preferredBikeType, setPreferredBikeType] = useState<BikeTypeId>("electric_motorcycle");
  const [bikeId, setBikeId] = useState("");
  const [deliveryCategoryIds, setDeliveryCategoryIds] = useState<string[]>([]);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (driver) {
      setCustomId(driver.id);
      setName(driver.name);
      setPhone(driver.phone);
      setJoinDate(driver.joinDate ?? "");
      setAppId(driver.appId ?? "");
      setGarageId(driver.garageId ?? "");
      setPreferredBikeType(driver.preferredBikeType ?? "electric_motorcycle");
      setBikeId(driver.bikeId ?? "");
      setDeliveryCategoryIds(driver.deliveryCategoryIds ?? []);
    }
  }, [driver]);

  const otherIds = driver ? existingIds.filter(id => id !== driver.id) : existingIds;
  const isDuplicateId = customId.trim() !== "" && otherIds.includes(customId.trim());
  const hasIdChanged = driver && customId.trim() !== driver.id;
  
  // Check for duplicates (exclude current driver)
  const otherNames = driver ? existingNames.filter(n => n.toLowerCase() !== driver.name.toLowerCase()) : existingNames;
  const otherPhones = driver ? existingPhones.filter(p => p !== driver.phone) : existingPhones;
  const otherAppIds = driver ? existingAppIds.filter(a => a.toLowerCase() !== driver.appId?.toLowerCase()) : existingAppIds;
  
  // Enhanced name normalization for better duplicate detection
  const normalizeName = (name: string) => {
    return name.trim()
      .toLowerCase()
      .replace(/\s+/g, ' ') // Replace multiple spaces with single space
      .replace(/[^\w\s]/g, ''); // Remove special characters except spaces
  };
  
  const isDuplicateName = name.trim() !== "" && otherNames.some(n => {
    const existingNormalized = normalizeName(n);
    const newNormalized = normalizeName(name);
    return existingNormalized === newNormalized;
  });
  const isDuplicatePhone = phone.trim() !== "" && otherPhones.includes(phone.trim());
  const isDuplicateAppId = appId.trim() !== "" && otherAppIds.some(a => a.toLowerCase() === appId.trim().toLowerCase());

  const nameWarning = isDuplicateName ? "Warning: This name is already used by another driver." : "";

  const phoneWarning = useMemo(() => {
    if (isDuplicatePhone) {
      const conflictNames = otherNames.filter((_, i) => otherPhones[i] === phone.trim()).join(', ');
      return `Warning: Phone number is already used by: ${conflictNames || "another driver"}`;
    }
    return "";
  }, [isDuplicatePhone, phone, otherPhones, otherNames]);

  const appIdWarning = useMemo(() => {
    if (isDuplicateAppId) {
      const conflictNames = otherNames.filter((_, i) => otherAppIds[i]?.toLowerCase() === appId.trim().toLowerCase()).join(', ');
      return `Warning: App ID is already used by: ${conflictNames || "another driver"}`;
    }
    return "";
  }, [isDuplicateAppId, appId, otherAppIds, otherNames]);

  if (!driver) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setValidationErrors({});
    setSubmitError("");
    
    if (!name.trim() || !appId.trim() || !driver) return;
    if (isDuplicateId) return;

    // Validate with Zod
    const formData: DriverEditFormData = {
      name,
      phone: phone || "",
      joinDate: joinDate || "",
      appId: appId || "",
      garageId: garageId || "",
      bikeId: bikeId || "",
      notes: "",
    };
    
    const result = driverEditSchema.safeParse(formData);
    if (!result.success) {
      const errors: Record<string, string> = {};
      result.error.issues.forEach((err) => {
        if (err.path[0]) {
          errors[err.path[0] as string] = err.message;
        }
      });
      setValidationErrors(errors);
      return;
    }

    const nextId = customId.trim() || driver.id;
    const changes: Partial<Omit<Driver, "id">> = {
      name,
      phone,
      appId: appId.trim(),
      preferredBikeType,
    };
    // Use undefined to clear values
    if (joinDate) changes.joinDate = joinDate;
    if (garageId) changes.garageId = garageId;
    if (bikeId) changes.bikeId = bikeId;
    if (deliveryCategoryIds.length > 0) changes.deliveryCategoryIds = deliveryCategoryIds;

    setSubmitting(true);
    try {
      // Change the ID first, then save edits under the NEW id so the old id
      // is not recreated as a partial ghost record.
      if (hasIdChanged && onChangeId && nextId !== driver.id) {
        await onChangeId(driver.id, nextId);
      }
      await onSave(nextId, changes);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to save changes. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-surface-950/60 backdrop-blur-sm" />
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-black/5 flex flex-col">
        {/* Header */}
        <div className="relative bg-gradient-to-br from-surface-900 to-surface-800 p-5 text-white">
          <div className="absolute inset-0 opacity-10" style={{ backgroundImage: "radial-gradient(circle at 20% 30%, #fff 1px, transparent 1px)", backgroundSize: "24px 24px" }} />
          <div className="relative flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white ring-1 ring-white/20 backdrop-blur-md">
                <UserCog className="h-5 w-5" />
              </div>
              <h3 className="text-lg font-bold tracking-tight">Edit Driver</h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-slate-300 ring-1 ring-white/15 backdrop-blur-sm transition-colors hover:bg-white/20 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto space-y-4 p-5 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Driver ID</label>
              <input
                type="text"
                value={customId}
                onChange={(e) => setCustomId(e.target.value)}
                placeholder="e.g. DRV-001"
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-slate-400 outline-none focus:ring-2 ${
                  isDuplicateId
                    ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100"
                    : hasIdChanged && !isDuplicateId
                    ? "border-amber-400 focus:border-amber-400 focus:ring-amber-100"
                    : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {isDuplicateId && (
                <p className="text-xs text-rose-500 flex items-center gap-1">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500" />
                  ID exists
                </p>
              )}
              {hasIdChanged && !isDuplicateId && (
                <p className="text-xs text-amber-600 flex items-center gap-1">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-500" />
                  ID will change
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => { setName(e.target.value); setValidationErrors(prev => ({ ...prev, name: '' })); }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                  validationErrors.name ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {validationErrors.name && <p className="text-xs text-rose-500">{validationErrors.name}</p>}
              {nameWarning && <p className="text-xs text-amber-600 font-medium flex items-center gap-1">⚠️ {nameWarning}</p>}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => { setPhone(e.target.value); setValidationErrors(prev => ({ ...prev, phone: '' })); }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                  validationErrors.phone ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {validationErrors.phone && <p className="text-xs text-rose-500">{validationErrors.phone}</p>}
              {phoneWarning && <p className="text-xs text-amber-600 font-medium flex items-center gap-1">⚠️ {phoneWarning}</p>}
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Join Date</label>
              <input
                type="date"
                value={joinDate}
                onChange={(e) => setJoinDate(e.target.value)}
                className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">App ID</label>
              <input
                type="text"
                required
                value={appId}
                onChange={(e) => { setAppId(e.target.value); setValidationErrors(prev => ({ ...prev, appId: '' })); }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                  validationErrors.appId ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {validationErrors.appId && <p className="text-xs text-rose-500">{validationErrors.appId}</p>}
              {appIdWarning && <p className="text-xs text-amber-600 font-medium flex items-center gap-1">⚠️ {appIdWarning}</p>}
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Garage</label>
              <select
                value={garageId}
                onChange={(e) => setGarageId(e.target.value)}
                className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              >
                <option value="">No Garage</option>
                {garages.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Preferred Bike Type</label>
              <select
                value={preferredBikeType}
                onChange={(e) => setPreferredBikeType(e.target.value as BikeTypeId)}
                className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              >
                {BIKE_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Assigned Bike</label>
              <select
                value={bikeId}
                onChange={(e) => setBikeId(e.target.value)}
                className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              >
                <option value="">
                  {availableBikes.length === 0 ? "No available bikes" : "Waiting"}
                </option>
                {availableBikes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.plateNumber}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-surface-900">Delivery Categories</label>
            <div className="flex flex-wrap gap-3">
              {deliveryCategories
                .filter(cat => cat.isActive !== false)
                .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
                .map((cat) => (
                  <label key={cat.id} className="flex items-center gap-2 cursor-pointer hover:bg-surface-50 px-3 py-2 rounded-lg border border-surface-200 transition-colors">
                    <input
                      type="checkbox"
                      checked={deliveryCategoryIds.includes(cat.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setDeliveryCategoryIds([...deliveryCategoryIds, cat.id]);
                        } else {
                          setDeliveryCategoryIds(deliveryCategoryIds.filter(id => id !== cat.id));
                        }
                      }}
                      className="h-4 w-4 text-brand-600 border-surface-300 rounded focus:ring-brand-500"
                    />
                    <div className="flex items-center gap-2">
                      <div 
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="text-sm text-surface-900">{cat.name}</span>
                    </div>
                  </label>
                ))}
            </div>
          </div>

          {submitError && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-600 ring-1 ring-rose-100">
              {submitError}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-surface-200 bg-white px-5 py-2.5 text-sm font-semibold text-surface-700 shadow-sm transition-all hover:bg-surface-50 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isDuplicateId || submitting}
              className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold shadow-md transition-all active:scale-[0.98] ${
                isDuplicateId || submitting
                  ? "bg-surface-200 text-slate-400 cursor-not-allowed"
                  : "bg-brand-600 text-white shadow-brand-200 hover:bg-brand-700 hover:shadow-lg"
              }`}
            >
              <Save className="h-4 w-4" />
              {submitting ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
