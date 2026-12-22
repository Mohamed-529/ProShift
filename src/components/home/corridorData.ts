export interface CorridorStage {
  index: number;
  code: string;
  timeRange: string;
  pillar: string;
  caption: string;
  metric: string;
  subtext: string;
  tickerTag: string;
  tickerMessage: string;
  timestamp: string;
  seaRouteStatus: "nominal" | "disrupted" | "split_standard";
  airRouteStatus: "standby" | "candidate" | "active_rescue";
  plantRunwayHours: number;
  plantRunwayUnits: number;
  plantStatus: "monitoring" | "at_risk" | "stabilized";
  activeHubId: "ennore" | "coimbatore" | "chennai";
}

export interface CorridorHub {
  id: "ennore" | "coimbatore" | "chennai";
  name: string;
  shortLabel: string;
  role: string;
  coords: string;
  x: number;
  y: number;
  symbol: "port" | "aircraft" | "factory";
  details: {
    supplierRef: string;
    allocation: string;
    leadTime: string;
    note: string;
  };
}

export interface CorridorRoute {
  id: "sea" | "air";
  label: string;
  origin: string;
  destination: string;
  quantity: string;
  arrival: string;
  pathD: string;
  labelX: number;
  labelY: number;
}

export const CORRIDOR_HUBS: readonly CorridorHub[] = [
  {
    id: "ennore",
    name: "Ennore Port Hub",
    shortLabel: "Ennore Port",
    role: "Standard Sea-Freight Origin (SUP-B)",
    coords: "13.22°N, 80.32°E",
    x: 736,
    y: 96,
    symbol: "port",
    details: {
      supplierRef: "SUP-B • Bharat Precision Systems",
      allocation: "2,666 standard units (split) / 5,000 original",
      leadTime: "96h → 168h (+72h delay; 170h imm. / 172h rec.)",
      note: "Port congestion triggered +72h slip and automatic approval invalidation.",
    },
  },
  {
    id: "coimbatore",
    name: "Coimbatore Express Air Hub",
    shortLabel: "Coimbatore Air",
    role: "Illustrative Expedited Logistics Hub",
    coords: "11.02°N, 77.04°E",
    x: 214,
    y: 356,
    symbol: "aircraft",
    details: {
      supplierRef: "Approved Supplier Expedited Split Dispatch",
      allocation: "2,334 emergency bridge units",
      leadTime: "100h emergency arrival (within 120h runway)",
      note: "Illustrative air-freight bridge sized to avoid 52h line stoppage.",
    },
  },
  {
    id: "chennai",
    name: "Chennai Assembly Plant — Line B",
    shortLabel: "Chennai Plant",
    role: "Destination • ECU-BRK-884",
    coords: "13.01°N, 80.01°E",
    x: 628,
    y: 164,
    symbol: "factory",
    details: {
      supplierRef: "Line B Consumption: 1,000 units/day",
      allocation: "5,000 units initial inventory",
      leadTime: "120h runway • 18h safe decision cutoff",
      note: "Bridge arrival at 100h restores continuity with 0h modeled downtime.",
    },
  },
] as const;

export const CORRIDOR_ROUTES: readonly CorridorRoute[] = [
  {
    id: "sea",
    label: "Ennore Maritime Corridor",
    origin: "Ennore Port Hub (SUP-B)",
    destination: "Chennai Assembly Plant — Line B",
    quantity: "2,666 standard units (5,000 pre-split)",
    arrival: "96h → 168h (+72h delay; 172h recovery arrival)",
    pathD: "M 736 96 C 708 112, 672 138, 628 164",
    labelX: 702,
    labelY: 146,
  },
  {
    id: "air",
    label: "Coimbatore Express Air Bridge",
    origin: "Coimbatore Express Air Hub",
    destination: "Chennai Assembly Plant — Line B",
    quantity: "2,334 emergency units",
    arrival: "100h emergency arrival (0h downtime)",
    pathD: "M 214 356 C 340 256, 488 196, 628 164",
    labelX: 412,
    labelY: 224,
  },
] as const;

export const CORRIDOR_STAGES: readonly CorridorStage[] = [
  {
    index: 0,
    code: "01",
    timeRange: "00:00–00:05",
    pillar: "01 EVIDENCE INTELLIGENCE",
    caption: "Find the evidence that matters most.",
    metric: "₹6,90,000 expected decision value",
    subtext: "Supplier C's missing capacity proof outranks lower-impact checks before dispatch.",
    tickerTag: "VOI_SCAN",
    tickerMessage: "Supplier C capacity proof ranked #1 (₹6,90,000 expected value)",
    timestamp: "T+00:05",
    seaRouteStatus: "nominal",
    airRouteStatus: "candidate",
    plantRunwayHours: 120,
    plantRunwayUnits: 5000,
    plantStatus: "monitoring",
    activeHubId: "chennai",
  },
  {
    index: 1,
    code: "02",
    timeRange: "00:05–00:10",
    pillar: "02 DECISION DEADLINE",
    caption: "Know how long you can safely wait.",
    metric: "120h inventory runway · 18h safe decision cutoff",
    subtext: "Exact cutoff before the 96h verified fallback + 2h approval + 4h buffer closes.",
    tickerTag: "RUNWAY_LOCK",
    tickerMessage: "120h stock remaining (5,000 units) -> 18h safe decision cutoff active",
    timestamp: "T+00:10",
    seaRouteStatus: "nominal",
    airRouteStatus: "standby",
    plantRunwayHours: 120,
    plantRunwayUnits: 5000,
    plantStatus: "monitoring",
    activeHubId: "chennai",
  },
  {
    index: 2,
    code: "03",
    timeRange: "00:10–00:15",
    pillar: "03 SELF-INVALIDATING APPROVAL",
    caption: "When facts change, approvals reopen.",
    metric: "96h → 168h (+72h delay) · 170h imm. / 172h rec.",
    subtext: "Ennore congestion invalidates prior approval; 52h line stoppage projected without bridge.",
    tickerTag: "PORT_ALERT",
    tickerMessage: "Ennore Port delay detected (96h -> 168h, +72h). Approval INVALIDATED",
    timestamp: "T+00:15",
    seaRouteStatus: "disrupted",
    airRouteStatus: "standby",
    plantRunwayHours: 68,
    plantRunwayUnits: 2833,
    plantStatus: "at_risk",
    activeHubId: "ennore",
  },
  {
    index: 3,
    code: "04",
    timeRange: "00:15–00:20",
    pillar: "04 RESCUE PLANNER",
    caption: "Expedite only what production needs.",
    metric: "2,334 emergency (100h) + 2,666 standard (172h)",
    subtext: "Express air bridge covers the 52h exposure gap without air-freighting all 5,000 units.",
    tickerTag: "BRIDGE_DISPATCH",
    tickerMessage: "Express arc active: 2,334 units arriving at 100h (0h downtime)",
    timestamp: "T+00:20",
    seaRouteStatus: "split_standard",
    airRouteStatus: "active_rescue",
    plantRunwayHours: 120,
    plantRunwayUnits: 5000,
    plantStatus: "stabilized",
    activeHubId: "coimbatore",
  },
  {
    index: 4,
    code: "05",
    timeRange: "00:20–00:25",
    pillar: "05 VERIFIED RECOVERY PACK",
    caption: "Every decision backed by evidence.",
    metric: "52h downtime avoided · ₹23,66,600 projected savings · 2,334 emergency units",
    subtext: "Illustrative simulation • Split PO draft, dispatch draft & SHA-256 audit receipt generated.",
    tickerTag: "PACK_GENERATED",
    tickerMessage: "Split PO + SHA-256 Audit Receipt generated (₹23,66,600 projected savings)",
    timestamp: "T+00:25",
    seaRouteStatus: "split_standard",
    airRouteStatus: "active_rescue",
    plantRunwayHours: 120,
    plantRunwayUnits: 5000,
    plantStatus: "stabilized",
    activeHubId: "chennai",
  },
] as const;
