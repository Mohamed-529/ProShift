"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiClientError } from "@/lib/api/client";
import { clearWorkspaceCache, seedWorkspaceCache } from "@/hooks/useCaseWorkspace";
import type { PlatformRole, SessionUser } from "@/lib/api/types";

export interface RolePermissions {
  canWriteCase: boolean;
  canWriteSupplier: boolean;
  canIngestEvidence: boolean;
  canVerifyEvidence: boolean;
  canRunAnalysis: boolean;
  canApprove: boolean;
  canExecute: boolean;
  isDemoWorkspace: boolean;
}

export function getPermissionsForRole(user: SessionUser | null): RolePermissions {
  const role = user?.role;
  return {
    canWriteCase: role === "ADMIN" || role === "ANALYST" || role === "PROCUREMENT_MANAGER",
    canWriteSupplier: role === "ADMIN" || role === "ANALYST" || role === "PROCUREMENT_MANAGER",
    canIngestEvidence: role === "ANALYST" || role === "QUALITY_LEAD" || role === "PROCUREMENT_MANAGER",
    canVerifyEvidence: role === "QUALITY_LEAD",
    canRunAnalysis: role === "ANALYST" || role === "QUALITY_LEAD" || role === "PROCUREMENT_MANAGER",
    canApprove: role === "PROCUREMENT_MANAGER" || role === "QUALITY_LEAD",
    canExecute: role === "PROCUREMENT_MANAGER",
    isDemoWorkspace: Boolean(user?.orgId.startsWith("ORG-DEMO-")),
  };
}

let cachedUser: SessionUser | null | undefined = undefined;
let inFlightMe: Promise<SessionUser | null> | null = null;

function setCachedUser(u: SessionUser | null) {
  cachedUser = u;
  inFlightMe = null;
}

export function useAuthSession() {
  const [user, setUser] = useState<SessionUser | null>(cachedUser ?? null);
  const [loading, setLoading] = useState(cachedUser === undefined);
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshSession = useCallback(async (force = false) => {
    if (!force && cachedUser !== undefined) {
      setUser(cachedUser);
      setLoading(false);
      return cachedUser;
    }
    setLoading(true);
    try {
      if (!inFlightMe || force) {
        inFlightMe = api
          .getMe()
          .then((me) => {
            cachedUser = me;
            return me;
          })
          .catch((err: unknown) => {
            cachedUser = null;
            throw err;
          })
          .finally(() => {
            inFlightMe = null;
          });
      }
      const me = await inFlightMe;
      setUser(me);
      setAuthError(null);
      return me;
    } catch (err) {
      setUser(null);
      if (err instanceof ApiClientError && err.status === 401 && err.code === "SESSION_EXPIRED") {
        setAuthError("Your session expired. Sign in or start an isolated demo session.");
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (cachedUser !== undefined) {
      setUser(cachedUser);
      setLoading(false);
      return;
    }
    void refreshSession();
  }, [refreshSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    const loggedIn = await api.login(email, password);
    setCachedUser(loggedIn);
    setUser(loggedIn);
    return loggedIn;
  }, []);

  const signOut = useCallback(async () => {
    await api.logout().catch(() => undefined);
    clearWorkspaceCache();
    setCachedUser(null);
    setUser(null);
  }, []);

  const enterDemo = useCallback(
    async (opts?: { persona?: Exclude<PlatformRole, "ADMIN">; resetExisting?: boolean }) => {
      setAuthError(null);
      const demo = await api.startDemoSession(opts);
      if (demo.initialWorkspace) {
        seedWorkspaceCache(demo.caseId, demo.initialWorkspace);
      }
      const me: SessionUser = {
        userId: demo.userId,
        orgId: demo.orgId,
        role: demo.role,
        email: demo.email,
        name: demo.name,
      };
      setCachedUser(me);
      setUser(me);
      return { demo, me };
    },
    []
  );

  const switchDemoRole = useCallback(async (role: Exclude<PlatformRole, "ADMIN">) => {
    setAuthError(null);
    const switched = await api.switchDemoRole(role);
    const me: SessionUser = {
      userId: switched.userId,
      orgId: switched.orgId,
      role: switched.role,
      email: switched.email,
      name: switched.name,
    };
    setCachedUser(me);
    setUser(me);
    return me;
  }, []);

  return {
    user,
    loading,
    authError,
    permissions: getPermissionsForRole(user),
    refreshSession,
    signIn,
    signOut,
    enterDemo,
    switchDemoRole,
  };
}
