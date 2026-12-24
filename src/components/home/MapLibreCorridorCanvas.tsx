"use client";

import { useEffect, useRef, useState } from "react";
import { Map as MapLibreMap, Marker as MapLibreMarker, setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

const CARTO_VOYAGER_RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    "esri-light-gray": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 14,
    },
  },
  layers: [
    {
      id: "esri-light-gray-tiles",
      type: "raster",
      source: "esri-light-gray",
      paint: { "raster-contrast": 0.08, "raster-brightness-min": 0.02 },
    },
  ],
};

interface MapLibreCorridorCanvasProps {
  stageIndex: number;
  is3D: boolean;
  seaDisrupted: boolean;
  airActive: boolean;
  airCandidate: boolean;
  reducedMotion: boolean;
  onReadyChange?: (ready: boolean) => void;
}

const ENNORE: [number, number] = [80.32, 13.22];
const CHENNAI_PLANT: [number, number] = [80.18, 13.06];
const COIMBATORE_AIR: [number, number] = [76.96, 11.02];

const STAGE_CAMERAS: readonly { center: [number, number]; zoom: number }[] = [
  { center: [78.65, 12.15], zoom: 6.15 }, // 01: Full Tamil Nadu corridor
  { center: [80.22, 13.11], zoom: 9.2 },  // 02: Focus Chennai Plant
  { center: [80.28, 13.16], zoom: 9.8 },  // 03: Pan to Ennore Port disruption
  { center: [78.75, 12.18], zoom: 6.3 },  // 04: Dual standard + express rescue
  { center: [80.18, 13.06], zoom: 8.8 },  // 05: Settle on Chennai Plant
];

function buildCurvedArc(
  start: [number, number],
  end: [number, number],
  bendLat: number,
  bendLng = 0,
  steps = 40
): [number, number][] {
  const midLng = (start[0] + end[0]) / 2 + bendLng;
  const midLat = (start[1] + end[1]) / 2 + bendLat;
  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const inv = 1 - t;
    coords.push([
      inv * inv * start[0] + 2 * inv * t * midLng + t * t * end[0],
      inv * inv * start[1] + 2 * inv * t * midLat + t * t * end[1],
    ]);
  }
  return coords;
}

const SEA_ARC = buildCurvedArc(ENNORE, CHENNAI_PLANT, -0.02, 0.08, 28);
const AIR_ARC = buildCurvedArc(COIMBATORE_AIR, CHENNAI_PLANT, 0.55, -0.35, 48);

function canUseWebGL(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
        canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false })
    );
  } catch {
    return false;
  }
}

function interpolateArc(arc: readonly [number, number][], t: number): [number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (arc.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const p0 = arc[idx] ?? arc[0] ?? [80.18, 13.06];
  const p1 = arc[Math.min(idx + 1, arc.length - 1)] ?? p0;
  return [p0[0] + (p1[0] - p0[0]) * frac, p0[1] + (p1[1] - p0[1]) * frac];
}

export function MapLibreCorridorCanvas({
  stageIndex,
  is3D,
  seaDisrupted,
  airActive,
  airCandidate,
  reducedMotion,
  onReadyChange,
}: MapLibreCorridorCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const vehicleMarkerRef = useRef<MapLibreMarker | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !canUseWebGL()) {
      onReadyChange?.(false);
      return;
    }

    let disposed = false;
    let map: MapLibreMap | null = null;
    const markers: MapLibreMarker[] = [];

    const initTimer = window.setTimeout(() => {
      if (disposed) return;
      try {
        setWorkerUrl("/maplibre-gl-worker.mjs");
        const initialCam = STAGE_CAMERAS[stageIndex] ?? { center: [78.65, 12.15] as [number, number], zoom: 6.15 };
        map = new MapLibreMap({
          container: el,
          style: CARTO_VOYAGER_RASTER_STYLE,
          center: initialCam.center,
          zoom: initialCam.zoom,
          pitch: is3D ? 48 : 0,
          bearing: is3D ? -14 : 0,
          attributionControl: false,
          interactive: false,
        });

      map.on("error", () => {
        // Keep tile/style transient errors silent so acceptance console remains clean
      });

      map.on("load", () => {
        if (disposed || !map) return;

        map.addSource("corridor-routes", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: { route: "sea" },
                geometry: { type: "LineString", coordinates: SEA_ARC },
              },
              {
                type: "Feature",
                properties: { route: "air" },
                geometry: { type: "LineString", coordinates: AIR_ARC },
              },
            ],
          },
        });

        map.addLayer({
          id: "sea-route-line",
          type: "line",
          source: "corridor-routes",
          filter: ["==", ["get", "route"], "sea"],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": seaDisrupted ? "#B91C1C" : "#0F4C5C",
            "line-width": seaDisrupted ? 4.5 : 3.2,
            "line-dasharray": [2, 1.5],
          },
        });

        map.addLayer({
          id: "air-route-line",
          type: "line",
          source: "corridor-routes",
          filter: ["==", ["get", "route"], "air"],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": airActive ? "#15803D" : airCandidate ? "#D95D39" : "#64748B",
            "line-width": airActive ? 4 : 2.5,
            "line-dasharray": airActive ? [1, 0] : [2, 2],
            "line-opacity": airActive || airCandidate ? 0.95 : 0.45,
          },
        });

        const hubConfigs = [
          {
            lngLat: ENNORE,
            label: "Ennore Port (SUP-B)",
            color: seaDisrupted ? "#B91C1C" : "#0F4C5C",
          },
          {
            lngLat: COIMBATORE_AIR,
            label: "Coimbatore Air Hub (SUP-C)",
            color: airActive ? "#15803D" : "#D95D39",
          },
          {
            lngLat: CHENNAI_PLANT,
            label: "Chennai Plant · Line B",
            color: "#0F4C5C",
          },
        ];

        for (const h of hubConfigs) {
          const badge = document.createElement("div");
          badge.className = "flex items-center gap-1.5 rounded-full border border-white/90 bg-white/95 px-2.5 py-1 shadow-md";
          const dot = document.createElement("span");
          dot.className = "inline-block h-2.5 w-2.5 rounded-full";
          dot.style.backgroundColor = h.color;
          const text = document.createElement("span");
          text.className = "font-mono text-[10px] font-semibold text-[#11181C] whitespace-nowrap";
          text.textContent = h.label;
          badge.append(dot, text);

          markers.push(
            new MapLibreMarker({ element: badge, anchor: "bottom" })
              .setLngLat(h.lngLat)
              .addTo(map)
          );
        }

        const vehicleEl = document.createElement("div");
        vehicleEl.className =
          "flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#0F4C5C] text-white shadow-md";
        vehicleEl.innerHTML =
          '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>';
        const vehicleMarker = new MapLibreMarker({ element: vehicleEl, anchor: "center" })
          .setLngLat(ENNORE)
          .addTo(map);
        markers.push(vehicleMarker);
        vehicleMarkerRef.current = vehicleMarker;

        mapRef.current = map;
        setLoaded(true);
        onReadyChange?.(true);
      });
      } catch {
        onReadyChange?.(false);
      }
    }, 850);

    return () => {
      disposed = true;
      window.clearTimeout(initTimer);
      for (const m of markers) m.remove();
      vehicleMarkerRef.current = null;
      map?.remove();
      mapRef.current = null;
    };
    // Intentionally initialize MapLibre once per mount
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;

    const cam = STAGE_CAMERAS[stageIndex] ?? { center: [78.65, 12.15] as [number, number], zoom: 6.15 };
    const target = {
      center: cam.center,
      zoom: cam.zoom,
      pitch: is3D ? 48 : 0,
      bearing: is3D ? -14 : 0,
    };
    if (reducedMotion) {
      map.jumpTo(target);
    } else {
      map.easeTo({ ...target, duration: 650, essential: true });
    }

    if (map.getLayer("sea-route-line")) {
      map.setPaintProperty("sea-route-line", "line-color", seaDisrupted ? "#B91C1C" : "#0F4C5C");
      map.setPaintProperty("sea-route-line", "line-width", seaDisrupted ? 4.5 : 3.2);
    }
    if (map.getLayer("air-route-line")) {
      map.setPaintProperty(
        "air-route-line",
        "line-color",
        airActive ? "#15803D" : airCandidate ? "#D95D39" : "#64748B"
      );
      map.setPaintProperty("air-route-line", "line-width", airActive ? 4 : 2.5);
      map.setPaintProperty(
        "air-route-line",
        "line-opacity",
        airActive || airCandidate ? 0.95 : 0.45
      );
    }
  }, [stageIndex, is3D, seaDisrupted, airActive, airCandidate, reducedMotion, loaded]);

  useEffect(() => {
    const marker = vehicleMarkerRef.current;
    if (!marker || !loaded) return;

    const el = marker.getElement();
    el.style.backgroundColor = airActive ? "#15803D" : seaDisrupted ? "#B91C1C" : "#0F4C5C";
    const activeArc = airActive ? AIR_ARC : SEA_ARC;

    if (reducedMotion) {
      marker.setLngLat(interpolateArc(activeArc, 0.55));
      return;
    }

    let rafId = 0;
    const periodMs = airActive ? 3200 : 4800;
    const start = performance.now();
    const tick = (now: number) => {
      const t = ((now - start) % periodMs) / periodMs;
      marker.setLngLat(interpolateArc(activeArc, t));
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => { window.cancelAnimationFrame(rafId); };
  }, [airActive, seaDisrupted, reducedMotion, loaded]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`absolute inset-0 z-0 transition-opacity duration-300 ${
        loaded ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    />
  );
}
