"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Copy, Smartphone } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";

type Payload = Record<string, unknown>;

const DEFAULT_BASE = "https://rider-garage-anon-s-projects4.vercel.app";

export default function AutomationSetupPage() {
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE);
  const [appId, setAppId] = useState("7907285");
  const [phone, setPhone] = useState("69077788596");
  const [deviceId, setDeviceId] = useState("iphone-shortcut");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    setBaseUrl(window.location.origin);
  }, []);

  const endpoint = `${baseUrl}/api/automation/event`;

  const payloads = useMemo<Record<string, Payload>>(
    () => ({
      start: {
        app_id: appId,
        phone,
        event: "start",
        platform: "WOLT",
        device_id: deviceId,
      },
      location: {
        app_id: appId,
        phone,
        event: "location",
        device_id: deviceId,
        latitude: 37.9838,
        longitude: 23.7275,
        accuracy: 12,
      },
      end: { app_id: appId, phone, event: "end", device_id: deviceId },
    }),
    [appId, phone, deviceId],
  );

  async function copy(text: string, key: string) {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    window.setTimeout(() => setCopied(""), 1500);
  }

  const fieldClass =
    "w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none transition-all focus:border-brand-400 focus:ring-2 focus:ring-brand-100";

  return (
    <AppShell
      title="Automation setup"
      description="No app required — link once, then let Shortcuts or MacroDroid report work and GPS"
    >
      <div className="space-y-5">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
          <p className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Trial setup — App ID + phone is a weak identifier
          </p>
          <p className="mt-1.5">
            Anyone who knows both values can report tracking for this driver. Use it for a trusted
            fleet only, and replace with a per-driver secret before wider rollout.
          </p>
        </div>

        <section className="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-bold text-surface-900">1. Driver details</h2>
          <p className="mt-1 text-xs text-slate-500">
            Taken from the driver record in Rider Garage. The same values are used on Android and
            iPhone.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-xs font-semibold text-slate-600">
              App ID
              <input className={fieldClass} value={appId} onChange={(e) => setAppId(e.target.value)} />
            </label>
            <label className="space-y-1.5 text-xs font-semibold text-slate-600">
              Phone
              <input className={fieldClass} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label className="space-y-1.5 text-xs font-semibold text-slate-600 sm:col-span-2">
              Device label
              <input
                className={fieldClass}
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                placeholder="iphone-shortcut / android-macro"
              />
            </label>
          </div>
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Endpoint</span>
            <code className="min-w-0 flex-1 truncate text-[11px] font-semibold text-brand-700">
              {endpoint}
            </code>
            <button
              type="button"
              onClick={() => copy(endpoint, "endpoint")}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-600 hover:text-brand-800"
            >
              {copied === "endpoint" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              Copy
            </button>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-bold text-surface-900">
              <Smartphone className="h-5 w-5 text-brand-600" />
              2a. iPhone — Shortcuts
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-slate-600">
              <li>Open the Shortcuts app → create a Personal Automation.</li>
              <li>
                Trigger <b>When App is Opened</b> → Wolt Courier (repeat for eFood):
                <b> Get Current Location</b> → <b>POST</b> to the endpoint with the <code>start</code> body.
              </li>
              <li>
                Trigger <b>Notification</b> from Wolt/eFood → <b>Get Current Location</b> → POST the{" "}
                <code>location</code> body.
              </li>
              <li>
                Trigger <b>When App is Closed</b> → POST the <code>end</code> body. Set the automations
                to <b>Run Immediately</b>.
              </li>
            </ol>
          </section>

          <section className="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-bold text-surface-900">
              <Smartphone className="h-5 w-5 text-emerald-600" />
              2b. Android — MacroDroid
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-slate-600">
              <li>Install MacroDroid → add a macro triggered by <b>Notification Received</b> from Wolt/eFood.</li>
              <li>Action <b>HTTP Request</b> → POST the <code>start</code> body, then another action for <code>location</code>.</li>
              <li>Add a second macro on <b>Application Closed</b> → POST the <code>end</code> body.</li>
              <li>
                Grant Notification access + Location, and exempt MacroDroid from battery optimisation.
              </li>
            </ol>
          </section>
        </div>

        <section className="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-bold text-surface-900">3. Request bodies</h2>
          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            {Object.entries(payloads).map(([event, payload]) => (
              <div key={event} className="rounded-xl border border-surface-150 bg-slate-50/60 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{event}</span>
                  <button
                    type="button"
                    onClick={() => copy(JSON.stringify(payload, null, 2), event)}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-600 hover:text-brand-800"
                  >
                    {copied === event ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    Copy
                  </button>
                </div>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all text-[10px] leading-relaxed text-slate-700">
                  {JSON.stringify(payload, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
