"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  FileCheck2,
  FileSearch,
  GitBranch,
  History,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { api } from "@/lib/api/client";
import type { CaseDocument, PlatformRole, SessionUser, StoredEvidence } from "@/lib/api/types";
import type { RolePermissions } from "@/hooks/useAuthSession";
import { CreateCaseModal } from "@/components/demo/CaseAndSupplierModals";
import { FivePillarRail, type ScreenKey } from "@/components/layout/FivePillarRail";
import { GuidedIncidentBar } from "@/components/layout/GuidedIncidentBar";
import { StatusBadge } from "@/components/ui/StatusBadge";

const ROLE_LABELS: Record<PlatformRole, string> = {
  ANALYST: "Supply Analyst",
  PROCUREMENT_MANAGER: "Procurement Manager",
  QUALITY_LEAD: "Quality Lead",
  AUDITOR: "Auditor (Read-Only)",
  ADMIN: "Workspace Admin",
};

function inferScreenFromPath(pathname: string): ScreenKey {
  if (pathname.endsWith("/evidence-priority")) return "evidence-priority";
  if (pathname.endsWith("/approval")) return "approval";
  if (pathname.endsWith("/review-hold")) return "review-hold";
  if (pathname.endsWith("/reopening")) return "reopening";
  if (pathname.endsWith("/impact-audit")) return "impact-audit";
  if (pathname.endsWith("/recovery-pack")) return "recovery-pack";
  return "desk";
}

export function AppShell({
  user,
  permissions,
  caseDoc,
  evidence = [],
  readyStatus,
  simElapsedHours,
  isRefreshing = false,
  onSwitchRole,
  onResetDemo,
  onSignOut,
  children,
}: {
  user: SessionUser;
  permissions: RolePermissions;
  caseDoc: CaseDocument | null;
  evidence?: StoredEvidence[];
  readyStatus: { mongoConnected: boolean; geminiConfigured: boolean } | null;
  simElapsedHours?: number;
  isRefreshing?: boolean;
  onSwitchRole: (role: Exclude<PlatformRole, "ADMIN">) => Promise<unknown>;
  onResetDemo: () => Promise<unknown>;
  onSignOut: () => Promise<unknown>;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hiddenTab, setHiddenTab] = useState(false);
  const [casesList, setCasesList] = useState<CaseDocument[]>([]);
  const [showCreateCase, setShowCreateCase] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);

  // MongoDB Atlas-style adaptive desktop sidebar state
  const [pinned, setPinned] = useState(false);
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const hoverTimerRef = useRef<number | null>(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  const activeCaseId = caseDoc?.caseId ?? "CASE-ECU-BRK-884";
  const currentScreen = inferScreenFromPath(pathname);
  const isDesktopExpanded = pinned || hoverExpanded || focusWithin;

  useEffect(() => {
    try {
      setPinned(window.localStorage.getItem("ps_sidebar_pinned") === "true");
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const onVis = () => { setHiddenTab(document.visibilityState === "hidden"); };
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); };
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        mobileMenuBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); };
  }, [mobileOpen]);

  const casesOrgRef = useRef<string>("");
  const casesListRef = useRef<CaseDocument[]>([]);

  useEffect(() => {
    casesListRef.current = casesList;
  }, [casesList]);

  useEffect(() => {
    if (
      casesOrgRef.current === user.orgId &&
      casesListRef.current.some((c) => c.caseId === activeCaseId)
    ) {
      return;
    }
    casesOrgRef.current = user.orgId;
    api
      .listCases()
      .then((res) => { setCasesList(res.items); })
      .catch(() => undefined);
  }, [activeCaseId, user.orgId]);

  const prefetchedCaseRef = useRef<string>("");

  useEffect(() => {
    if (!activeCaseId || prefetchedCaseRef.current === activeCaseId) return;
    prefetchedCaseRef.current = activeCaseId;
    const routes = [
      `/cases/${activeCaseId}`,
      `/cases/${activeCaseId}/evidence-priority`,
      `/cases/${activeCaseId}/approval`,
      `/cases/${activeCaseId}/review-hold`,
      `/cases/${activeCaseId}/reopening`,
      `/cases/${activeCaseId}/impact-audit`,
      `/cases/${activeCaseId}/recovery-pack`,
    ];
    const runPrefetch = () => {
      for (const href of routes) {
        router.prefetch(href);
      }
    };
    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      const id = window.requestIdleCallback(runPrefetch, { timeout: 300 });
      return () => { window.cancelIdleCallback(id); };
    }
    const timer = setTimeout(runPrefetch, 100);
    return () => { clearTimeout(timer); };
  }, [activeCaseId, router]);

  const togglePin = () => {
    const next = !pinned;
    setPinned(next);
    try {
      window.localStorage.setItem("ps_sidebar_pinned", String(next));
    } catch {
      // ignore
    }
  };

  const handleSidebarPointerEnter = () => {
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      setHoverExpanded(true);
    }, 80);
  };

  const handleSidebarPointerLeave = () => {
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      setHoverExpanded(false);
    }, 120);
  };

  const navItems = [
    { href: `/cases/${activeCaseId}`, label: "Recovery Desk", step: "01", icon: LayoutDashboard },
    { href: `/cases/${activeCaseId}/evidence-priority`, label: "Evidence Priority", step: "02", icon: FileSearch },
    { href: `/cases/${activeCaseId}/approval`, label: "Approval & Graph", step: "03", icon: GitBranch },
    { href: `/cases/${activeCaseId}/review-hold`, label: "Email & Review Hold", step: "04", icon: Inbox },
    { href: `/cases/${activeCaseId}/reopening`, label: "Approval Reopening", step: "05", icon: ShieldAlert },
    { href: `/cases/${activeCaseId}/impact-audit`, label: "Impact & Audit", step: "06", icon: History },
    { href: `/cases/${activeCaseId}/recovery-pack`, label: "Recovery Pack", step: "07", icon: FileCheck2 },
  ];

  const renderSidebarContent = (expanded: boolean, isMobile = false) => (
    <div className="flex h-full flex-col justify-between bg-nav-surface p-3">
      <div>
        <div className="flex items-center justify-between border-b border-outline pb-3">
          <Link
            href="/"
            title="ProofShift Home"
            className="flex min-w-0 items-center gap-2.5 text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-primary font-mono text-[13px] font-semibold text-on-primary">
              PS
            </span>
            {expanded && (
              <div className="min-w-0">
                <span className="block truncate text-[14px] font-semibold leading-4">ProofShift</span>
                <span className="block truncate text-[11px] text-surface-muted">Recovery Engine</span>
              </div>
            )}
          </Link>
          {isMobile ? (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                mobileMenuBtnRef.current?.focus();
              }}
              aria-label="Close navigation"
              className="rounded p-1 text-surface-secondary"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            expanded && (
              <button
                type="button"
                onClick={togglePin}
                aria-label={pinned ? "Unpin sidebar" : "Pin sidebar open"}
                title={pinned ? "Unpin sidebar" : "Pin sidebar open"}
                className="rounded p-1 text-surface-muted hover:bg-surface-raised hover:text-on-surface"
              >
                {pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
              </button>
            )
          )}
        </div>

        <div className="mt-5">
          <p className={`px-2 text-[11px] font-semibold uppercase tracking-wider text-surface-muted transition-opacity duration-150 ${expanded ? "opacity-100" : "opacity-0"}`}>
            Workflow Screens
          </p>
          <nav aria-label="Recovery workflow" className="mt-2 space-y-1">
            {navItems.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch
                  aria-label={item.label}
                  title={`${item.step} ${item.label}`}
                  onClick={() => {
                    if (isMobile) setMobileOpen(false);
                  }}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex items-center justify-between rounded-[6px] px-3 py-2 text-[13px] transition-colors duration-150 ${
                    active
                      ? "bg-primary-container font-medium text-on-primary-container"
                      : "text-surface-secondary hover:bg-surface-raised hover:text-on-surface"
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r bg-primary"
                    />
                  )}
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? "text-primary" : "text-surface-muted"}`}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    {expanded && <span className="truncate">{item.label}</span>}
                  </span>
                  {expanded && <span className="font-mono text-[11px] text-surface-muted">{item.step}</span>}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Case Switcher — positioned below nav so expanding never shifts nav items vertically */}
        {expanded && (
          <div className="mt-5 border-t border-outline pt-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-surface-muted">
                Active Case
              </span>
              {permissions.canWriteCase && (
                <button
                  type="button"
                  onClick={() => { setShowCreateCase(true); }}
                  className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-container"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>New</span>
                </button>
              )}
            </div>
            <select
              aria-label="Select recovery case"
              value={activeCaseId}
              onChange={(e) => {
                setMobileOpen(false);
                router.push(`/cases/${e.target.value}`);
              }}
              className="mt-1.5 w-full rounded-[6px] border border-outline bg-surface px-2.5 py-1.5 font-mono text-[12px] text-on-surface focus:border-primary focus:outline-none"
            >
              {casesList.length === 0 ? (
                <option value={activeCaseId}>{activeCaseId}</option>
              ) : (
                casesList.map((c) => (
                  <option key={c.caseId} value={c.caseId}>
                    {c.caseId}
                  </option>
                ))
              )}
            </select>
          </div>
        )}
      </div>

      {/* Bottom Connection & Role Summary */}
      <div className="space-y-2 border-t border-outline pt-3 text-[12px]">
        <div
          className={`flex items-center text-surface-secondary ${
            expanded ? "justify-between" : "justify-center"
          }`}
          title={`MongoDB: ${readyStatus?.mongoConnected ? "Connected" : "Checking"}`}
        >
          <span className="flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
            {expanded && <span>MongoDB</span>}
          </span>
          {expanded && (
            <span className="font-mono text-[11px]">
              {readyStatus?.mongoConnected ? "Connected" : "Checking"}
            </span>
          )}
        </div>
        {expanded && (
          <>
            <div className="flex items-center justify-between text-surface-secondary">
              <span>Gemini AI</span>
              <span className="font-mono text-[11px]">
                {readyStatus?.geminiConfigured ? "Configured" : "Offline"}
              </span>
            </div>
            <div className="rounded-[6px] border border-outline bg-surface p-2">
              <p className="truncate font-medium text-on-surface">{user.name}</p>
              <p className="truncate text-[11px] text-surface-muted">{ROLE_LABELS[user.role]}</p>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className={`flex min-h-screen bg-canvas ${hiddenTab ? "ps-paused-anim" : ""}`}>
      {/* Desktop Adaptive Left Rail — fixed 68px footprint, overlay expansion on hover/focus/pin */}
      <div
        className={`relative hidden shrink-0 transition-[width] duration-200 ease-[var(--ps-ease)] lg:block ${
          pinned ? "w-[244px]" : "w-[68px]"
        }`}
      >
        <aside
          aria-label="Primary sidebar"
          onPointerEnter={handleSidebarPointerEnter}
          onPointerLeave={handleSidebarPointerLeave}
          onFocus={() => { setFocusWithin(true); }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              setFocusWithin(false);
            }
          }}
          className={`fixed bottom-0 left-0 top-0 z-40 border-r border-outline bg-nav-surface transition-[width,box-shadow] duration-200 ease-[var(--ps-ease)] ${
            isDesktopExpanded ? "w-[244px] shadow-[0_8px_24px_rgba(24,45,48,0.08)]" : "w-[68px]"
          }`}
        >
          {renderSidebarContent(isDesktopExpanded, false)}
        </aside>
      </div>

      {/* Mobile Drawer Rail */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[260px] border-r border-outline bg-nav-surface shadow-xl">
            {renderSidebarContent(true, true)}
          </div>
          <div
            className="flex-1 bg-on-surface/20"
            onClick={() => {
              setMobileOpen(false);
              mobileMenuBtnRef.current?.focus();
            }}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Context Bar (60px) */}
        <header className="sticky top-0 z-30 flex min-h-[60px] flex-wrap items-center justify-between gap-3 border-b border-outline bg-nav-surface px-4 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              ref={mobileMenuBtnRef}
              type="button"
              onClick={() => { setMobileOpen(true); }}
              aria-label="Open navigation menu"
              className="rounded-[6px] border border-outline bg-surface p-1.5 text-on-surface lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-surface-secondary">
                <span className="truncate font-medium text-on-surface">
                  {permissions.isDemoWorkspace ? "Chennai Automotive Plant" : user.orgId}
                </span>
                <span aria-hidden="true">/</span>
                <span className="font-mono font-medium text-primary tabular-nums">{activeCaseId}</span>
                {caseDoc && <StatusBadge label={caseDoc.state} />}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {caseDoc?.inventory.isSyntheticAssumption ? (
              <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-outline bg-surface-raised px-2 py-1 font-mono text-[11px] text-surface-secondary tabular-nums">
                Sim T+{simElapsedHours ?? 0}h
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-outline bg-surface px-2 py-1 font-mono text-[11px] text-surface-secondary">
                Live Clock
              </span>
            )}

            {permissions.isDemoWorkspace && (
              <div className="flex items-center gap-1.5">
                <label htmlFor="demo-role-select" className="sr-only">
                  Simulated role handoff
                </label>
                <select
                  id="demo-role-select"
                  value={user.role}
                  disabled={switchingRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as Exclude<PlatformRole, "ADMIN">;
                    setSwitchingRole(true);
                    void onSwitchRole(nextRole).finally(() => {
                      setSwitchingRole(false);
                    });
                  }}
                  className="rounded-[6px] border border-outline-strong bg-surface px-2.5 py-1 text-[12px] font-medium text-on-surface focus:border-primary focus:outline-none"
                >
                  <option value="ANALYST">Role: Analyst</option>
                  <option value="QUALITY_LEAD">Role: Quality Lead</option>
                  <option value="PROCUREMENT_MANAGER">Role: Procurement Manager</option>
                  <option value="AUDITOR">Role: Auditor (Read-Only)</option>
                </select>
                <button
                  type="button"
                  title="Reset isolated demo workspace"
                  onClick={() => void onResetDemo()}
                  className="inline-flex items-center gap-1 rounded-[6px] border border-outline-strong bg-surface px-2.5 py-1 text-[12px] font-medium text-on-surface hover:bg-surface-raised"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Reset Demo</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1 rounded-[6px] border border-outline bg-surface px-2.5 py-1 text-[12px] font-medium text-surface-secondary hover:bg-surface-raised hover:text-on-surface"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        {/* Persistent Five-Pillar Visual Identity Rail */}
        <FivePillarRail
          caseId={activeCaseId}
          screen={currentScreen}
          caseDoc={caseDoc}
          evidence={evidence}
        />

        <main
          id="main-content"
          className={`mx-auto w-full min-w-0 max-w-[1360px] flex-1 overflow-x-hidden p-4 transition-opacity duration-150 sm:p-6 lg:p-8 ${
            isRefreshing ? "opacity-70" : "opacity-100"
          }`}
        >
          {caseDoc && (
            <GuidedIncidentBar
              caseDoc={caseDoc}
              currentRole={user.role}
              onSwitchRole={permissions.isDemoWorkspace ? (r) => onSwitchRole(r as Exclude<PlatformRole, "ADMIN">) : undefined}
              onRestartDemo={permissions.isDemoWorkspace ? onResetDemo : undefined}
            />
          )}
          {children}
        </main>
      </div>

      <CreateCaseModal
        open={showCreateCase}
        onClose={() => { setShowCreateCase(false); }}
        onCreated={(newId) => { router.push(`/cases/${newId}`); }}
      />
    </div>
  );
}
