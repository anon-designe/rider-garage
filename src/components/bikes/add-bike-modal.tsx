"use client";

import { useState, useMemo, useEffect } from "react";
import { X, Plus, Bike as BikeIcon } from "lucide-react";
import type { Bike, BikeStatusId, BikeTypeId } from "@/types/bike";
import { BIKE_STATUSES, BIKE_TYPES } from "@/types/bike";
import { useDrivers } from "@/contexts/drivers-context";
import { useGarages } from "@/contexts/control-panel-context";
import { useModalBehavior } from "@/hooks/use-modal";
import { bikeSchema, type BikeFormData } from "@/lib/schemas";
import { nextIdFromExisting, peekNextId } from "@/lib/sequential-id";

type AddBikeModalProps = {
  onSubmit: (bike: Omit<Bike, "id">, customId?: string) => void | Promise<unknown>;
  onClose: () => void;
  existingPlateNumbers?: string[];
  existingIds?: string[];
};

export function AddBikeModal({ onSubmit, onClose, existingPlateNumbers = [], existingIds = [] }: AddBikeModalProps) {
  useModalBehavior(true, onClose);
  const { drivers } = useDrivers();
  const { garages } = useGarages();

  // Only show drivers that don't have a bike assigned
  const availableDrivers = useMemo(() => drivers.filter(d => !d.bikeId), [drivers]);

  const [customId, setCustomId] = useState("");
  const [customIdTouched, setCustomIdTouched] = useState(false);
  const [suggestedId, setSuggestedId] = useState(() => nextIdFromExisting("BK", existingIds));
  const [plateNumber, setPlateNumber] = useState("");

  // Preview the next unused ID (never reuses IDs of deleted bikes)
  useEffect(() => {
    let cancelled = false;
    setSuggestedId(nextIdFromExisting("BK", existingIds));
    void peekNextId("BK", "bikes", existingIds).then((id) => {
      if (!cancelled) setSuggestedId(id);
    });
    return () => {
      cancelled = true;
    };
  }, [existingIds]);

  const idValue = customIdTouched ? customId : suggestedId;

  // Duplicate checks
  const isDuplicateId = customIdTouched && customId.trim() !== "" && existingIds.includes(customId.trim());
  const isDuplicatePlate = plateNumber.trim() !== "" && existingPlateNumbers.includes(plateNumber.trim().toLowerCase());
  const [color, setColor] = useState("");
  const [bikeType, setBikeType] = useState<BikeTypeId>("electric_motorcycle");
  const [garageId, setGarageId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [status, setStatus] = useState<BikeStatusId>("good");
  const [defectDescription, setDefectDescription] = useState("");
  const [registrationDate, setRegistrationDate] = useState("");
  const [notes, setNotes] = useState("");
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setValidationErrors({});
    setSubmitError("");
    
    if (isDuplicatePlate || isDuplicateId) return;
    
    // Validate with Zod
    const formData: BikeFormData = {
      plateNumber,
      bikeType,
      color,
      status,
      garageId: garageId || "",
      driverId: driverId || "",
      registrationDate,
      defectDescription: status === "defective" ? (defectDescription || "") : "",
      notes: notes || "",
    };
    
    const result = bikeSchema.safeParse(formData);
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
    
    const payload: Omit<Bike, "id"> = {
      plateNumber,
      bikeType,
      status,
    };
    if (color.trim()) payload.color = color.trim();
    if (registrationDate) payload.registrationDate = registrationDate;
    if (garageId) payload.garageId = garageId;
    if (driverId) payload.driverId = driverId;
    if (status === "defective" && defectDescription.trim()) {
      payload.defectDescription = defectDescription.trim();
    }
    if (notes.trim()) payload.notes = notes.trim();
    setSubmitting(true);
    try {
      await onSubmit(payload, customIdTouched ? customId.trim() || undefined : undefined);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to add bike. Please try again.");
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
                <BikeIcon className="h-5 w-5" />
              </div>
              <h3 className="text-lg font-bold tracking-tight">Add New Bike</h3>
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto space-y-4 p-6 pt-5">
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Bike ID */}
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">
                Bike ID <span className="text-slate-400 text-xs font-normal">(auto)</span>
              </label>
              <input
                type="text"
                value={idValue}
                onChange={(e) => {
                  setCustomId(e.target.value.replace(/\s+/g, ""));
                  setCustomIdTouched(true);
                }}
                placeholder="e.g. BK-001"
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
              <label className="text-sm font-medium text-surface-900">Plate Number</label>
              <input
                type="text"
                required
                value={plateNumber}
                onChange={(e) => { setPlateNumber(e.target.value); setValidationErrors(prev => ({ ...prev, plateNumber: '' })); }}
                placeholder="e.g. BG-104"
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-slate-400 outline-none focus:ring-2 ${
                  isDuplicatePlate || validationErrors.plateNumber
                    ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100"
                    : plateNumber.trim() && !isDuplicatePlate
                    ? "border-emerald-400 focus:border-emerald-400 focus:ring-emerald-100"
                    : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {isDuplicatePlate && (
                <p className="text-xs text-rose-500 flex items-center gap-1">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500" />
                  Plate exists
                </p>
              )}
              {validationErrors.plateNumber && <p className="text-xs text-rose-500">{validationErrors.plateNumber}</p>}
              {plateNumber.trim() && !isDuplicatePlate && !validationErrors.plateNumber && (
                <p className="text-xs text-emerald-600 flex items-center gap-1">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Plate number is available
                </p>
              )}
            </div>
          </div>

          {/* Color + Type */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Color</label>
              <input
                type="text"
                value={color}
                onChange={(e) => { setColor(e.target.value); setValidationErrors(prev => ({ ...prev, color: '' })); }}
                placeholder="e.g. White"
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-slate-400 outline-none focus:ring-2 ${
                  validationErrors.color ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {validationErrors.color && <p className="text-xs text-rose-500">{validationErrors.color}</p>}
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Type</label>
              <select
                value={bikeType}
                onChange={(e) => setBikeType(e.target.value as BikeTypeId)}
                className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              >
                {BIKE_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Garage + Driver */}
          <div className="grid gap-4 sm:grid-cols-2">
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
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Driver</label>
              <select
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
                className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              >
                <option value="">
                  {availableDrivers.length === 0 ? "No available drivers" : "No Driver"}
                </option>
                {availableDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Status + Reg Date */}
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr]">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as BikeStatusId)}
                className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              >
                {BIKE_STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Registration Date</label>
              <input
                type="date"
                value={registrationDate}
                onChange={(e) => { setRegistrationDate(e.target.value); setValidationErrors(prev => ({ ...prev, registrationDate: '' })); }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                  validationErrors.registrationDate ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {validationErrors.registrationDate && <p className="text-xs text-rose-500">{validationErrors.registrationDate}</p>}
            </div>
          </div>

          {/* Defect */}
          {status === "defective" && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">Defect Description</label>
              <input
                type="text"
                value={defectDescription}
                onChange={(e) => setDefectDescription(e.target.value)}
                placeholder="Describe the defect"
                className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-slate-400 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              />
            </div>
          )}

          {/* Notes */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-surface-900">Notes</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Optional notes..."
              className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-slate-400 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 resize-none"
            />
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
              disabled={isDuplicatePlate || isDuplicateId || submitting}
              className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold shadow-md transition-all active:scale-[0.98] ${
                isDuplicatePlate || isDuplicateId || submitting
                  ? "bg-surface-200 text-slate-400 cursor-not-allowed"
                  : "bg-brand-600 text-white shadow-brand-200 hover:bg-brand-700 hover:shadow-lg"
              }`}
            >
              <Plus className="h-4 w-4" />
              {submitting ? "Adding..." : "Add Bike"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
