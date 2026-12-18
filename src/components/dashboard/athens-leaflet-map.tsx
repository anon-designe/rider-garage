"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { RefreshCw, WifiOff } from "lucide-react";
import {
  ATHENS_CENTER,
  ATHENS_MAX_ZOOM,
  ATHENS_MIN_ZOOM,
  ATHENS_ZOOM,
} from "@/lib/geo";
import type { LiveDriverMarker, MapFocusRequest } from "./athens-map";

const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

type AthensLeafletMapProps = {
  markers: LiveDriverMarker[];
  expanded: boolean;
  focusRequest: MapFocusRequest | null;
  recenterNonce: number;
  fitNonce: number;
  onOpenProfile?: (driverId: string) => void;
};

type MarkerEntry = {
  marker: L.Marker;
  positionSig: string;
  iconSig: string;
  popupSig: string;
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

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function getMarkerTone(marker: LiveDriverMarker): "active" | "inside" | "stale" {
  if (marker.stale) return "stale";
  return marker.isOutside ? "active" : "inside";
}

type GpsSignal = {
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
  tone: "stale" | "weak" | "fair" | "good" | "excellent";
};

/** GPS quality from the fix accuracy and freshness reported by the driver app. */
function getGpsSignal(marker: LiveDriverMarker): GpsSignal {
  if (marker.stale) return { level: 0, label: "No signal", tone: "stale" };

  const accuracy = marker.accuracy;
  if (accuracy === undefined || accuracy === null || !Number.isFinite(accuracy)) {
    return { level: 3, label: "Good", tone: "good" };
  }
  if (accuracy <= 10) return { level: 4, label: "Excellent", tone: "excellent" };
  if (accuracy <= 25) return { level: 3, label: "Good", tone: "good" };
  if (accuracy <= 60) return { level: 2, label: "Fair", tone: "fair" };
  return { level: 1, label: "Weak", tone: "weak" };
}

function createSignalBars(level: GpsSignal["level"]): HTMLElement {
  const bars = el("span", "rg-pop__signal-bars");
  bars.setAttribute("aria-hidden", "true");
  for (let bar = 1; bar <= 4; bar += 1) {
    bars.append(el("span", `rg-pop__signal-bar${bar <= level ? " is-on" : ""}`));
  }
  return bars;
}

function createMarkerIcon(marker: LiveDriverMarker): L.DivIcon {
  const tone = getMarkerTone(marker);
  const color = tone === "active" ? "#059669" : tone === "stale" ? "#d97706" : "#0d9488";
  const pulse = tone === "active" ? '<span class="rg-map-pin__pulse"></span>' : "";

  return L.divIcon({
    className: "rg-map-marker",
    iconSize: [34, 42],
    iconAnchor: [17, 42],
    popupAnchor: [0, -38],
    html: `
      <div class="rg-map-pin rg-map-pin--${tone}" style="--rg-pin-color:${color}">
        ${pulse}
        <span class="rg-map-pin__body">${escapeHtml(getInitials(marker.name))}</span>
        <span class="rg-map-pin__tip"></span>
      </div>
    `,
  });
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createPopupElement(
  marker: LiveDriverMarker,
  onOpenProfileRef: { current: ((driverId: string) => void) | undefined },
): HTMLElement {
  const tone = getMarkerTone(marker);
  const root = el("div", "rg-pop");

  const head = el("div", "rg-pop__head");
  const avatar = el("span", `rg-pop__avatar rg-pop__avatar--${tone}`, getInitials(marker.name));
  const identity = el("div", "rg-pop__identity");
  identity.append(
    el("p", "rg-pop__name", marker.name),
    el("p", "rg-pop__meta", `App ID: ${marker.appId || "—"}`),
  );
  head.append(avatar, identity);

  const body = el("div", "rg-pop__body");
  const addRow = (label: string, value: string, valueClass?: string) => {
    const row = el("div", "rg-pop__row");
    row.append(
      el("span", "rg-pop__label", label),
      el("span", valueClass ? `rg-pop__value ${valueClass}` : "rg-pop__value", value),
    );
    body.append(row);
  };

  const signal = getGpsSignal(marker);
  const signalRow = el("div", "rg-pop__row");
  const signalValue = el("span", `rg-pop__value rg-pop__value--${signal.tone} rg-pop__signal`);
  signalValue.title = `GPS signal: ${signal.label}${
    marker.accuracy !== undefined && marker.accuracy !== null ? ` (±${Math.round(marker.accuracy)} m)` : ""
  }`;
  signalValue.append(createSignalBars(signal.level), el("span", "rg-pop__signal-label", signal.label));
  signalRow.append(el("span", "rg-pop__label", "GPS signal"), signalValue);
  body.append(signalRow);

  addRow("Bike", marker.bikePlate || "Not assigned");
  if (marker.phone) addRow("Phone", marker.phone);

  const foot = el("div", "rg-pop__foot");
  const updated = el("span", marker.stale ? "rg-pop__updated is-stale" : "rg-pop__updated");
  updated.append(el("span", "rg-pop__dot"));
  const accuracyText =
    marker.accuracy !== undefined && marker.accuracy !== null
      ? ` · ±${Math.max(1, Math.round(marker.accuracy))} m`
      : "";
  updated.append(document.createTextNode(`${marker.updatedLabel}${accuracyText}`));
  foot.append(updated);

  if (typeof onOpenProfileRef.current === "function") {
    const button = el("button", "rg-pop__btn", "Open profile");
    button.type = "button";
    button.addEventListener("click", () => {
      onOpenProfileRef.current?.(marker.id);
    });
    foot.append(button);
  }

  root.append(head, body, foot);
  return root;
}

function popupSignature(marker: LiveDriverMarker): string {
  return [
    marker.id,
    marker.name,
    marker.appId,
    marker.phone,
    marker.bikePlate ?? "",
    marker.isOutside ? "1" : "0",
    marker.stale ? "1" : "0",
    marker.updatedLabel,
    marker.accuracy ?? "",
  ].join("|");
}

export default function AthensLeafletMap({
  markers,
  expanded,
  focusRequest,
  recenterNonce,
  fitNonce,
  onOpenProfile,
}: AthensLeafletMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const markerEntriesRef = useRef<Map<string, MarkerEntry>>(new Map());
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const tileErrorCountRef = useRef(0);

  const markersRef = useRef(markers);
  const onOpenProfileRef = useRef(onOpenProfile);
  const [tileIssue, setTileIssue] = useState(false);

  useEffect(() => {
    markersRef.current = markers;
  }, [markers]);

  useEffect(() => {
    onOpenProfileRef.current = onOpenProfile;
  }, [onOpenProfile]);

  // Initialise Leaflet once on the client.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [ATHENS_CENTER.lat, ATHENS_CENTER.lng],
      zoom: ATHENS_ZOOM,
      minZoom: ATHENS_MIN_ZOOM,
      maxZoom: ATHENS_MAX_ZOOM,
      zoomControl: false,
      scrollWheelZoom: false,
      attributionControl: true,
      zoomAnimation: true,
      fadeAnimation: true,
      markerZoomAnimation: true,
    });
    map.attributionControl.setPrefix(false);

    L.control
      .zoom({
        position: "bottomright",
        zoomInTitle: "Zoom in",
        zoomOutTitle: "Zoom out",
      })
      .addTo(map);

    const tiles = L.tileLayer(OSM_TILE_URL, {
      minZoom: ATHENS_MIN_ZOOM,
      maxZoom: 19,
      attribution: OSM_ATTRIBUTION,
      keepBuffer: 2,
      updateWhenIdle: true,
    });
    tileErrorCountRef.current = 0;
    tiles.on("tileerror", () => {
      tileErrorCountRef.current += 1;
      if (tileErrorCountRef.current >= 6) setTileIssue(true);
    });
    tiles.addTo(map);
    tileLayerRef.current = tiles;

    const markerLayer = L.layerGroup().addTo(map);
    markerLayerRef.current = markerLayer;
    markerEntriesRef.current.clear();
    mapRef.current = map;

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            map.invalidateSize({ animate: false });
          })
        : null;
    resizeObserver?.observe(container);
    const initialSizeTimer = window.setTimeout(() => map.invalidateSize({ animate: false }), 120);

    return () => {
      window.clearTimeout(initialSizeTimer);
      resizeObserver?.disconnect();
      markerEntriesRef.current.clear();
      markerEntriesRef.current = new Map();
      markerLayerRef.current = null;
      mapRef.current = null;
      tileLayerRef.current = null;
      map.remove();
    };
  }, []);

  // Keep Leaflet in sync with the live GPS markers without rebuilding the map.
  useEffect(() => {
    const layer = markerLayerRef.current;
    if (!layer) return;

    const entries = markerEntriesRef.current;
    const nextIds = new Set(markers.map((marker) => marker.id));

    for (const [id, entry] of entries) {
      if (!nextIds.has(id)) {
        layer.removeLayer(entry.marker);
        entries.delete(id);
      }
    }

    for (const marker of markers) {
      const positionSig = `${marker.lat},${marker.lng}`;
      const iconSig = [
        getMarkerTone(marker),
        getInitials(marker.name),
        marker.isOutside ? "1" : "0",
        marker.stale ? "1" : "0",
      ].join("|");
      const nextPopupSig = popupSignature(marker);
      const existing = entries.get(marker.id);

      if (!existing) {
        const leafletMarker = L.marker([marker.lat, marker.lng], {
          icon: createMarkerIcon(marker),
          riseOnHover: true,
          riseOffset: 250,
          keyboard: true,
        });
        leafletMarker.bindPopup(createPopupElement(marker, onOpenProfileRef), {
          className: "rg-map-popup-wrapper",
          maxWidth: 260,
          minWidth: 236,
          autoPan: true,
          autoPanPadding: [24, 24],
          offset: [0, 2],
        });
        leafletMarker.addTo(layer);
        entries.set(marker.id, {
          marker: leafletMarker,
          positionSig,
          iconSig,
          popupSig: nextPopupSig,
        });
        continue;
      }

      if (existing.positionSig !== positionSig) {
        existing.marker.setLatLng([marker.lat, marker.lng]);
        existing.positionSig = positionSig;
      }
      if (existing.iconSig !== iconSig) {
        existing.marker.setIcon(createMarkerIcon(marker));
        existing.iconSig = iconSig;
      }
      if (existing.popupSig !== nextPopupSig) {
        existing.marker.setPopupContent(createPopupElement(marker, onOpenProfileRef));
        existing.popupSig = nextPopupSig;
      }
    }
  }, [markers]);

  // Fly to a driver selected from the side panel and open their popup.
  useEffect(() => {
    if (!focusRequest) return;
    const map = mapRef.current;
    if (!map) return;

    map.flyTo([focusRequest.lat, focusRequest.lng], Math.max(map.getZoom(), 15), {
      duration: 0.75,
    });

    const timer = window.setTimeout(() => {
      if (mapRef.current !== map) return;
      const entry = markerEntriesRef.current.get(focusRequest.id);
      entry?.marker.openPopup();
    }, 800);

    return () => window.clearTimeout(timer);
  }, [focusRequest]);

  // Recenter on Athens.
  useEffect(() => {
    if (recenterNonce === 0) return;
    const map = mapRef.current;
    if (!map) return;
    map.flyTo([ATHENS_CENTER.lat, ATHENS_CENTER.lng], ATHENS_ZOOM, { duration: 0.8 });
  }, [recenterNonce]);

  // Fit all visible GPS markers in view.
  useEffect(() => {
    if (fitNonce === 0) return;
    const map = mapRef.current;
    if (!map) return;

    const visible = markersRef.current;
    if (visible.length === 0) return;

    if (visible.length === 1) {
      map.flyTo([visible[0].lat, visible[0].lng], Math.max(map.getZoom(), 15), { duration: 0.8 });
      return;
    }

    const bounds = L.latLngBounds(visible.map((marker) => [marker.lat, marker.lng] as [number, number]));
    map.flyToBounds(bounds, { padding: [56, 56], maxZoom: 15, duration: 0.8 });
  }, [fitNonce]);

  // Leaflet needs a size refresh whenever the card expands/collapses.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      mapRef.current?.invalidateSize({ animate: false });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [expanded]);

  const handleRetryTiles = () => {
    tileErrorCountRef.current = 0;
    setTileIssue(false);
    tileLayerRef.current?.redraw();
  };

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" aria-label="Live map of Athens, Greece" />

      {tileIssue && (
        <div className="absolute inset-0 z-[1001] flex items-center justify-center bg-slate-100/90 p-4 backdrop-blur-[1px]">
          <div className="max-w-xs rounded-2xl border border-surface-200 bg-white p-4 text-center shadow-lg">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-100">
              <WifiOff className="h-5 w-5" />
            </div>
            <p className="mt-2.5 text-sm font-bold text-surface-900">Map tiles unavailable</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              The map uses OpenStreetMap tiles. Check your internet connection and try again.
            </p>
            <button
              type="button"
              onClick={handleRetryTiles}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-brand-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
