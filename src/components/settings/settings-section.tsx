"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bike,
  Check,
  CheckCircle2,
  ClipboardList,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Info,
  Loader2,
  RotateCcw,
  Sheet,
  ShieldCheck,
  Upload,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  exportJSON,
  exportExcel,
  exportPDF,
  exportCSV,
  parseImportJSON,
  parseImportExcel,
  type DataScope,
  type SiteData,
  type ExtendedSiteData,
  type ImportResult,
} from "@/lib/data-io";
import { useDrivers } from "@/contexts/drivers-context";
import { useBikes } from "@/contexts/bikes-context";
import { useUsers, useGarages, useDeliveryCategories } from "@/contexts/control-panel-context";
import { useAttendanceSummary } from "@/hooks/use-attendance-summary";
import { ref, get, db } from "@/lib/rtdb";
import type { AttendanceRecord } from "@/types/attendance";

/* ────────────────────────────────────────────────────────────────
   Types
   ──────────────────────────────────────────────────────────────── */
type FormatId = "pdf" | "excel" | "csv" | "json";

/* ────────────────────────────────────────────────────────────────
   Config
   ──────────────────────────────────────────────────────────────── */
const FORMATS: {
  id: FormatId;
  label: string;
  desc: string;
  icon: React.ElementType;
  color: string;
  bg: string;
  ring: string;
  ext: string;
}[] = [
  {
    id: "pdf",
    label: "PDF",
    desc: "Printable report",
    icon: FileText,
    color: "text-rose-600",
    bg: "bg-rose-50",
    ring: "ring-rose-200",
    ext: ".pdf",
  },
  {
    id: "excel",
    label: "Excel",
    desc: "Multi-sheet workbook",
    icon: FileSpreadsheet,
    color: "text-emerald-600",
    bg: "bg-emerald-50",
    ring: "ring-emerald-200",
    ext: ".xlsx",
  },
  {
    id: "csv",
    label: "Google Sheets",
    desc: "CSV — import to Sheets",
    icon: Sheet,
    color: "text-blue-600",
    bg: "bg-blue-50",
    ring: "ring-blue-200",
    ext: ".csv",
  },
  {
    id: "json",
    label: "JSON",
    desc: "Raw structured data",
    icon: FileJson,
    color: "text-violet-600",
    bg: "bg-violet-50",
    ring: "ring-violet-200",
    ext: ".json",
  },
];

const SCOPES: {
  id: DataScope;
  label: string;
  icon: React.ElementType;
}[] = [
  { id: "all", label: "All Data", icon: Database },
  { id: "drivers", label: "Drivers", icon: Users },
  { id: "bikes", label: "Fleet Bikes", icon: Bike },
  { id: "users", label: "System Users", icon: Users },
  { id: "garages", label: "Garages", icon: Warehouse },
  { id: "attendance", label: "Attendance", icon: ClipboardList },
];

const SUMMARY_META: Record<
  string,
  { label: string; icon: React.ElementType; tone: string }
> = {
  drivers: {
    label: "Drivers",
    icon: Users,
    tone: "bg-emerald-50 text-emerald-600 ring-emerald-200",
  },
  bikes: {
    label: "Bikes",
    icon: Bike,
    tone: "bg-orange-50 text-orange-600 ring-orange-200",
  },
  users: {
    label: "Users",
    icon: Users,
    tone: "bg-violet-50 text-violet-600 ring-violet-200",
  },
  garages: {
    label: "Garages",
    icon: Warehouse,
    tone: "bg-sky-50 text-sky-600 ring-sky-200",
  },
  attendance: {
    label: "Attendance",
    icon: ClipboardList,
    tone: "bg-amber-50 text-amber-600 ring-amber-200",
  },
  deliveryCategories: {
    label: "Categories",
    icon: Database,
    tone: "bg-rose-50 text-rose-600 ring-rose-200",
  },
};

function getSummaryMeta(key: string) {
  return (
    SUMMARY_META[key] ?? {
      label: key,
      icon: Database,
      tone: "bg-surface-100 text-slate-600 ring-surface-200",
    }
  );
}

/* ────────────────────────────────────────────────────────────────
   Small UI atoms
   ──────────────────────────────────────────────────────────────── */
type ToastType = "success" | "error" | "info";

function Toast({
  type,
  message,
  onClose,
}: {
  type: ToastType;
  message: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 6000);
    return () => window.clearTimeout(timer);
  }, [onClose]);

  const cfg = {
    success: {
      cls: "bg-emerald-50 ring-emerald-200 text-emerald-800",
      icon: CheckCircle2,
      iconCls: "text-emerald-500",
    },
    error: {
      cls: "bg-rose-50 ring-rose-200 text-rose-800",
      icon: AlertTriangle,
      iconCls: "text-rose-500",
    },
    info: {
      cls: "bg-sky-50 ring-sky-200 text-sky-800",
      icon: Info,
      iconCls: "text-sky-500",
    },
  }[type];
  const Icon = cfg.icon;

  return (
    <div
      role={type === "error" ? "alert" : "status"}
      className={cn(
        "animate-in flex items-start gap-3 rounded-xl px-4 py-3 text-sm ring-1",
        cfg.cls
      )}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", cfg.iconCls)} strokeWidth={2} />
      <span className="flex-1 leading-snug">{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss message"
        className="shrink-0 rounded-md p-0.5 opacity-60 transition-opacity hover:opacity-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

function StepLabel({
  step,
  title,
  hint,
}: {
  step: number;
  title: string;
  hint?: string;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-[10px] font-bold text-white shadow-sm shadow-brand-200">
          {step}
        </span>
        <p className="text-xs font-bold uppercase tracking-wider text-surface-700">
          {title}
        </p>
      </div>
      {hint && (
        <span className="text-[11px] font-medium text-slate-400">{hint}</span>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────
   Export Panel
   ──────────────────────────────────────────────────────────────── */
type ExportBaseData = Omit<ExtendedSiteData, "attendance">;

async function fetchAllAttendance(): Promise<AttendanceRecord[]> {
  const snap = await get(ref(db, "attendance"));
  const raw = snap.val() as Record<string, Omit<AttendanceRecord, "id">> | null;
  if (!raw || typeof raw !== "object") return [];
  return Object.entries(raw).map(([id, record]) => ({ ...record, id }));
}

function ExportPanel({
  data,
  attendanceCount,
}: {
  data: ExportBaseData;
  attendanceCount: number;
}) {
  const [format, setFormat] = useState<FormatId>("excel");
  const [scope, setScope] = useState<DataScope>("all");
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ type: ToastType; msg: string } | null>(
    null
  );

  const counts: Record<DataScope, number> = {
    all:
      data.drivers.length +
      data.bikes.length +
      data.users.length +
      data.garages.length +
      attendanceCount,
    drivers: data.drivers.length,
    bikes: data.bikes.length,
    users: data.users.length,
    garages: data.garages.length,
    attendance: attendanceCount,
  };

  async function handleExport() {
    setLoading(true);
    setToast(null);
    try {
      // Attendance history can be large; only download it when the user
      // actually exports a scope that includes it.
      const needsAttendance = scope === "all" || scope === "attendance";
      const attendance = needsAttendance ? await fetchAllAttendance() : [];
      const exportData: ExtendedSiteData = { ...data, attendance };
      if (format === "json") exportJSON(exportData, scope);
      else if (format === "excel") await exportExcel(exportData, scope);
      else if (format === "pdf") await exportPDF(exportData, scope);
      else if (format === "csv") exportCSV(exportData, scope);
      setToast({
        type: "success",
        msg: `Your ${FORMATS.find((f) => f.id === format)?.label} export has been downloaded.`,
      });
    } catch (e) {
      setToast({
        type: "error",
        msg: `Export failed: ${e instanceof Error ? e.message : "Unknown error"}`,
      });
    } finally {
      setLoading(false);
    }
  }

  const selectedFmt = FORMATS.find((f) => f.id === format)!;
  const selectedScope = SCOPES.find((s) => s.id === scope)!;
  const SelectedIcon = selectedFmt.icon;
  const disabled = loading || counts[scope] === 0;
  const includedScopes = SCOPES.filter(
    (s) => s.id !== "all" && (scope === "all" || s.id === scope)
  );

  return (
    <div className="space-y-5">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-6">
          {/* Format selector */}
          <div>
            <StepLabel step={1} title="Choose Format" hint="Output file type" />
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {FORMATS.map((f) => {
                const Icon = f.icon;
                const active = format === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFormat(f.id)}
                    aria-pressed={active}
                    className={cn(
                      "focus-ring group flex items-center gap-3 rounded-2xl border p-3 text-left transition-all",
                      active
                        ? "border-brand-400 bg-white shadow-md ring-2 ring-brand-100"
                        : "border-surface-200 bg-white/80 hover:border-brand-200 hover:bg-white hover:shadow-sm"
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 transition-transform group-hover:scale-105",
                        f.bg,
                        f.ring
                      )}
                    >
                      <Icon className={cn("h-5 w-5", f.color)} strokeWidth={1.8} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-surface-900">
                          {f.label}
                        </span>
                        <span className="shrink-0 rounded bg-surface-100 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-500">
                          {f.ext}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-400">
                        {f.desc}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all",
                        active
                          ? "border-brand-500 bg-brand-500 text-white"
                          : "border-surface-300 bg-white text-transparent group-hover:border-brand-300"
                      )}
                    >
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scope selector */}
          <div>
            <StepLabel step={2} title="Select Data Scope" hint="What to include" />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {SCOPES.map((s) => {
                const Icon = s.icon;
                const active = scope === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setScope(s.id)}
                    aria-pressed={active}
                    className={cn(
                      "focus-ring flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all",
                      active
                        ? "border-brand-500 bg-brand-600 text-white shadow-md shadow-brand-200/40"
                        : "border-surface-200 bg-white hover:border-brand-200 hover:bg-brand-50/50"
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1",
                        active
                          ? "bg-white/15 text-white ring-white/20"
                          : "bg-surface-100 text-slate-500 ring-surface-200"
                      )}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.8} />
                    </span>
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate text-xs font-bold",
                        active ? "text-white" : "text-surface-800"
                      )}
                    >
                      {s.label}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums",
                        active
                          ? "bg-white/20 text-white"
                          : "bg-surface-100 text-slate-500"
                      )}
                    >
                      {counts[s.id].toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Summary card */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-2xl border border-surface-200 bg-gradient-to-b from-white to-surface-50/80 p-4 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Export Summary
            </p>

            <div className="mt-3 flex items-center gap-3">
              <span
                className={cn(
                  "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1",
                  selectedFmt.bg,
                  selectedFmt.ring
                )}
              >
                <SelectedIcon
                  className={cn("h-5 w-5", selectedFmt.color)}
                  strokeWidth={1.8}
                />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-surface-900">
                  {selectedFmt.label}
                </p>
                <p className="text-[11px] text-slate-400">{selectedFmt.ext} file</p>
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t border-surface-200 pt-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Scope</span>
                <span className="truncate font-semibold text-surface-800">
                  {selectedScope.label}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Records</span>
                <span className="font-bold tabular-nums text-surface-900">
                  {counts[scope].toLocaleString()}
                </span>
              </div>
            </div>

            <div className="mt-3 border-t border-surface-200 pt-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Includes
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {includedScopes.map((s) => {
                  const Icon = s.icon;
                  return (
                    <span
                      key={s.id}
                      className="inline-flex items-center gap-1 rounded-md bg-surface-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500"
                    >
                      <Icon className="h-3 w-3" />
                      {s.label}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="mt-3 rounded-xl bg-surface-50 px-2.5 py-2 ring-1 ring-surface-200/70">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                File name
              </p>
              <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                rider-garage-{scope}-YYYY-MM-DD{selectedFmt.ext}
              </p>
            </div>

            <button
              type="button"
              onClick={handleExport}
              disabled={disabled}
              className={cn(
                "focus-ring mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all",
                disabled
                  ? "cursor-not-allowed bg-surface-200 text-slate-400"
                  : "bg-brand-600 text-white shadow-md shadow-brand-200/50 hover:bg-brand-700 active:scale-[0.98]"
              )}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {loading ? "Exporting…" : "Export Now"}
            </button>

            {counts[scope] === 0 && !loading && (
              <p className="mt-2 text-center text-[10px] font-medium text-slate-400">
                No records in this scope yet.
              </p>
            )}
          </div>
        </aside>
      </div>

      {toast && (
        <Toast
          type={toast.type}
          message={toast.msg}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────
   Import Panel
   ──────────────────────────────────────────────────────────────── */
type ImportPanelProps = {
  onImport: (data: Partial<SiteData>) => void | Promise<void>;
};

function ImportPanel({ onImport }: ImportPanelProps) {
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pendingData, setPendingData] = useState<Partial<SiteData> | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const resetFile = useCallback(() => {
    setFileName(null);
    setResult(null);
    setPendingData(null);
    setConfirmed(false);
    setImportError(null);
    setDragging(false);
    if (inputRef.current) inputRef.current.value = "";
  }, []);

  const processFile = useCallback(async (file: File) => {
    const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB
    setConfirmed(false);
    setImportError(null);
    setPendingData(null);
    setResult(null);
    setFileName(file.name);
    if (file.size > MAX_IMPORT_BYTES) {
      setResult({ ok: false, error: "File is too large. Maximum allowed size is 10 MB." });
      setLoading(false);
      return;
    }
    setLoading(true);

    const ext = file.name.split(".").pop()?.toLowerCase();

    if (ext === "json") {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = e.target?.result as string;
        const parsed = parseImportJSON(text);
        setResult(parsed);
        if (parsed.ok && parsed.data) setPendingData(parsed.data);
        setLoading(false);
      };
      reader.onerror = () => {
        setResult({ ok: false, error: "Could not read the selected file." });
        setLoading(false);
      };
      reader.readAsText(file);
    } else if (ext === "xlsx" || ext === "xls" || ext === "csv") {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const buffer = e.target?.result as ArrayBuffer;
          const parsed = await parseImportExcel(buffer);
          setResult(parsed);
          if (parsed.ok && parsed.data) setPendingData(parsed.data);
        } catch {
          setResult({
            ok: false,
            error: "Failed to parse Excel file. Make sure it is a valid workbook.",
          });
        } finally {
          setLoading(false);
        }
      };
      reader.onerror = () => {
        setResult({ ok: false, error: "Could not read the selected file." });
        setLoading(false);
      };
      reader.readAsArrayBuffer(file);
    } else {
      setResult({
        ok: false,
        error:
          "Unsupported file format. Please upload a .json, .xlsx, .xls, or .csv file.",
      });
      setLoading(false);
    }
  }, []);

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (loading || importing) return;
    const file = e.dataTransfer.files[0];
    if (file) void processFile(file);
  }

  function onInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
    e.target.value = "";
  }

  async function handleConfirm() {
    if (!pendingData || importing) return;
    setImporting(true);
    setImportError(null);
    try {
      await onImport(pendingData);
      setConfirmed(true);
      setPendingData(null);
    } catch (e) {
      setImportError(
        e instanceof Error ? e.message : "Import failed. Please try again."
      );
    } finally {
      setImporting(false);
    }
  }

  const openPicker = () => {
    if (!loading && !importing) inputRef.current?.click();
  };

  const busy = loading || importing;

  return (
    <div className="space-y-4">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-4">
          {/* Drop zone */}
          <div
            role="button"
            tabIndex={busy ? -1 : 0}
            aria-label="Upload a backup file"
            aria-busy={loading}
            aria-disabled={busy}
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={openPicker}
            onKeyDown={(e) => {
              if (!busy && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                openPicker();
              }
            }}
            className={cn(
              "focus-ring relative flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all",
              importing
                ? "cursor-wait border-brand-200 bg-brand-50/20"
                : loading
                  ? "cursor-wait border-brand-200 bg-brand-50/20"
                  : dragging
                    ? "cursor-pointer border-brand-400 bg-brand-50 shadow-inner ring-4 ring-brand-100"
                    : "cursor-pointer border-surface-300 bg-surface-50/60 hover:border-brand-300 hover:bg-brand-50/40"
            )}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".json,.xlsx,.xls,.csv"
              className="hidden"
              onChange={onInputChange}
              disabled={busy}
            />
            <span
              className={cn(
                "flex h-14 w-14 items-center justify-center rounded-2xl ring-1 transition-all",
                dragging
                  ? "scale-105 bg-brand-600 text-white shadow-lg ring-brand-500 shadow-brand-200"
                  : loading || importing
                    ? "bg-brand-50 text-brand-600 ring-brand-100"
                    : "bg-white text-brand-600 shadow-sm ring-surface-200"
              )}
            >
              {busy ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <Upload className="h-6 w-6" strokeWidth={1.8} />
              )}
            </span>

            <div>
              <p className="text-sm font-bold text-surface-900">
                {importing
                  ? "Importing your data…"
                  : loading
                    ? "Parsing your file…"
                    : dragging
                      ? "Drop the file to upload"
                      : "Drop a backup file here"}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {dragging
                  ? "Release to start reading the file"
                  : "or click to browse — JSON, Excel, or CSV"}
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-1.5">
              {["JSON", "XLSX", "XLS", "CSV"].map((fmt) => (
                <span
                  key={fmt}
                  className="rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-surface-200"
                >
                  {fmt}
                </span>
              ))}
            </div>
          </div>

          {/* Selected file */}
          {fileName && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-surface-200 bg-white px-3 py-2 shadow-sm">
              <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-surface-800">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                  <FileText className="h-3.5 w-3.5" />
                </span>
                <span className="truncate">{fileName}</span>
              </span>
              {!busy && (
                <button
                  type="button"
                  onClick={resetFile}
                  aria-label="Remove selected file"
                  title="Remove selected file"
                  className="focus-ring rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-surface-100 hover:text-surface-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Parse result */}
          {result && (
            <div
              className={cn(
                "rounded-2xl border p-4",
                result.ok
                  ? "border-emerald-200 bg-gradient-to-br from-emerald-50/80 to-white"
                  : "border-rose-200 bg-rose-50/70"
              )}
            >
              {result.ok && result.summary ? (
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 ring-1 ring-emerald-200">
                      <CheckCircle2 className="h-4 w-4" strokeWidth={2} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-emerald-900">
                        File parsed successfully
                      </p>
                      <p className="mt-0.5 text-[11px] text-emerald-700/80">
                        Review the detected records before importing.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {Object.entries(result.summary).map(([key, count]) => {
                      const meta = getSummaryMeta(key);
                      const Icon = meta.icon;
                      return (
                        <div
                          key={key}
                          className="flex items-center gap-2.5 rounded-xl bg-white px-3 py-2.5 ring-1 ring-emerald-100"
                        >
                          <span
                            className={cn(
                              "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ring-1",
                              meta.tone
                            )}
                          >
                            <Icon className="h-3.5 w-3.5" strokeWidth={2} />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                              {meta.label}
                            </p>
                            <p className="text-sm font-bold tabular-nums text-surface-900">
                              {count.toLocaleString()}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {confirmed ? (
                    <div className="flex flex-col gap-2 rounded-xl bg-emerald-100/70 px-3 py-2.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200 sm:flex-row sm:items-center sm:justify-between">
                      <span className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={2} />
                        Data imported successfully.
                      </span>
                      <button
                        type="button"
                        onClick={resetFile}
                        className="focus-ring inline-flex items-center justify-center gap-1.5 self-start rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200 transition-colors hover:bg-emerald-50 sm:self-auto"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Import another
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                      <div className="flex items-start gap-2">
                        <AlertTriangle
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500"
                          strokeWidth={2}
                        />
                        <p className="text-[11px] leading-relaxed text-amber-800">
                          Importing merges into your current data: existing
                          records with the same ID are updated, and new records
                          are added.
                        </p>
                      </div>
                      {importError && (
                        <div className="mt-2.5 flex items-start gap-2 rounded-lg bg-rose-50 px-2.5 py-2 text-[11px] font-medium text-rose-700 ring-1 ring-rose-200">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{importError}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={handleConfirm}
                        disabled={importing}
                        className={cn(
                          "focus-ring mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-sm transition-all",
                          importing
                            ? "cursor-wait bg-emerald-400"
                            : "bg-emerald-600 shadow-emerald-200/50 hover:bg-emerald-700 active:scale-[0.98]"
                        )}
                      >
                        {importing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                        )}
                        {importing ? "Importing…" : "Confirm Import"}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-600 ring-1 ring-rose-200">
                    <AlertTriangle className="h-4 w-4" strokeWidth={2} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-rose-800">Import failed</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-rose-700">
                      {result.error}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={resetFile}
                    className="focus-ring shrink-0 rounded-lg p-1 text-rose-400 transition-colors hover:bg-rose-100 hover:text-rose-700"
                    aria-label="Dismiss error"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Help sidebar */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-2xl border border-surface-200 bg-surface-50/70 p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-surface-900">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-sky-100 text-sky-600 ring-1 ring-sky-200">
                <Info className="h-3.5 w-3.5" />
              </span>
              How to import
            </div>
            <ol className="mt-3 space-y-2.5">
              {[
                "Upload a JSON, Excel, or CSV export file.",
                "Review the detected records before confirming.",
                "Confirm to merge — matching IDs are updated.",
              ].map((text, index) => (
                <li
                  key={text}
                  className="flex gap-2.5 text-[11px] leading-relaxed text-slate-500"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white text-[9px] font-bold text-slate-500 ring-1 ring-surface-200">
                    {index + 1}
                  </span>
                  {text}
                </li>
              ))}
            </ol>
            <div className="mt-3 flex items-start gap-2 border-t border-surface-200 pt-3 text-[10px] leading-relaxed text-slate-400">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span>
                Tip: export a JSON backup from this system first, edit it, then
                import it back here to restore your changes.
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────
   MAIN SECTION — tabbed Export / Import
   ──────────────────────────────────────────────────────────────── */
type ActiveTab = "export" | "import";

type ImportExportSectionProps = {
  onImport: (data: Partial<SiteData>) => void | Promise<void>;
};

export function SettingsSection({ onImport }: ImportExportSectionProps) {
  const [tab, setTab] = useState<ActiveTab>("export");
  const tabListRef = useRef<HTMLDivElement>(null);
  const { drivers } = useDrivers();
  const { bikes } = useBikes();
  const { users } = useUsers();
  const { garages } = useGarages();
  const { deliveryCategories } = useDeliveryCategories();
  const { summary: attendanceSummary } = useAttendanceSummary();

  const data: ExportBaseData = {
    drivers,
    bikes,
    users,
    garages,
    deliveryCategories,
  };

  const tabs: { id: ActiveTab; label: string; icon: React.ElementType }[] = [
    { id: "export", label: "Export", icon: Download },
    { id: "import", label: "Import", icon: Upload },
  ];

  const subtitle =
    tab === "export"
      ? "Download a backup of your fleet data as PDF, Excel, CSV, or JSON."
      : "Restore data from a JSON, Excel, or CSV backup file.";

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const nextTab: ActiveTab =
      event.key === "Home"
        ? "export"
        : event.key === "End"
          ? "import"
          : tab === "export"
            ? "import"
            : "export";
    setTab(nextTab);
    const tabEls = tabListRef.current?.querySelectorAll<HTMLButtonElement>(
      '[role="tab"]'
    );
    if (tabEls) {
      const target = nextTab === "export" ? tabEls[0] : tabEls[1];
      target?.focus();
    }
  }

  return (
    <div className="glass-panel overflow-hidden rounded-2xl ring-1 ring-white/60">
      {/* Header */}
      <div className="relative overflow-hidden border-b border-surface-200/80 bg-gradient-to-r from-brand-50/80 via-white to-white px-5 py-5 sm:px-6">
        <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-brand-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 left-1/3 h-32 w-32 rounded-full bg-violet-500/5 blur-3xl" />

        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-200/50">
              {tab === "export" ? (
                <Download className="h-5 w-5" />
              ) : (
                <Upload className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-extrabold text-surface-900 sm:text-lg">
                  Import &amp; Export
                </h3>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1",
                    tab === "export"
                      ? "bg-brand-100/80 text-brand-700 ring-brand-200/70"
                      : "bg-emerald-100/80 text-emerald-700 ring-emerald-200/70"
                  )}
                >
                  {tab === "export" ? "Backup" : "Restore"}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
                {subtitle}
              </p>
            </div>
          </div>

          {/* Tab switcher */}
          <div
            ref={tabListRef}
            role="tablist"
            aria-label="Import and export tabs"
            onKeyDown={handleTabKeyDown}
            className="flex shrink-0 self-start rounded-xl bg-surface-100 p-1 ring-1 ring-surface-200 sm:self-auto"
          >
            {tabs.map((t) => {
              const Icon = t.icon;
              const selected = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`settings-tab-${t.id}`}
                  aria-selected={selected}
                  aria-controls={`settings-panel-${t.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "focus-ring inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-all sm:text-sm",
                    selected
                      ? "bg-brand-600 text-white shadow-md shadow-brand-200/40"
                      : "text-slate-500 hover:text-surface-900"
                  )}
                >
                  <Icon className="h-4 w-4" strokeWidth={2} />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Body */}
      <div
        key={tab}
        id={`settings-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${tab}`}
        className="animate-in p-5 sm:p-6"
      >
        {tab === "export" ? (
          <ExportPanel data={data} attendanceCount={attendanceSummary?.totalRecords ?? 0} />
        ) : (
          <ImportPanel onImport={onImport} />
        )}
      </div>
    </div>
  );
}
