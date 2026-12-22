"use client";

import { useState, useEffect } from "react";
import { X, Plus } from "lucide-react";
import type { Garage } from "@/types/garage";
import { useUsers } from "@/contexts/control-panel-context";
import { useModalBehavior } from "@/hooks/use-modal";
import { garageSchema, type GarageFormData } from "@/lib/schemas";
import { nextIdFromExisting, peekNextId } from "@/lib/sequential-id";

type AddGarageModalProps = {
  onSubmit: (garage: Omit<Garage, "id">, customId?: string) => void | Promise<unknown>;
  onClose: () => void;
  existingNames?: string[];
  existingIds?: string[];
};

export function AddGarageModal({ onSubmit, onClose, existingNames = [], existingIds = [] }: AddGarageModalProps) {
  useModalBehavior(true, onClose);
  const { users } = useUsers();
  const garageManagers = users.filter((u) => u.role === "garage");

  const [customId, setCustomId] = useState("");
  const [customIdTouched, setCustomIdTouched] = useState(false);
  const [suggestedId, setSuggestedId] = useState(() => nextIdFromExisting("GRG", existingIds));
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [capacity, setCapacity] = useState(1);
  const [managerId, setManagerId] = useState("");
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Preview the next unused ID (never reuses IDs of deleted garages)
  useEffect(() => {
    let cancelled = false;
    setSuggestedId(nextIdFromExisting("GRG", existingIds));
    void peekNextId("GRG", "garages", existingIds).then((id) => {
      if (!cancelled) setSuggestedId(id);
    });
    return () => {
      cancelled = true;
    };
  }, [existingIds]);

  const idValue = customIdTouched ? customId : suggestedId;

  // Duplicate checks
  const isDuplicateId = customIdTouched && customId.trim() !== "" && existingIds.includes(customId.trim());
  const isDuplicateName = name.trim() !== "" && existingNames.includes(name.trim().toLowerCase());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setValidationErrors({});
    setSubmitError("");
    
    if (isDuplicateName || isDuplicateId) return;
    
    // Validate with Zod
    const formData: GarageFormData = {
      name,
      location,
      capacity,
      managerId: managerId || undefined,
    };
    
    const result = garageSchema.safeParse(formData);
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
    
    const payload: Omit<Garage, "id"> = { name, location, capacity };
    if (managerId) payload.managerId = managerId;
    setSubmitting(true);
    try {
      await onSubmit(payload, customIdTouched ? customId.trim() || undefined : undefined);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to add garage. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-surface-950/60 backdrop-blur-sm"
      />
      <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-surface-900">
            Add New Garage
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-surface-100 hover:text-surface-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* ID + Name */}
          <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">
                Garage ID <span className="text-slate-400 text-xs font-normal">(auto)</span>
              </label>
              <input
                type="text"
                value={idValue}
                onChange={(e) => {
                  setCustomId(e.target.value.replace(/\s+/g, ""));
                  setCustomIdTouched(true);
                }}
                placeholder="e.g. GRG-001"
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-slate-400 outline-none focus:ring-2 ${
                  isDuplicateId
                    ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100"
                    : customId.trim() && !isDuplicateId
                    ? "border-emerald-400 focus:border-emerald-400 focus:ring-emerald-100"
                    : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {isDuplicateId && (
                <p className="text-xs text-rose-500 flex items-center gap-1">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500" />
                  ID exists
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Garage Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => { setName(e.target.value); setValidationErrors(prev => ({ ...prev, name: '' })); }}
                placeholder="e.g. Central Hub"
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-slate-400 outline-none focus:ring-2 ${
                  isDuplicateName || validationErrors.name
                    ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100"
                    : name.trim() && !isDuplicateName
                    ? "border-emerald-400 focus:border-emerald-400 focus:ring-emerald-100"
                    : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {isDuplicateName && (
                <p className="text-xs text-rose-500 flex items-center gap-1">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500" />
                  Name exists
                </p>
              )}
              {validationErrors.name && <p className="text-xs text-rose-500">{validationErrors.name}</p>}
            </div>
          </div>

          {/* Location */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-surface-900">Location</label>
            <input
              type="text"
              required
              value={location}
              onChange={(e) => { setLocation(e.target.value); setValidationErrors(prev => ({ ...prev, location: '' })); }}
              placeholder="e.g. Main Street"
              className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-slate-400 outline-none focus:ring-2 ${
                validationErrors.location ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
              }`}
            />
            {validationErrors.location && <p className="text-xs text-rose-500">{validationErrors.location}</p>}
          </div>

          {/* Capacity + Manager */}
          <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Capacity</label>
              <input
                type="number"
                required
                min={1}
                value={capacity}
                onChange={(e) => { setCapacity(Number(e.target.value)); setValidationErrors(prev => ({ ...prev, capacity: '' })); }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                  validationErrors.capacity ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {validationErrors.capacity && <p className="text-xs text-rose-500">{validationErrors.capacity}</p>}
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Manager</label>
              <select
                value={managerId}
                onChange={(e) => setManagerId(e.target.value)}
                className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              >
                <option value="">Select a manager</option>
                {garageManagers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {submitError && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-600 ring-1 ring-rose-100">
              {submitError}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-surface-200 bg-white px-4 py-2.5 text-sm font-medium text-surface-700 transition-colors hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isDuplicateName || isDuplicateId || submitting}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors focus:outline-none focus:ring-2 ${
                isDuplicateName || isDuplicateId || submitting
                  ? "bg-surface-200 text-slate-400 cursor-not-allowed"
                  : "bg-brand-600 text-white hover:bg-brand-700 focus:ring-brand-300"
              }`}
            >
              <Plus className="h-4 w-4" />
              {submitting ? "Adding..." : "Add Garage"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
