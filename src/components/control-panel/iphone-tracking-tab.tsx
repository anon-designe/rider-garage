"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
} from "lucide-react";
import { db } from "@/lib/firebase";
import { onValue, ref as dbRef, remove, set } from "firebase/database";
import { useDrivers } from "@/contexts/drivers-context";
import { useToast } from "@/components/ui/toast";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

const GUIDE_FILENAME = "دليل-تتبع-الآيفون-عبر-OwnTracks.html";
const GUIDE_URL = `/${encodeURIComponent(GUIDE_FILENAME)}`;
const TRACKERS_PATH = "couriertrack/iosTrackers";

type StoredTracker = {
  driverId?: unknown;
  label?: unknown;
  createdAtMs?: unknown;
  lastSeenAtMs?: unknown;
  lastFixAtMs?: unknown;
  lastType?: unknown;
};

type TrackerRow = {
  key: string;
  driverId: string;
  label: string;
  createdAtMs: number | null;
  lastSeenAtMs: number | null;
  lastFixAtMs: number | null;
  lastType: string;
};

type CreatedTracker = {
  url: string;
  driverId: string;
  driverName: string;
  label: string;
  key: string;
};

function toFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatDateTime(ms: number | null): string {
  if (ms === null) return "—";
  try {
    return new Date(ms).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function generateTrackerToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const base64 = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `ot_${base64}`;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function IphoneTrackingTab() {
  const { drivers } = useDrivers();
  const { toast } = useToast();

  const [trackers, setTrackers] = useState<TrackerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [driverId, setDriverId] = useState("");
  const [label, setLabel] = useState("");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedTracker | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [copiedGuide, setCopiedGuide] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<TrackerRow | null>(null);
  const [revoking, setRevoking] = useState(false);

  const driverNameById = useMemo(
    () => new Map(drivers.map((driver) => [driver.id, driver.name])),
    [drivers],
  );

  // Default the form to the first driver once drivers are loaded.
  useEffect(() => {
    if (!driverId && drivers.length > 0) setDriverId(drivers[0].id);
  }, [driverId, drivers]);

  // Live subscription to the OwnTracks tracker registry.
  useEffect(() => {
    const unsub = onValue(
      dbRef(db, TRACKERS_PATH),
      (snapshot) => {
        const raw = (snapshot.val() ?? {}) as Record<string, StoredTracker>;
        const rows: TrackerRow[] = Object.entries(raw)
          .map(([key, entry]) => ({
            key,
            driverId: typeof entry?.driverId === "string" ? entry.driverId : "",
            label: typeof entry?.label === "string" ? entry.label : "",
            createdAtMs: toFiniteNumber(entry?.createdAtMs),
            lastSeenAtMs: toFiniteNumber(entry?.lastSeenAtMs),
            lastFixAtMs: toFiniteNumber(entry?.lastFixAtMs),
            lastType: typeof entry?.lastType === "string" ? entry.lastType : "",
          }))
          .filter((row) => row.driverId)
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
        setTrackers(rows);
        setLoading(false);
        setLoadError(null);
      },
      (error) => {
        setLoading(false);
        setLoadError(error.message || "تعذّر تحميل قائمة الأجهزة");
      },
    );
    return () => unsub();
  }, []);

  async function handleCreate() {
    if (!driverId) {
      toast("error", "اختر المندوب أولًا");
      return;
    }
    setCreating(true);
    try {
      const token = generateTrackerToken();
      const key = await sha256Hex(token);
      const cleanLabel = label.trim();
      await set(dbRef(db, `${TRACKERS_PATH}/${key}`), {
        driverId,
        label: cleanLabel,
        createdAtMs: Date.now(),
      });
      const url = `${window.location.origin}/api/track/owntracks/${token}`;
      setCreated({
        url,
        driverId,
        driverName: driverNameById.get(driverId) || driverId,
        label: cleanLabel,
        key,
      });
      setLabel("");
      toast("success", "تم إنشاء رابط OwnTracks بنجاح");
    } catch (error) {
      toast("error", `فشل إنشاء الرابط: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy(value: string, kind: "url" | "guide") {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === "url") {
        setCopiedUrl(value);
        window.setTimeout(() => setCopiedUrl((current) => (current === value ? null : current)), 2000);
      } else {
        setCopiedGuide(true);
        window.setTimeout(() => setCopiedGuide(false), 2000);
      }
      toast("success", "تم النسخ إلى الحافظة");
    } catch {
      toast("error", "تعذّر النسخ تلقائيًا، انسخ الرابط يدويًا");
    }
  }

  async function handleRevoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await remove(dbRef(db, `${TRACKERS_PATH}/${revokeTarget.key}`));
      toast("success", "تم إبطال الرمز وإلغاء صلاحية الرابط");
      setRevokeTarget(null);
    } catch (error) {
      toast("error", `فشل إبطال الرمز: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setRevoking(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* ── OwnTracks tracker management ── */}
      <section className="glass-panel rounded-2xl p-5 ring-1 ring-white/60 shadow-lg shadow-surface-900/5">
        <div className="mb-4 flex flex-col gap-2 border-b border-surface-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
              <Smartphone className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <div>
              <h2 className="text-base font-bold text-surface-900">إدارة أجهزة الآيفون (OwnTracks)</h2>
              <p className="text-xs text-slate-500">
                أنشئ رابط تتبّع خاصًا لكل مندوب، ثم اربطه بتطبيق OwnTracks من App Store.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCopy(`${window.location.origin}${GUIDE_URL}`, "guide")}
            className="inline-flex items-center gap-1.5 self-start rounded-xl border border-surface-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
          >
            {copiedGuide ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedGuide ? "تم نسخ رابط الدليل" : "نسخ رابط الدليل"}
          </button>
        </div>

        {/* Create form */}
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-slate-500">المندوب</span>
            <select
              value={driverId}
              onChange={(event) => setDriverId(event.target.value)}
              className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2.5 text-sm font-medium text-surface-900 outline-none transition-all focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            >
              {drivers.length === 0 && <option value="">لا يوجد مندوبون</option>}
              {drivers.map((driver) => (
                <option key={driver.id} value={driver.id}>
                  {driver.name} — {driver.id}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-slate-500">اسم الجهاز (اختياري)</span>
            <input
              type="text"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="مثال: iPhone يوسف"
              maxLength={60}
              className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2.5 text-sm text-surface-900 placeholder-slate-400 outline-none transition-all focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={handleCreate}
              disabled={creating || !driverId}
              className="inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-bold text-white shadow-md shadow-brand-200/50 transition-all hover:bg-brand-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {creating ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              إنشاء رابط
            </button>
          </div>
        </div>

        <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-800 ring-1 ring-amber-200">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            الرابط يُعرض <strong>مرة واحدة فقط</strong> بعد الإنشاء ولا يمكن استرجاعه لاحقًا لأن الخادم يحفظ
            الهاش فقط. انسخه وأرسله للمندوب فورًا، ورابط كل مندوب سرّي مثل كلمة المرور.
          </span>
        </p>

        {/* Trackers list */}
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold text-surface-900">
              الأجهزة المسجّلة
              <span className="ms-2 rounded-full bg-surface-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                {trackers.length}
              </span>
            </h3>
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" /> جارٍ التحميل…
              </span>
            )}
          </div>

          {loadError ? (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {loadError}
            </div>
          ) : !loading && trackers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-surface-200 bg-surface-50/60 px-4 py-6 text-center text-sm text-slate-500">
              لا توجد أجهزة آيفون مسجّلة بعد. أنشئ أول رابط من النموذج أعلاه.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-right text-sm">
                <thead>
                  <tr className="border-b border-surface-200 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="px-3 py-2.5">المندوب</th>
                    <th className="px-3 py-2.5">اسم الجهاز</th>
                    <th className="px-3 py-2.5">أُنشئ في</th>
                    <th className="px-3 py-2.5">آخر ظهور</th>
                    <th className="px-3 py-2.5">آخر إرسال موقع</th>
                    <th className="px-3 py-2.5">الحالة</th>
                    <th className="px-3 py-2.5"></th>
                  </tr>
                </thead>
                <tbody>
                  {trackers.map((tracker) => {
                    const online =
                      tracker.lastSeenAtMs !== null && Date.now() - tracker.lastSeenAtMs < 10 * 60 * 1000;
                    return (
                      <tr
                        key={tracker.key}
                        className="border-b border-surface-100 last:border-b-0 hover:bg-surface-50/70"
                      >
                        <td className="px-3 py-3">
                          <p className="font-bold text-surface-900">
                            {driverNameById.get(tracker.driverId) || tracker.driverId}
                          </p>
                          <p className="text-[11px] text-slate-400" dir="ltr">
                            {tracker.driverId}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-slate-600">{tracker.label || "—"}</td>
                        <td className="px-3 py-3 text-xs text-slate-500" dir="ltr">
                          {formatDateTime(tracker.createdAtMs)}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-500" dir="ltr">
                          {formatDateTime(tracker.lastSeenAtMs)}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-500" dir="ltr">
                          {formatDateTime(tracker.lastFixAtMs)}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1",
                              online
                                ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                : tracker.lastSeenAtMs !== null
                                  ? "bg-slate-100 text-slate-600 ring-slate-200"
                                  : "bg-amber-50 text-amber-700 ring-amber-200",
                            )}
                          >
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                online ? "bg-emerald-500" : tracker.lastSeenAtMs !== null ? "bg-slate-400" : "bg-amber-500",
                              )}
                            />
                            {online ? "متصل حديثًا" : tracker.lastSeenAtMs !== null ? "غير نشط" : "بانتظار أول اتصال"}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(tracker)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            إبطال
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-[11.5px] leading-relaxed text-slate-400">
            ملاحظة: الرموز المنشأة سابقًا عبر سطر الأوامر (<code>npm run ios:token</code>) تظهر هنا أيضًا ويمكن
            إبطالها من نفس الجدول.
          </p>
        </div>
      </section>

      {/* ── Embedded guide ── */}
      <section className="glass-panel rounded-2xl p-5 ring-1 ring-white/60 shadow-lg shadow-surface-900/5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-surface-900">دليل الاستخدام التعليمي (آيفون)</h2>
            <p className="text-xs text-slate-500">
              اشرح للمندوب الخطوات من خلال هذا الدليل، أو أرسل له رابطه أو حمّله واطبعه PDF.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={GUIDE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-brand-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              فتح الدليل في نافذة جديدة
            </a>
            <a
              href={GUIDE_URL}
              download={GUIDE_FILENAME}
              className="inline-flex items-center gap-1.5 rounded-xl border border-surface-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 shadow-sm transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
            >
              <Download className="h-3.5 w-3.5" />
              تحميل الملف
            </a>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-surface-200 bg-white">
          <iframe
            src={GUIDE_URL}
            title="دليل تتبّع الآيفون عبر OwnTracks"
            className="h-[75vh] min-h-[520px] w-full"
            loading="lazy"
          />
        </div>
      </section>

      {/* ── Created URL modal ── */}
      <Modal
        open={created !== null}
        onClose={() => setCreated(null)}
        title="رابط OwnTracks الخاص بالمندوب"
        maxWidth="max-w-xl"
      >
        {created && (
          <div className="space-y-4 p-5">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">تم إنشاء الرابط لـ {created.driverName}</p>
                <p className="text-xs text-emerald-700">
                  {created.label ? `اسم الجهاز: ${created.label}` : "بدون اسم جهاز"}
                </p>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-bold text-slate-500">رابط OwnTracks (ضعه في خانة URL داخل التطبيق)</p>
              <div className="flex items-stretch gap-2">
                <input
                  type="text"
                  readOnly
                  value={created.url}
                  dir="ltr"
                  onFocus={(event) => event.target.select()}
                  className="w-full rounded-xl border border-surface-200 bg-surface-50 px-3 py-2.5 text-xs text-slate-700 outline-none focus:border-brand-400"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(created.url, "url")}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-xs font-bold text-white transition-colors hover:bg-brand-700"
                >
                  {copiedUrl === created.url ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedUrl === created.url ? "تم النسخ" : "نسخ"}
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800 ring-1 ring-amber-200">
              <strong className="block">مهم:</strong>
              لن يظهر هذا الرابط مرة أخرى بعد إغلاق النافذة. أرسله للمندوب الآن، وذكّره بعدم مشاركته مع أي شخص.
              إذا فُقد الرابط يمكنك إبطال هذا الجهاز وإنشاء رابط جديد.
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-100 pt-4">
              <a
                href={GUIDE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                فتح دليل الإعداد على الآيفون
              </a>
              <button
                type="button"
                onClick={() => setCreated(null)}
                className="rounded-xl bg-surface-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-surface-800"
              >
                تم، إغلاق
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Revoke confirmation modal ── */}
      <Modal
        open={revokeTarget !== null}
        onClose={() => (revoking ? undefined : setRevokeTarget(null))}
        title="إبطال جهاز آيفون"
      >
        {revokeTarget && (
          <div className="space-y-4 p-5">
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">
                  إبطال جهاز {driverNameById.get(revokeTarget.driverId) || revokeTarget.driverId}
                  {revokeTarget.label ? ` (${revokeTarget.label})` : ""}؟
                </p>
                <p className="mt-1 text-xs leading-relaxed text-red-700">
                  سيتوقف الرابط الحالي عن العمل فورًا ولن يستطيع التطبيق إرسال مواقع جديدة. يمكنك إنشاء رابط
                  جديد في أي وقت.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-surface-100 pt-4">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                disabled={revoking}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-surface-100 disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleRevoke}
                disabled={revoking}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                {revoking ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                تأكيد الإبطال
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
