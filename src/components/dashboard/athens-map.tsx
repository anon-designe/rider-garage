"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ChevronDown,
  Crosshair,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  RefreshCw,
  Satellite,
  Search,
  X,
} from "lucide-react";
import type { Driver } from "@/types/driver";
import type { Bike } from "@/types/bike";
import { ATHENS_CENTER, getGpsFreshness, resolveDriverLocation } from "@/lib/geo";

const AthensLeafletMap = dynamic(() => import("./athens-leaflet-map"), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-100 via-brand-50/50 to-slate-100">
      <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
      <span className="text-xs font-semibold text-slate-500">Loading Athens map…</span>
    </div>
  ),
});

export type LiveDriverMarker = {
  id: string;
  name: string;
  appId: string;
  phone: string;
  bikePlate?: string;
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
  updatedAt?: number | string;
  updatedLabel: string;
  stale: boolean;
  isOutside: boolean;
};

export type MapFocusRequest = {
  id: string;
  lat: number;
  lng: number;
  nonce: number;
};

type MarkerTone = "active" | "inside" | "stale";

type AthensMapProps = {
  drivers: Driver[];
  bikeMap: Record<string, Bike>;
  activeDriverIds: Set<string>;
  onOpenProfile?: (driver: Driver) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  lastRefreshedAt: number | null;
  /** Requests from outside the map (e.g. a driver card) to focus a driver. */
  locateRequest?: { driverId: string; nonce: number } | null;
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

const headerButtonClass =
  "focus-ring inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-surface-200 bg-white px-3 text-xs font-semibold text-slate-600 shadow-sm transition-all hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-surface-200 disabled:hover:bg-white disabled:hover:text-slate-600";

const TONE_META: Record<MarkerTone, { label: string; dotClass: string; activeClass: string }> = {
  active: { label: "On shift", dotClass: "bg-emerald-500", activeClass: "ring-emerald-200 bg-emerald-50/70 text-emerald-800" },
  inside: { label: "In garage", dotClass: "bg-brand-500", activeClass: "ring-brand-200 bg-brand-50/70 text-brand-800" },
  stale: { label: "Stale", dotClass: "bg-amber-500", activeClass: "ring-amber-200 bg-amber-50/70 text-amber-800" },
};

function getMarkerTone(marker: LiveDriverMarker): MarkerTone {
  if (marker.stale) return "stale";
  return marker.isOutside ? "active" : "inside";
}

export function AthensMap({
  drivers,
  bikeMap,
  activeDriverIds,
  onOpenProfile,
  searchQuery,
  onSearchChange,
  onRefresh,
  refreshing,
  lastRefreshedAt,
  locateRequest,
}: AthensMapProps) {
  const [now, setNow] = useState(() => Date.now());
  const [expanded, setExpanded] = useState(false);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [fitNonce, setFitNonce] = useState(0);
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null);
  const focusCounter = useRef(0);
  const sectionRef = useRef<HTMLElement>(null);
  const [showTones, setShowTones] = useState<Record<MarkerTone, boolean>>({
    active: true,
    inside: true,
    stale: true,
  });
  const [showUntracked, setShowUntracked] = useState(false);

  // Refresh relative GPS timestamps ("Live now", "3m ago", stale state).
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  // A manual refresh immediately refreshes the relative GPS labels too.
  useEffect(() => {
    if (lastRefreshedAt !== null) setNow(lastRefreshedAt);
  }, [lastRefreshedAt]);

  const searchActive = searchQuery.trim().length > 0;

  const allMarkers = useMemo<LiveDriverMarker[]>(() => {
    const result: LiveDriverMarker[] = [];
    for (const driver of drivers) {
      const location = resolveDriverLocation(driver);
      if (!location) continue;
      const freshness = getGpsFreshness(location.updatedAt, now);
      result.push({
        id: driver.id,
        name: driver.name,
        appId: driver.appId,
        phone: driver.phone,
        bikePlate: driver.bikeId ? bikeMap[driver.bikeId]?.plateNumber : undefined,
        lat: location.lat,
        lng: location.lng,
        accuracy: location.accuracy,
        heading: location.heading,
        speed: location.speed,
        updatedAt: location.updatedAt,
        updatedLabel: freshness.label,
        stale: freshness.stale,
        isOutside: activeDriverIds.has(driver.id),
      });
    }
    result.sort(
      (a, b) =>
        Number(b.isOutside) - Number(a.isOutside) ||
        Number(a.stale) - Number(b.stale) ||
        a.name.localeCompare(b.name),
    );
    return result;
  }, [drivers, bikeMap, activeDriverIds, now]);

  const markers = useMemo(
    () => allMarkers.filter((marker) => showTones[getMarkerTone(marker)]),
    [allMarkers, showTones],
  );

  const toneCounts = useMemo(() => {
    const counts: Record<MarkerTone, number> = { active: 0, inside: 0, stale: 0 };
    for (const marker of allMarkers) counts[getMarkerTone(marker)] += 1;
    return counts;
  }, [allMarkers]);

  const untrackedDrivers = useMemo(
    () => drivers.filter((driver) => !resolveDriverLocation(driver)),
    [drivers],
  );

  const driverById = useMemo(() => new Map(drivers.map((driver) => [driver.id, driver])), [drivers]);

  const handleOpenProfile = useCallback(
    (driverId: string) => {
      const driver = driverById.get(driverId);
      if (driver) onOpenProfile?.(driver);
    },
    [driverById, onOpenProfile],
  );

  const handleFocusMarker = (marker: LiveDriverMarker) => {
    focusCounter.current += 1;
    setFocusRequest({
      id: marker.id,
      lat: marker.lat,
      lng: marker.lng,
      nonce: focusCounter.current,
    });
  };

  const toggleTone = (tone: MarkerTone) => {
    setShowTones((prev) => ({ ...prev, [tone]: !prev[tone] }));
  };

  const showAllTones = () => setShowTones({ active: true, inside: true, stale: true });

  // Locate requests coming from driver cards outside the map.
  useEffect(() => {
    if (!locateRequest) return;
    const marker = allMarkers.find((item) => item.id === locateRequest.driverId);
    if (!marker) return;
    const tone = getMarkerTone(marker);
    setShowTones((prev) => (prev[tone] ? prev : { ...prev, [tone]: true }));
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    handleFocusMarker(marker);
    // Only react to new locate nonces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locateRequest?.nonce]);

  const trackedCount = markers.length;
  const allTrackedCount = allMarkers.length;
  const hiddenByFiltersCount = allTrackedCount - trackedCount;
  const untrackedCount = untrackedDrivers.length;

  return (
    <section ref={sectionRef} className="scroll-mt-4 overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm">
      {/* Header */}
      <div className="relative border-b border-surface-100 bg-gradient-to-r from-brand-50/80 via-white to-white px-4 py-3.5 sm:px-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-md shadow-brand-200">
              <MapIcon className="h-5 w-5" strokeWidth={1.9} />
              {allTrackedCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-surface-900 sm:text-base">Athens Live Map</h3>
                {allTrackedCount > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 ring-1 ring-emerald-200">
                    <span className="relative flex h-1.5 w-1.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex h-full w-full rounded-full bg-emerald-500" />
                    </span>
                    Live GPS
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 ring-1 ring-slate-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                    GPS Ready
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 sm:text-xs">
                Athens, Attica · OpenStreetMap ·{" "}
                {searchActive
                  ? `${trackedCount} matching driver${trackedCount === 1 ? "" : "s"} on the map`
                  : allTrackedCount > 0
                    ? `${trackedCount} of ${drivers.length} driver${drivers.length === 1 ? "" : "s"} on the map${
                        hiddenByFiltersCount > 0 ? ` · ${hiddenByFiltersCount} hidden` : ""
                      }`
                    : "Waiting for driver GPS coordinates"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFitNonce((value) => value + 1)}
              disabled={trackedCount === 0}
              className={headerButtonClass}
              title="Fit all visible GPS drivers in view"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              <span>Fit Fleet</span>
            </button>
            <button
              type="button"
              onClick={() => setRecenterNonce((value) => value + 1)}
              className={headerButtonClass}
              title="Recenter map on Athens"
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span>Athens</span>
            </button>
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className={headerButtonClass}
              title={expanded ? "Collapse map" : "Expand map"}
              aria-pressed={expanded}
            >
              {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span>{expanded ? "Collapse" : "Expand"}</span>
            </button>
          </div>
        </div>

        {/* Search + refresh toolbar */}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search name, phone, App ID or bike plate…"
              aria-label="Search drivers on the map"
              className="focus-ring w-full rounded-xl border border-surface-200 bg-white py-2 pl-9 pr-9 text-xs text-surface-900 outline-none transition-all placeholder:text-slate-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100 sm:text-sm"
            />
            {searchActive && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            title="Reload the latest drivers, bikes and GPS shifts"
            className={`${headerButtonClass} shrink-0`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>{refreshing ? "Refreshing…" : "Refresh"}</span>
          </button>
          {lastRefreshedAt !== null && !refreshing && (
            <span className="hidden shrink-0 text-[10px] font-medium text-slate-400 md:inline">
              Updated {new Date(lastRefreshedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
        </div>
      </div>

      {/* Map + GPS side panel */}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          <div
            className={`rg-map relative w-full overflow-hidden bg-slate-100 ${
              expanded ? "h-[460px] sm:h-[560px]" : "h-[320px] sm:h-[380px]"
            }`}
          >
            <AthensLeafletMap
              markers={markers}
              expanded={expanded}
              focusRequest={focusRequest}
              recenterNonce={recenterNonce}
              fitNonce={fitNonce}
              onOpenProfile={handleOpenProfile}
            />

            {/* Location chip */}
            <div className="pointer-events-none absolute left-3 top-3 z-[1000] rounded-xl border border-white/70 bg-white/90 px-3 py-2 shadow-sm backdrop-blur-md">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-surface-900">
                <MapPin className="h-3.5 w-3.5 text-brand-600" />
                Athens, Greece
              </div>
              <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                Attica · {ATHENS_CENTER.lat.toFixed(4)}° N, {ATHENS_CENTER.lng.toFixed(4)}° E
              </p>
            </div>
          </div>
        </div>

        <aside className="flex max-h-[340px] min-h-0 flex-col border-t border-surface-100 bg-white lg:max-h-none lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between border-b border-surface-100 px-4 py-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Satellite className="h-3.5 w-3.5 text-brand-500" />
              GPS Fleet
            </span>
            <span className="rounded-full bg-surface-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-surface-200">
              {trackedCount} / {drivers.length}
            </span>
          </div>

          {searchActive && (
            <div className="border-b border-surface-100 bg-brand-50/40 px-4 py-1.5 text-[10px] font-semibold text-brand-700">
              Showing results for “{searchQuery.trim()}”
            </div>
          )}

          {trackedCount === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-5 py-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-50 text-slate-300 ring-1 ring-slate-200">
                {searchActive ? <Search className="h-6 w-6" /> : <Satellite className="h-6 w-6" />}
              </div>
              <p className="mt-3 text-xs font-bold text-slate-600">
                {searchActive
                  ? "No matching drivers on the map"
                  : allTrackedCount > 0
                    ? "All GPS drivers are hidden by filters"
                    : "Waiting for GPS signal"}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                {searchActive
                  ? "Try a different name, phone number, App ID or bike plate."
                  : allTrackedCount > 0
                    ? "Re-enable a status below to show them on the map again."
                    : "Driver locations appear here automatically as soon as the driver app starts sending GPS coordinates."}
              </p>
              {allTrackedCount > 0 && !searchActive && (
                <button
                  type="button"
                  onClick={showAllTones}
                  className="focus-ring mt-3 rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:bg-brand-50 hover:text-brand-700"
                >
                  Show all statuses
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
                {markers.map((marker) => {
                  const tone = getMarkerTone(marker);
                  const avatarClass =
                    tone === "active"
                      ? "from-emerald-400 to-emerald-600"
                      : tone === "stale"
                        ? "from-amber-400 to-amber-600"
                        : "from-brand-400 to-brand-600";
                  const dotClass =
                    tone === "active"
                      ? "bg-emerald-500"
                      : tone === "stale"
                        ? "bg-amber-500"
                        : "bg-brand-500";
                  return (
                    <button
                      key={marker.id}
                      type="button"
                      onClick={() => handleFocusMarker(marker)}
                      title={`Show ${marker.name} on the map`}
                      className="focus-ring group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-brand-50/70"
                    >
                      <span
                        className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br ${avatarClass} text-[10px] font-bold text-white shadow-sm`}
                      >
                        {getInitials(marker.name)}
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white ${dotClass}`}
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-surface-900">
                          {marker.name}
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 truncate text-[10px] font-medium text-slate-500">
                          <span className={marker.stale ? "text-amber-600" : "text-emerald-600"}>
                            {marker.updatedLabel}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="truncate">
                            {marker.bikePlate ?? marker.appId ?? "No bike"}
                          </span>
                        </span>
                      </span>
                      <Navigation className="h-3.5 w-3.5 shrink-0 text-slate-300 transition-colors group-hover:text-brand-500" />
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-surface-100 bg-slate-50/70 px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter drivers by status">
                  {(Object.keys(TONE_META) as MarkerTone[]).map((tone) => {
                    const meta = TONE_META[tone];
                    const isVisible = showTones[tone];
                    return (
                      <button
                        key={tone}
                        type="button"
                        onClick={() => toggleTone(tone)}
                        aria-pressed={isVisible}
                        title={isVisible ? `Hide ${meta.label.toLowerCase()} drivers` : `Show ${meta.label.toLowerCase()} drivers`}
                        className={`focus-ring inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[10px] font-semibold ring-1 transition-all ${
                          isVisible
                            ? meta.activeClass
                            : "bg-transparent text-slate-400 ring-slate-200 line-through hover:bg-white"
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass} ${isVisible ? "" : "opacity-40"}`} />
                        {meta.label}
                        <span className="tabular-nums opacity-70">{toneCounts[tone]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {untrackedCount > 0 && (
            <div className="border-t border-surface-100">
              <button
                type="button"
                onClick={() => setShowUntracked((value) => !value)}
                aria-expanded={showUntracked}
                className="focus-ring flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-[10px] font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700"
              >
                <span>
                  {untrackedCount} driver{untrackedCount === 1 ? "" : "s"} without GPS signal
                </span>
                <ChevronDown className={`h-3 w-3 shrink-0 transition-transform ${showUntracked ? "rotate-180" : ""}`} />
              </button>
              {showUntracked && (
                <div className="max-h-36 space-y-0.5 overflow-y-auto border-t border-surface-100 p-1.5">
                  {untrackedDrivers.map((driver) => (
                    <button
                      key={driver.id}
                      type="button"
                      onClick={() => onOpenProfile?.(driver)}
                      title={`Open ${driver.name}'s profile`}
                      className="focus-ring flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-50"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[9px] font-bold text-slate-500">
                        {getInitials(driver.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-semibold text-surface-900">{driver.name}</span>
                        <span className="block truncate text-[9px] font-medium text-slate-400">
                          {driver.appId || driver.phone}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
