"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Smartphone,
  TabletSmartphone,
} from "lucide-react";
import { useToast } from "@/components/ui/toast";

const APK_FILENAME = "CourierTrack-android.apk";
const APK_URL = `/downloads/${APK_FILENAME}`;
const GUIDE_FILENAME = "دليل-تطبيق-أندرويد-CourierTrack.html";
const GUIDE_URL = `/${encodeURIComponent(GUIDE_FILENAME)}`;

const APP_FACTS = [
  { label: "الإصدار", value: "1.0.0" },
  { label: "الحجم", value: "≈ 21 ميجابايت" },
  { label: "نظام التشغيل", value: "أندرويد 8.0 أو أحدث" },
  { label: "نوع الملف", value: "APK — تثبيت مباشر" },
];

export function AndroidAppTab() {
  const { toast } = useToast();
  const [copied, setCopied] = useState<"guide" | "apk" | null>(null);

  async function handleCopy(kind: "guide" | "apk") {
    const url = `${window.location.origin}${kind === "guide" ? GUIDE_URL : APK_URL}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(kind);
      window.setTimeout(() => setCopied((current) => (current === kind ? null : current)), 2000);
      toast("success", "تم نسخ الرابط إلى الحافظة");
    } catch {
      toast("error", "تعذّر النسخ تلقائيًا، انسخ الرابط يدويًا");
    }
  }

  return (
    <div className="space-y-6">
      {/* ── App download card ── */}
      <section className="glass-panel rounded-2xl p-5 ring-1 ring-white/60 shadow-lg shadow-surface-900/5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md">
                <TabletSmartphone className="h-5 w-5" strokeWidth={1.8} />
              </span>
              <div>
                <h2 className="text-lg font-bold text-surface-900">تطبيق CourierTrack للأندرويد</h2>
                <p className="text-xs text-slate-500">
                  التتبّع التلقائي لعمل وولت/إيفود وظهور الموقع على خريطة Rider Garage.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {APP_FACTS.map((fact) => (
                <div
                  key={fact.label}
                  className="rounded-xl border border-surface-200 bg-white/80 px-3 py-2.5"
                >
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                    {fact.label}
                  </p>
                  <p className="mt-0.5 text-[13px] font-bold text-surface-900">{fact.value}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a
                href={APK_URL}
                download={APK_FILENAME}
                className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-brand-200/50 transition-all hover:bg-brand-700 active:scale-[0.98]"
              >
                <Download className="h-4 w-4" />
                تحميل التطبيق (APK)
              </a>
              <a
                href={GUIDE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-surface-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
              >
                <ExternalLink className="h-4 w-4" />
                فتح دليل التثبيت
              </a>
              <button
                type="button"
                onClick={() => handleCopy("apk")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-surface-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-600 shadow-sm transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
              >
                {copied === "apk" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied === "apk" ? "تم النسخ" : "نسخ رابط التحميل"}
              </button>
              <a
                href={GUIDE_URL}
                download={GUIDE_FILENAME}
                className="inline-flex items-center gap-1.5 rounded-xl border border-surface-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-600 shadow-sm transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
              >
                <FileText className="h-3.5 w-3.5" />
                تحميل الدليل
              </a>
            </div>

            <p className="mt-3 flex items-start gap-2 rounded-xl bg-blue-50 px-3 py-2.5 text-xs leading-relaxed text-blue-800 ring-1 ring-blue-200">
              <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                أرسل <strong>رابط الصفحة</strong> أو <strong>رابط التحميل المباشر</strong> للمندوب ليفتحه على
                هاتف الأندرويد. التطبيق توزيع داخلي للفريق (خارج Google Play)، لذلك سيطلب الهاتف السماح
                بالتثبيت من مصدر غير معروف مرة واحدة.
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* ── Embedded guide ── */}
      <section className="glass-panel rounded-2xl p-5 ring-1 ring-white/60 shadow-lg shadow-surface-900/5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-surface-900">دليل التثبيت والاستخدام التعليمي (أندرويد)</h2>
            <p className="text-xs text-slate-500">
              شرح كامل: التحميل، السماح بالتثبيت، الربط التلقائي، الصلاحيات المطلوبة، حل المشكلات والأسئلة الشائعة.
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
            <button
              type="button"
              onClick={() => handleCopy("guide")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-surface-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 shadow-sm transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
            >
              {copied === "guide" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === "guide" ? "تم نسخ الرابط" : "نسخ رابط الدليل"}
            </button>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-surface-200 bg-white">
          <iframe
            src={GUIDE_URL}
            title="دليل تثبيت واستخدام تطبيق CourierTrack للأندرويد"
            className="h-[75vh] min-h-[520px] w-full"
            loading="lazy"
          />
        </div>
      </section>
    </div>
  );
}
