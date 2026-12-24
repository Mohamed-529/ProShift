"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { Box, Maximize2, Pause, Play, RotateCcw, X } from "lucide-react";
import { MapLibreCorridorCanvas } from "@/components/home/MapLibreCorridorCanvas";
import {
  CORRIDOR_HUBS,
  CORRIDOR_ROUTES,
  CORRIDOR_STAGES,
  type CorridorHub,
  type CorridorRoute,
} from "@/components/home/corridorData";

interface CaseTelemetryOverride {
  supplierId: string;
  emergencyUnits: number;
  standardUnits: number;
  coverageHours: number;
  emergencyArrivalHours: number;
  revisedArrivalHours: number;
  isDisrupted: boolean;
}

interface PortToPlantCorridorMapProps {
  activeStageIndex?: number;
  onSelectStage?: (index: number) => void;
  autoPlay?: boolean;
  reducedMotion?: boolean;
  showControls?: boolean;
  onOpenFullscreen?: () => void;
  compactFooter?: boolean;
  caseTelemetry?: CaseTelemetryOverride;
  scrollProgressRef?: RefObject<number>;
  className?: string;
}

const CAMERA_KEYFRAMES: readonly [number, number, number, number][] = [
  [0, 0, 960, 560],     // 01: Full Tamil Nadu logistics network
  [380, 25, 500, 290],  // 02: Focus toward Chennai Assembly Plant
  [480, 10, 440, 255],  // 03: Pan toward Ennore Port Hub
  [70, 20, 840, 490],   // 04: Zoom out to reveal standard + express rescue routes
  [400, 40, 460, 270],  // 05: Settle on Chennai Assembly Plant (stabilized)
];

function HubSymbol({
  symbol,
  color,
}: {
  symbol: CorridorHub["symbol"];
  color: string;
}) {
  if (symbol === "port") {
    return (
      <g stroke={color} strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {/* Gantry crane & berth */}
        <path d="M -10 8 L 10 8" />
        <path d="M -6 8 L -6 -6 L 7 -6" />
        <path d="M 1 -6 L 1 8" />
        <path d="M 5 -6 L 5 0" />
        <rect x="-4" y="2" width="6" height="4" fill="#FFFFFF" stroke={color} strokeWidth="1.2" />
      </g>
    );
  }
  if (symbol === "aircraft") {
    return (
      <g stroke={color} strokeWidth="1.5" fill="#FFFFFF" strokeLinecap="round" strokeLinejoin="round">
        {/* Architectural delta cargo aircraft */}
        <path d="M 0 -9 L 2.2 -2 L 9 2.5 L 9 4.5 L 2.2 2.5 L 2.2 7 L 5 8.8 L 5 10 L 0 8.5 L -5 10 L -5 8.8 L -2.2 7 L -2.2 2.5 L -9 4.5 L -9 2.5 L -2.2 -2 Z" />
      </g>
    );
  }
  return (
    <g stroke={color} strokeWidth="1.5" fill="#FFFFFF" strokeLinecap="round" strokeLinejoin="round">
      {/* Sawtooth assembly plant */}
      <path d="M -9 7 L -9 -2 L -3 -6 L -3 -1 L 3 -6 L 3 -1 L 9 -6 L 9 7 Z" />
      <path d="M -5 7 L -5 3 M 0 7 L 0 3 M 5 7 L 5 3" strokeWidth="1.2" />
    </g>
  );
}

export function PortToPlantCorridorMap({
  activeStageIndex,
  onSelectStage,
  autoPlay = true,
  reducedMotion: reducedMotionProp,
  showControls = true,
  onOpenFullscreen,
  compactFooter = true,
  caseTelemetry,
  scrollProgressRef,
  className = "",
}: PortToPlantCorridorMapProps) {
  const uid = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const airPathRef = useRef<SVGPathElement | null>(null);
  const scrollMarkerRef = useRef<SVGCircleElement | null>(null);
  const [internalStage, setInternalStage] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotionState, setReducedMotionState] = useState(false);
  const [hoveredHubId, setHoveredHubId] = useState<CorridorHub["id"] | null>(null);
  const [selectedHubId, setSelectedHubId] = useState<CorridorHub["id"] | null>(null);
  const [hoveredRouteId, setHoveredRouteId] = useState<CorridorRoute["id"] | null>(null);
  const [is3D, setIs3D] = useState(true);
  const [mapReady, setMapReady] = useState(false);

  const isControlled = activeStageIndex !== undefined || caseTelemetry !== undefined;
  const stageIndex = caseTelemetry
    ? caseTelemetry.emergencyUnits > 0
      ? 3
      : caseTelemetry.isDisrupted
        ? 2
        : 1
    : isControlled
      ? (activeStageIndex ?? 0)
      : internalStage;
  const stage = CORRIDOR_STAGES[stageIndex] ?? CORRIDOR_STAGES[0];
  const seaRoute = CORRIDOR_ROUTES[0];
  const airRoute = CORRIDOR_ROUTES[1];
  const reducedMotion = reducedMotionProp ?? reducedMotionState;

  useEffect(() => {
    setReducedMotionState(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    if (!scrollProgressRef) return;
    let rafId = 0;
    const renderFrame = () => {
      const p = Math.max(0, Math.min(4, scrollProgressRef.current));
      const fallbackKf: readonly [number, number, number, number] = [0, 0, 960, 560];
      if (svgRef.current) {
        if (reducedMotion) {
          const kf = CAMERA_KEYFRAMES[Math.round(p)] ?? fallbackKf;
          svgRef.current.setAttribute("viewBox", `${kf[0]} ${kf[1]} ${kf[2]} ${kf[3]}`);
        } else {
          const i0 = Math.min(3, Math.floor(p));
          const i1 = Math.min(4, i0 + 1);
          const rawT = p - i0;
          const t = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
          const k0 = CAMERA_KEYFRAMES[i0] ?? fallbackKf;
          const k1 = CAMERA_KEYFRAMES[i1] ?? CAMERA_KEYFRAMES[4] ?? fallbackKf;
          const vx = Math.round(k0[0] + (k1[0] - k0[0]) * t);
          const vy = Math.round(k0[1] + (k1[1] - k0[1]) * t);
          const vw = Math.round(k0[2] + (k1[2] - k0[2]) * t);
          const vh = Math.round(k0[3] + (k1[3] - k0[3]) * t);
          svgRef.current.setAttribute("viewBox", `${vx} ${vy} ${vw} ${vh}`);
        }
      }
      if (scrollMarkerRef.current && airPathRef.current) {
        if (p >= 2.5) {
          const len = airPathRef.current.getTotalLength();
          const frac = Math.max(0, Math.min(1, (p - 2.5) / 1.2));
          const pt = airPathRef.current.getPointAtLength(len * frac);
          scrollMarkerRef.current.setAttribute("cx", String(Math.round(pt.x)));
          scrollMarkerRef.current.setAttribute("cy", String(Math.round(pt.y)));
          scrollMarkerRef.current.setAttribute("opacity", "1");
        } else {
          scrollMarkerRef.current.setAttribute("opacity", "0");
        }
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };
    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [scrollProgressRef, reducedMotion]);

  useEffect(() => {
    if (isControlled || !autoPlay || paused || reducedMotion) return;
    const timer = window.setInterval(() => {
      setInternalStage((prev) => (prev + 1) % CORRIDOR_STAGES.length);
    }, 5000);
    return () => {
      window.clearInterval(timer);
    };
  }, [isControlled, autoPlay, paused, reducedMotion]);

  const handleStageClick = (idx: number) => {
    if (onSelectStage) {
      onSelectStage(idx);
    } else {
      setInternalStage(idx);
    }
  };

  if (!stage || !seaRoute || !airRoute) {
    return null;
  }

  const seaColor =
    stage.seaRouteStatus === "disrupted"
      ? "#B91C1C"
      : stage.seaRouteStatus === "split_standard"
        ? "#D95D39"
        : "#0F4C5C";

  const airColor =
    stage.airRouteStatus === "active_rescue"
      ? "#15803D"
      : stage.airRouteStatus === "candidate"
        ? "#D95D39"
        : "#64748B";

  const plantGaugeColor =
    stage.plantStatus === "at_risk"
      ? "#B91C1C"
      : stage.plantStatus === "stabilized"
        ? "#15803D"
        : "#0F4C5C";

  const gaugeRadius = 25;
  const gaugeCirc = 2 * Math.PI * gaugeRadius;
  const gaugeRatio = Math.max(0.15, Math.min(1, stage.plantRunwayHours / 120));
  const gaugeDashOffset = gaugeCirc * (1 - gaugeRatio);

  const selectedHub = CORRIDOR_HUBS.find((h) => h.id === selectedHubId) ?? null;
  const hoveredHub = CORRIDOR_HUBS.find((h) => h.id === hoveredHubId) ?? null;
  const hoveredRoute = CORRIDOR_ROUTES.find((r) => r.id === hoveredRouteId) ?? null;

  return (
    <div
      className={`relative flex h-full w-full flex-col overflow-hidden rounded-[10px] border border-[#DCE3DF] bg-[#F8FAFC] select-none ${className}`}
      aria-label="Port-to-Plant Supply Corridor and Live Telemetry Map"
    >
      <style>{`
        @keyframes psDashFlow-${uid} {
          to { stroke-dashoffset: -48; }
        }
        @keyframes psRadarPulse-${uid} {
          0% { transform: scale(0.85); opacity: 0.72; }
          100% { transform: scale(2.1); opacity: 0; }
        }
        .ps-route-flow-${uid} {
          animation: psDashFlow-${uid} 1.6s linear infinite;
          transition: stroke 250ms cubic-bezier(0.16, 1, 0.3, 1), stroke-width 250ms cubic-bezier(0.16, 1, 0.3, 1), opacity 250ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .ps-route-flow-fast-${uid} {
          animation: psDashFlow-${uid} 0.9s linear infinite;
          transition: stroke 250ms cubic-bezier(0.16, 1, 0.3, 1), stroke-width 250ms cubic-bezier(0.16, 1, 0.3, 1), opacity 250ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .ps-radar-ring-${uid} {
          transform-box: fill-box;
          transform-origin: center;
          animation: psRadarPulse-${uid} 2.4s cubic-bezier(0.16, 1, 0.3, 1) infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .ps-route-flow-${uid}, .ps-route-flow-fast-${uid}, .ps-radar-ring-${uid} {
            animation: none !important;
          }
        }
      `}</style>

      {/* Top-Left Live Operations Event Ticker */}
      <div className="pointer-events-auto absolute left-3 top-3 z-20 max-w-[min(430px,calc(100%-24px))] rounded-[8px] border border-[#DCE3DF] bg-white/95 px-3 py-2.5 shadow-[0_6px_18px_rgba(15,76,92,0.08)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  stage.seaRouteStatus === "disrupted"
                    ? "#B91C1C"
                    : stage.airRouteStatus === "active_rescue"
                      ? "#15803D"
                      : "#0F4C5C",
              }}
            />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0F4C5C]">
              LIVE TELEMETRY • STEP {stage.code}/05
            </span>
          </div>
          <span className="rounded border border-[#DCE3DF] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[#526563]">
            ILLUSTRATIVE SIMULATION
          </span>
        </div>

        <div className="mt-1.5 space-y-1">
          {caseTelemetry ? (
            <div className="font-mono text-[11px] leading-snug text-[#182D30] tabular-nums">
              <span className="font-semibold text-[#0F4C5C]">[{caseTelemetry.supplierId}]</span>{" "}
              {caseTelemetry.emergencyUnits.toLocaleString("en-IN")} emergency ({caseTelemetry.emergencyArrivalHours}h) +{" "}
              {caseTelemetry.standardUnits.toLocaleString("en-IN")} standard ({caseTelemetry.revisedArrivalHours}h) •{" "}
              <span className="text-[#526563]">ILLUSTRATIVE GEOGRAPHY (NOT GPS)</span>
            </div>
          ) : (
            CORRIDOR_STAGES.slice(0, stage.index + 1)
              .slice(-2)
              .map((item) => {
                const isCurrent = item.index === stage.index;
                const tagColor =
                  item.tickerTag === "PORT_ALERT"
                    ? "text-[#B91C1C]"
                    : item.tickerTag === "BRIDGE_DISPATCH" || item.tickerTag === "PACK_GENERATED"
                      ? "text-[#15803D]"
                      : item.tickerTag === "RUNWAY_LOCK"
                        ? "text-[#D95D39]"
                        : "text-[#0F4C5C]";
                return (
                  <div
                    key={item.code}
                    className={`font-mono text-[11px] leading-snug tabular-nums transition-opacity duration-200 ${
                      isCurrent ? "text-[#182D30] font-medium" : "text-[#526563] opacity-75"
                    }`}
                  >
                    <span className="text-[#64748B]">{item.timestamp}</span>{" "}
                    <span className={`font-semibold ${tagColor}`}>[{item.tickerTag}]</span>{" "}
                    <span>{item.tickerMessage}</span>
                  </div>
                );
              })
          )}
        </div>
      </div>

      {/* Top-Right Compact Playback, 2D/3D & Fullscreen Controls */}
      <div className="pointer-events-auto absolute right-3 top-3 z-20 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => { setIs3D((prev) => !prev); }}
          aria-pressed={is3D}
          aria-label={is3D ? "Switch corridor map to 2D view" : "Switch corridor map to 3D view"}
          className="inline-flex items-center gap-1 rounded-[6px] border border-[#DCE3DF] bg-white/95 px-2 py-1 font-mono text-[11px] font-semibold text-[#0F4C5C] hover:bg-[#EEF3F0]"
        >
          <Box className="h-3 w-3" aria-hidden="true" />
          <span>{is3D ? "3D" : "2D"}</span>
        </button>
        {showControls && !isControlled && (
          <>
            <button
              type="button"
              onClick={() => { setPaused((p) => !p); }}
              aria-label={paused ? "Resume corridor simulation" : "Pause corridor simulation"}
              className="inline-flex items-center gap-1 rounded-[6px] border border-[#DCE3DF] bg-white/95 px-2 py-1 font-mono text-[11px] font-medium text-[#182D30] hover:bg-[#EEF3F0]"
            >
              {paused ? <Play className="h-3 w-3 text-[#0F4C5C]" /> : <Pause className="h-3 w-3 text-[#0F4C5C]" />}
              <span className="hidden sm:inline">{paused ? "Resume" : "Pause"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setInternalStage(0);
                setPaused(false);
              }}
              aria-label="Replay corridor simulation"
              className="inline-flex items-center gap-1 rounded-[6px] border border-[#DCE3DF] bg-white/95 px-2 py-1 font-mono text-[11px] font-medium text-[#182D30] hover:bg-[#EEF3F0]"
            >
              <RotateCcw className="h-3 w-3 text-[#0F4C5C]" />
            </button>
          </>
        )}
        {showControls && onOpenFullscreen && (
          <button
            type="button"
            onClick={onOpenFullscreen}
            aria-label="Expand fullscreen corridor simulation"
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#BACBC5] bg-white/95 px-2 py-1 font-mono text-[11px] font-medium text-[#0F4C5C] hover:bg-[#E1F1EB]"
          >
            <Maximize2 className="h-3 w-3" />
            <span className="hidden sm:inline">Fullscreen</span>
          </button>
        )}
      </div>

      {/* Natural MapLibre 2D/3D Base Map (falls back cleanly to vector SVG if WebGL/tiles unavailable) */}
      <MapLibreCorridorCanvas
        stageIndex={stageIndex}
        is3D={is3D}
        seaDisrupted={stage.seaRouteStatus === "disrupted" || Boolean(caseTelemetry?.isDisrupted)}
        airActive={stage.airRouteStatus === "active_rescue" || Boolean(caseTelemetry && caseTelemetry.emergencyUnits > 0)}
        airCandidate={stage.airRouteStatus === "candidate"}
        reducedMotion={reducedMotion}
        onReadyChange={setMapReady}
      />

      {/* Full-bleed Geographically Accurate Tamil Nadu Corridor SVG (fallback / reduced-motion layer) */}
      <svg
        ref={svgRef}
        viewBox="0 0 960 560"
        preserveAspectRatio={caseTelemetry || scrollProgressRef ? "xMidYMid meet" : "xMidYMid slice"}
        className={`relative z-10 h-full w-full flex-1 transition-opacity duration-300 ${
          mapReady ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
        role="img"
        aria-label="Tamil Nadu Port-to-Plant Logistics Map showing Ennore Port, Coimbatore Express Air Hub, and Chennai Assembly Plant Line B"
      >
        {/* Porcelain Base + Bay of Bengal Bathymetry */}
        <rect x="0" y="0" width="960" height="560" fill="#F8FAFC" />

        {/* Sea polygon (Bay of Bengal east of Tamil Nadu coastline) */}
        <path
          d="M 745 0 L 960 0 L 960 560 L 455 560 L 492 528 L 538 502 L 566 492 L 578 468 L 628 428 L 626 382 L 622 318 L 622 274 L 664 218 L 714 132 L 736 96 L 748 48 Z"
          fill="#EDF3F4"
        />

        {/* Maritime Exclusive / Coastal Shipping Boundary */}
        <path
          d="M 812 0 L 792 104 L 748 188 L 692 284 L 688 432 L 605 516 L 548 560"
          fill="none"
          stroke="#CBD5E1"
          strokeWidth="1"
          strokeDasharray="4 6"
        />
        <text
          x="832"
          y="330"
          fill="#64748B"
          fontSize="10"
          fontFamily="var(--font-mono), monospace"
          letterSpacing="2.5"
        >
          BAY OF BENGAL
        </text>

        {/* Industrial Coordinate Grid Lines (8pt architectural cadence) */}
        <g stroke="#E2E8F0" strokeWidth="0.75">
          {[120, 240, 360, 480].map((y) => (
            <line key={`hy-${y}`} x1="0" y1={y} x2="960" y2={y} />
          ))}
          {[160, 320, 480, 640, 800].map((x) => (
            <line key={`vx-${x}`} x1={x} y1="0" x2={x} y2="560" />
          ))}
        </g>

        {/* Lightweight Coordinate Annotations */}
        <g fill="#94A3B8" fontSize="9" fontFamily="var(--font-mono), monospace">
          <text x="12" y="116">13°00&apos;N</text>
          <text x="12" y="236">12°00&apos;N</text>
          <text x="12" y="356">11°00&apos;N</text>
          <text x="12" y="476">10°00&apos;N</text>
          <text x="164" y="548">77°00&apos;E</text>
          <text x="484" y="548">79°00&apos;E</text>
          <text x="644" y="548">80°00&apos;E</text>
        </g>

        {/* Subtle Western & Interior Elevation Contours */}
        <g fill="none" stroke="#DCE3DF" strokeWidth="1" opacity="0.85">
          <path d="M 62 180 C 120 220, 148 310, 118 420 C 96 485, 130 530, 175 560" />
          <path d="M 108 195 C 168 242, 194 335, 162 435 C 142 492, 176 532, 224 560" strokeDasharray="3 4" />
          <path d="M 272 135 C 335 168, 362 232, 336 298 C 314 352, 345 405, 392 438" strokeDasharray="2 5" />
          <path d="M 412 108 C 462 132, 488 188, 464 244" />
        </g>

        {/* Geographically Accurate Tamil Nadu Coastline & State Boundary */}
        <path
          d="M 140 0 L 112 78 L 84 156 L 68 256 L 94 342 L 154 414 L 194 494 L 260 560"
          fill="none"
          stroke="#CBD5E1"
          strokeWidth="1"
          strokeDasharray="6 4"
        />
        <path
          d="M 745 0 L 748 48 L 736 96 L 714 132 L 664 218 L 622 274 L 622 318 L 626 382 L 628 428 L 578 468 L 566 492 L 538 502 L 492 528 L 455 560"
          fill="none"
          stroke="#94A3B8"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />

        {/* Secondary Corridor Reference Cities (lightweight industrial markers) */}
        <g fill="#64748B" fontSize="9.5" fontFamily="var(--font-mono), monospace">
          <circle cx="486" cy="242" r="2.2" fill="#94A3B8" />
          <text x="494" y="245">Vellore / Hosur Corridor</text>
          <circle cx="384" cy="368" r="2.2" fill="#94A3B8" />
          <text x="392" y="371">Salem / Trichy Link</text>
        </g>

        {/* Route 1: Ennore Port -> Chennai Assembly Plant (Maritime / Surface Corridor) */}
        <g
          onMouseEnter={() => { setHoveredRouteId("sea"); }}
          onMouseLeave={() => { setHoveredRouteId(null); }}
          className="cursor-pointer"
        >
          {/* Wide invisible hit target */}
          <path d={seaRoute.pathD} fill="none" stroke="transparent" strokeWidth="18" />
          {/* Base track */}
          <path
            d={seaRoute.pathD}
            fill="none"
            stroke={seaColor}
            strokeWidth={hoveredRouteId === "sea" ? 4.5 : 3}
            strokeOpacity={0.22}
          />
          {/* Animated directional flow */}
          <path
            d={seaRoute.pathD}
            fill="none"
            stroke={seaColor}
            strokeWidth={hoveredRouteId === "sea" ? 3.8 : 2.6}
            strokeDasharray={stage.seaRouteStatus === "disrupted" ? "6 6" : "10 6"}
            className={reducedMotion ? "" : `ps-route-flow-${uid}`}
          />
          {/* Pulsing delay badge on Step 03 */}
          {stage.seaRouteStatus === "disrupted" && (
            <g transform="translate(692, 114)">
              <rect
                x="-46"
                y="-11"
                width="92"
                height="20"
                rx="4"
                fill="#FEF2F2"
                stroke="#B91C1C"
                strokeWidth="1.2"
              />
              <text
                x="0"
                y="3"
                textAnchor="middle"
                fill="#B91C1C"
                fontSize="10"
                fontWeight="700"
                fontFamily="var(--font-mono), monospace"
              >
                +72h DELAY
              </text>
            </g>
          )}
        </g>

        {/* Route 2: Coimbatore Express Air Hub -> Chennai Assembly Plant (Express Bridge Arc) */}
        <g
          onMouseEnter={() => { setHoveredRouteId("air"); }}
          onMouseLeave={() => { setHoveredRouteId(null); }}
          className="cursor-pointer"
        >
          <path d={airRoute.pathD} fill="none" stroke="transparent" strokeWidth="20" />
          <path
            ref={airPathRef}
            d={airRoute.pathD}
            fill="none"
            stroke={airColor}
            strokeWidth={stage.airRouteStatus === "active_rescue" ? 4.5 : 2}
            strokeOpacity={stage.airRouteStatus === "active_rescue" ? 0.2 : 0.14}
          />
          <path
            ref={airPathRef}
            d={airRoute.pathD}
            fill="none"
            stroke={airColor}
            strokeWidth={
              hoveredRouteId === "air"
                ? 4
                : stage.airRouteStatus === "active_rescue"
                  ? 3.2
                  : 1.8
            }
            strokeDasharray={stage.airRouteStatus === "active_rescue" ? "14 6" : "5 7"}
            className={
              reducedMotion
                ? ""
                : stage.airRouteStatus === "active_rescue"
                  ? `ps-route-flow-fast-${uid}`
                  : `ps-route-flow-${uid}`
            }
          />

          {/* Subtle route-following freight marker when active rescue or scroll-driven */}
          {scrollProgressRef ? (
            <circle ref={scrollMarkerRef} r="5.5" fill="#15803D" stroke="#FFFFFF" strokeWidth="1.8" opacity="0" />
          ) : (
            stage.airRouteStatus === "active_rescue" &&
            !reducedMotion && (
              <circle r="4.5" fill="#15803D" stroke="#FFFFFF" strokeWidth="1.5">
                <animateMotion dur="2.2s" repeatCount="indefinite" path={airRoute.pathD} />
              </circle>
            )
          )}

          {/* Express cargo callout */}
          {stage.airRouteStatus === "active_rescue" && (
            <g transform="translate(425, 224)">
              <rect
                x="-82"
                y="-12"
                width="164"
                height="22"
                rx="4"
                fill="#ECFDF5"
                stroke="#15803D"
                strokeWidth="1.2"
              />
              <text
                x="0"
                y="3"
                textAnchor="middle"
                fill="#15803D"
                fontSize="10"
                fontWeight="700"
                fontFamily="var(--font-mono), monospace"
              >
                {caseTelemetry
                  ? `${caseTelemetry.emergencyUnits.toLocaleString("en-IN")} UNITS • ${caseTelemetry.emergencyArrivalHours}h ARRIVAL`
                  : "2,334 UNITS • 100h ARRIVAL"}
              </text>
            </g>
          )}
        </g>

        {/* Logistics Hubs */}
        {CORRIDOR_HUBS.map((hub) => {
          const isActive = stage.activeHubId === hub.id;
          const isSelected = selectedHubId === hub.id;
          const isHovered = hoveredHubId === hub.id;
          const hubColor =
            hub.id === "ennore"
              ? seaColor
              : hub.id === "coimbatore"
                ? airColor
                : plantGaugeColor;

          return (
            <g
              key={hub.id}
              transform={`translate(${hub.x}, ${hub.y})`}
              role="button"
              tabIndex={0}
              aria-label={`${hub.name}: ${hub.role}`}
              onClick={() => {
                setSelectedHubId((prev) => (prev === hub.id ? null : hub.id));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedHubId((prev) => (prev === hub.id ? null : hub.id));
                }
              }}
              onMouseEnter={() => { setHoveredHubId(hub.id); }}
              onMouseLeave={() => { setHoveredHubId(null); }}
              className="cursor-pointer focus:outline-none"
            >
              {/* Concentric Radar Rings at Active Hub */}
              {(isActive || isSelected) && (
                <>
                  <circle
                    r="20"
                    fill="none"
                    stroke={hubColor}
                    strokeWidth="1.2"
                    className={reducedMotion ? "" : `ps-radar-ring-${uid}`}
                  />
                  <circle
                    r="28"
                    fill="none"
                    stroke={hubColor}
                    strokeWidth="0.9"
                    strokeOpacity="0.35"
                  />
                </>
              )}

              {/* Live Radial Inventory Runway Gauge around Chennai Assembly Plant */}
              {hub.id === "chennai" && (
                <g>
                  <circle
                    r={gaugeRadius}
                    fill="#FFFFFF"
                    fillOpacity="0.9"
                    stroke="#DCE3DF"
                    strokeWidth="3.5"
                  />
                  <circle
                    r={gaugeRadius}
                    fill="none"
                    stroke={plantGaugeColor}
                    strokeWidth="3.5"
                    strokeDasharray={gaugeCirc}
                    strokeDashoffset={gaugeDashOffset}
                    strokeLinecap="round"
                    transform="rotate(-90)"
                    style={{
                      transition:
                        "stroke-dashoffset 250ms cubic-bezier(0.16, 1, 0.3, 1), stroke 250ms cubic-bezier(0.16, 1, 0.3, 1)",
                    }}
                  />
                </g>
              )}

              {/* Hub Node Surface */}
              <circle
                r={isHovered || isSelected ? 17 : 15}
                fill="#FFFFFF"
                stroke={hubColor}
                strokeWidth={isSelected ? 2.5 : 1.8}
              />
              <HubSymbol symbol={hub.symbol} color={hubColor} />

              {/* Crisp Hub Label */}
              <g
                transform={
                  hub.id === "ennore"
                    ? "translate(24, -4)"
                    : hub.id === "coimbatore"
                      ? "translate(0, -38)"
                      : "translate(-24, 42)"
                }
              >
                <rect
                  x={hub.id === "ennore" ? 0 : -86}
                  y="-12"
                  width="172"
                  height="32"
                  rx="5"
                  fill="#FFFFFF"
                  fillOpacity="0.94"
                  stroke={isSelected ? hubColor : "#DCE3DF"}
                  strokeWidth="1"
                />
                <text
                  x={hub.id === "ennore" ? 8 : 0}
                  y="1"
                  textAnchor={hub.id === "ennore" ? "start" : "middle"}
                  fill="#182D30"
                  fontSize="10.5"
                  fontWeight="600"
                  fontFamily="var(--font-sans), sans-serif"
                >
                  {hub.name}
                </text>
                <text
                  x={hub.id === "ennore" ? 8 : 0}
                  y="14"
                  textAnchor={hub.id === "ennore" ? "start" : "middle"}
                  fill={hubColor}
                  fontSize="9.5"
                  fontWeight="600"
                  fontFamily="var(--font-mono), monospace"
                >
                  {caseTelemetry
                    ? hub.id === "chennai"
                      ? `${caseTelemetry.coverageHours}h runway`
                      : hub.id === "ennore"
                        ? `${caseTelemetry.supplierId} • ${caseTelemetry.standardUnits.toLocaleString("en-IN")} std u`
                        : `${caseTelemetry.emergencyUnits.toLocaleString("en-IN")} express u • ${caseTelemetry.emergencyArrivalHours}h`
                    : hub.id === "chennai"
                      ? `${stage.plantRunwayHours}h runway • ${stage.plantRunwayUnits.toLocaleString("en-IN")} u`
                      : hub.id === "ennore"
                        ? stage.seaRouteStatus === "disrupted"
                          ? "SUP-B • 96h → 168h (+72h)"
                          : "SUP-B • 2,666 standard u"
                        : "2,334 express u • 100h"}
                </text>
              </g>
            </g>
          );
        })}

        {/* Tasteful Map Scale & North Indicator (bottom-right above footer) */}
        <g transform="translate(830, 444)">
          <rect
            x="-4"
            y="-20"
            width="112"
            height="42"
            rx="5"
            fill="#FFFFFF"
            fillOpacity="0.88"
            stroke="#DCE3DF"
            strokeWidth="1"
          />
          <text
            x="6"
            y="-5"
            fill="#526563"
            fontSize="9"
            fontFamily="var(--font-mono), monospace"
          >
            0 — 100 km
          </text>
          <path d="M 6 6 L 6 10 L 62 10 L 62 6 M 34 7 L 34 10" fill="none" stroke="#0F4C5C" strokeWidth="1.2" />
          {/* North arrow */}
          <g transform="translate(88, 2)">
            <path d="M 0 -10 L 3 2 L 0 0 L -3 2 Z" fill="#0F4C5C" />
            <text
              x="0"
              y="12"
              textAnchor="middle"
              fill="#0F4C5C"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="var(--font-mono), monospace"
            >
              N
            </text>
          </g>
        </g>
      </svg>

      {/* Hover Tooltip (Hub or Route) */}
      {(hoveredHub || hoveredRoute) && !selectedHub && (
        <div className="pointer-events-none absolute right-3 top-14 z-20 max-w-[260px] rounded-[8px] border border-[#DCE3DF] bg-white/95 p-2.5 shadow-[0_6px_18px_rgba(15,76,92,0.1)]">
          {hoveredHub ? (
            <>
              <p className="font-mono text-[10px] font-semibold uppercase text-[#0F4C5C]">
                {hoveredHub.coords}
              </p>
              <p className="mt-0.5 text-[12px] font-semibold text-[#182D30]">{hoveredHub.name}</p>
              <p className="mt-0.5 font-mono text-[11px] text-[#526563]">
                {hoveredHub.details.allocation}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-[#D95D39]">
                {hoveredHub.details.leadTime}
              </p>
            </>
          ) : hoveredRoute ? (
            <>
              <p className="font-mono text-[10px] font-semibold uppercase text-[#0F4C5C]">
                CORRIDOR ROUTE
              </p>
              <p className="mt-0.5 text-[12px] font-semibold text-[#182D30]">{hoveredRoute.label}</p>
              <p className="mt-0.5 font-mono text-[10px] text-[#526563]">
                {hoveredRoute.origin} → {hoveredRoute.destination}
              </p>
              <p className="mt-1 font-mono text-[11px] font-semibold text-[#15803D]">
                {hoveredRoute.quantity} • {hoveredRoute.arrival}
              </p>
            </>
          ) : null}
        </div>
      )}

      {/* Click-to-Inspect Compact Hub Panel */}
      {selectedHub && (
        <div
          role="region"
          aria-label={`${selectedHub.name} details`}
          className="pointer-events-auto absolute right-3 top-14 z-30 w-[280px] rounded-[8px] border border-[#BACBC5] bg-white p-3 shadow-[0_10px_28px_rgba(24,45,48,0.14)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0F4C5C]">
                {selectedHub.coords}
              </p>
              <h3 className="text-[13px] font-semibold text-[#182D30]">{selectedHub.name}</h3>
            </div>
            <button
              type="button"
              onClick={() => { setSelectedHubId(null); }}
              aria-label="Close hub details"
              className="rounded p-0.5 text-[#526563] hover:bg-[#EEF3F0]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 text-[11px] text-[#526563]">{selectedHub.role}</p>
          <div className="mt-2 space-y-1 border-t border-[#DCE3DF] pt-2 font-mono text-[10.5px]">
            <div>
              <span className="text-[#64748B]">Ref:</span>{" "}
              <span className="text-[#182D30]">{selectedHub.details.supplierRef}</span>
            </div>
            <div>
              <span className="text-[#64748B]">Qty:</span>{" "}
              <span className="text-[#182D30]">{selectedHub.details.allocation}</span>
            </div>
            <div>
              <span className="text-[#64748B]">Timing:</span>{" "}
              <span className="text-[#D95D39]">{selectedHub.details.leadTime}</span>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-snug text-[#526563]">{selectedHub.details.note}</p>
        </div>
      )}

      {/* Executive Summary Banner on Step 05 (Homepage Hero Map) */}
      {compactFooter && stage.index === 4 && (
        <div className="pointer-events-none absolute bottom-14 left-3 z-20 rounded-[8px] border border-[#15803D]/35 bg-[#ECFDF5]/95 px-3 py-2 shadow-[0_6px_18px_rgba(21,128,61,0.12)]">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#15803D]">
            PRODUCTION CONTINUITY RESTORED • 0h DOWNTIME
          </p>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] font-semibold text-[#182D30] tabular-nums">
            <span>52 hours of downtime avoided.</span>
            <span>₹23,66,600 projected savings.</span>
            <span>2,334 emergency units.</span>
          </div>
        </div>
      )}

      {/* Interactive Stage Stepper Bar (01–05) */}
      {compactFooter && (
        <div className="pointer-events-auto relative z-20 flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3DF] bg-white/95 px-3 py-2">
          <div className="flex items-center gap-1.5" role="group" aria-label="Corridor stages">
            {CORRIDOR_STAGES.map((item) => {
              const active = item.index === stage.index;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => { handleStageClick(item.index); }}
                  aria-pressed={active}
                  className={`rounded-[5px] px-2 py-1 font-mono text-[11px] font-semibold transition-all duration-200 ${
                    active
                      ? "bg-[#0F4C5C] text-white"
                      : "border border-[#DCE3DF] bg-[#F8FAFC] text-[#526563] hover:bg-[#EEF3F0]"
                  }`}
                >
                  {item.code}
                </button>
              );
            })}
          </div>
          <span className="font-mono text-[11px] text-[#526563] tabular-nums">
            {stage.pillar} • {stage.metric}
          </span>
        </div>
      )}
    </div>
  );
}
