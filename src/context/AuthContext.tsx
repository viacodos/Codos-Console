"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { clearServiceErrors, reportServiceError, type ServiceType } from "@/lib/serviceErrorState";
import { backendApiV1Base } from "@/lib/backendApiBase";
import {
  ACCESS_TOKEN_KEY,
  hasActiveSession,
  setActiveSession,
  subscribeSessionExpired,
} from "@/lib/sessionEvents";

export type Profile = { picture?: string; id: string; full_name: string; email: string; country: string; contact_number: string; auth_provider: "email" | "google"; role: "user" | "admin"; account_status: "active" | "suspended"; created_at: string };
export type Service = { service_type: "skybeak" | "call_colleague"; status: "active" | "pending_billing"; plan: string; api_key_prefix: string | null; created_at: string };
export type Dashboard = { profile: Profile; role: Profile["role"]; services: Partial<Record<Service["service_type"], Service>>; onboarded_services: Service["service_type"][]; master_api_key_prefix: string | null; session_expires_at?: number | null; features: { service_type: string; name: string; href: string }[] };

const API = backendApiV1Base;
const TOKEN_KEY = ACCESS_TOKEN_KEY;
const PROFILE_KEY = "codos_profile";
const LOGOUT_SIGNAL_KEY = "codos_logout_at";
const MAX_TIMEOUT_MS = 2_147_483_647;

function serviceForPath(path: string): ServiceType | null {
  if (path.startsWith("/skybeak") || path.startsWith("/users/me/onboard/skybeak") || path.startsWith("/users/me/service-key/skybeak")) return "skybeak";
  if (path.startsWith("/voice") || path.startsWith("/users/me/onboard/call_colleague") || path.startsWith("/users/me/service-key/call_colleague") || path.startsWith("/users/me/call-colleague-draft")) return "call_colleague";
  return null;
}

function cachedProfile(): Profile | null {
  try {
    const value = localStorage.getItem(PROFILE_KEY);
    if (!value) return null;
    const profile = JSON.parse(value) as Profile;
    return typeof profile.id === "string" && typeof profile.email === "string" && typeof profile.full_name === "string" ? profile : null;
  } catch { return null; }
}

function clearStoredSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(PROFILE_KEY);
  } catch {
    // Ignore storage errors.
  }
  try {
    const removeKeys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith("codos_analytics_state_v1:")) removeKeys.push(key);
    }
    removeKeys.forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // Ignore storage errors.
  }
}

type AuthState = {
  user: Profile | null;
  dashboard: Dashboard | null;
  loading: boolean;
  isAuthenticated: boolean;
  authRecoveryRequired: boolean;
  sessionExpired: boolean;
  sessionExpiredEmail: string | null;
  showAuthRecovery: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (values: { full_name: string; email: string; password: string; country: string; contact_number: string }) => Promise<void>;
  googleSignIn: (credential: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  validateSession: () => Promise<boolean>;
  request: (path: string, init?: RequestInit) => Promise<Response>;
};
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionExpiresAtMs, setSessionExpiresAtMs] = useState<number | null>(null);
  const [user, setUser] = useState<Profile | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [authRecoveryRequired, setAuthRecoveryRequired] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionExpiredEmail, setSessionExpiredEmail] = useState<string | null>(null);

  const clear = useCallback(() => {
    clearStoredSession();
    setActiveSession(false);
    setAuthenticated(false);
    setSessionExpiresAtMs(null);
    setUser(null);
    setDashboard(null);
    setSessionExpired(false);
    setSessionExpiredEmail(null);
    setAuthRecoveryRequired(false);
    clearServiceErrors();
  }, []);

  const expireSession = useCallback(() => {
    const rememberedEmail = cachedProfile()?.email || "";
    clearStoredSession();
    setActiveSession(false);
    setAuthenticated(false);
    setSessionExpiresAtMs(null);
    setUser(null);
    setDashboard(null);
    setSessionExpired(true);
    setAuthRecoveryRequired(true);
    if (rememberedEmail) setSessionExpiredEmail(rememberedEmail);
    clearServiceErrors();
  }, []);

  const applyDashboard = useCallback((data: Dashboard, expiresAtSeconds?: number | null) => {
    const cached = cachedProfile();
    if (cached?.id === data.profile.id && cached.picture && !data.profile.picture) {
      data.profile.picture = cached.picture;
    }
    setDashboard(data);
    setUser(data.profile);
    setAuthenticated(true);
    setActiveSession(true);
    const resolvedExp =
      typeof expiresAtSeconds === "number"
        ? expiresAtSeconds
        : typeof data.session_expires_at === "number"
          ? data.session_expires_at
          : null;
    if (resolvedExp !== null) {
      setSessionExpiresAtMs(resolvedExp * 1000);
    }
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(data.profile));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    const response = await fetch(`${API}/users/me/dashboard`, { credentials: "include", cache: "no-store" });
    if (!response.ok) {
      if (response.status === 401) {
        expireSession();
        throw new Error("Session expired. Please sign in again.");
      }
      if (response.status === 403) {
        clear();
        throw new Error("Access denied. Please sign in again.");
      }
      throw new Error("Could not load your workspace. Please retry.");
    }
    const data = await response.json() as Dashboard;
    applyDashboard(data);
  }, [applyDashboard, clear, expireSession]);

  useEffect(() => {
    let active = true;
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Ignore storage errors.
    }
    void (async () => {
      try {
        const response = await fetch(`${API}/auth/session`, {
          credentials: "include",
          cache: "no-store",
        });
        if (!active) return;
        if (response.ok) {
          const data = await response.json() as {
            authenticated?: boolean;
            expired?: boolean;
            session_expires_at?: number | null;
            dashboard?: Dashboard | null;
          };
          if (data.authenticated && data.dashboard) {
            applyDashboard(data.dashboard, data.session_expires_at ?? null);
          } else if (data.expired) {
            expireSession();
          } else {
            clear();
          }
        }
      } catch {
        // Ignore transient hydration failures.
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [applyDashboard, clear, expireSession]);

  // Listen for 401 session-expiry notifications emitted by serviceFetch (SkyBeak & Call Colleague).
  useEffect(() => subscribeSessionExpired(() => expireSession()), [expireSession]);

  const isAuthenticated = Boolean(user && authenticated && !loading && !sessionExpired && !authRecoveryRequired);

  useEffect(() => {
    setActiveSession(isAuthenticated);
  }, [isAuthenticated]);

  // Proactively expire the session when the server-reported expiry is reached or when the user returns to the tab.
  useEffect(() => {
    if (!authenticated || sessionExpiresAtMs === null) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const checkExpiry = () => {
      const remaining = sessionExpiresAtMs - Date.now();
      if (remaining <= 0) {
        expireSession();
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(checkExpiry, Math.min(remaining, MAX_TIMEOUT_MS));
    };

    const onVisibility = () => {
      if (!document.hidden) checkExpiry();
    };

    checkExpiry();
    window.addEventListener("focus", checkExpiry);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", checkExpiry);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [authenticated, sessionExpiresAtMs, expireSession]);

  // Sync sign-out across browser tabs.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === LOGOUT_SIGNAL_KEY && event.newValue) {
        clear();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [clear]);

  const authenticate = async (path: string, body: object) => {
    const response = await fetch(`${API}${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) {
      const detail = result.detail;
      const message = typeof detail === "string" ? detail : Array.isArray(detail) ? detail[0]?.msg : "Authentication failed";
      throw new Error(message || "Authentication failed");
    }
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.setItem(PROFILE_KEY, JSON.stringify(result.user));
    } catch {
      // Ignore storage errors.
    }
    setUser(result.user as Profile);
    setAuthenticated(true);
    setActiveSession(true);
    setSessionExpiresAtMs(
      typeof result.session_expires_at === "number" ? result.session_expires_at * 1000 : null
    );
    setSessionExpired(false);
    setSessionExpiredEmail(null);
    setAuthRecoveryRequired(false);
    clearServiceErrors();
    try { await loadDashboard(); }
    catch (error) { if (!hasActiveSession()) throw error; }
  };

  const logout = useCallback(async () => {
    try {
      await fetch(`${API}/auth/logout`, {
        method: "POST",
        credentials: "include",
        keepalive: true,
        cache: "no-store",
      });
    } catch {
      // Always clear local UI state even if the network request fails.
    }
    clear();
    try {
      localStorage.setItem(LOGOUT_SIGNAL_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors.
    }
  }, [clear]);

  const request = useCallback(async (path: string, init: RequestInit = {}) => {
    const service = serviceForPath(path);
    try {
      const response = await fetch(`${API}${path}`, {
        ...init,
        credentials: "include",
        cache: "no-store",
      });
      if (
        response.status === 401 &&
        hasActiveSession() &&
        !path.startsWith("/admin/") &&
        !path.startsWith("/auth/")
      ) {
        expireSession();
        return response;
      }
      if (response.ok && path.startsWith("/users/me/")) setAuthRecoveryRequired(false);
      if (service && !response.ok) reportServiceError(service);
      return response;
    } catch (error) {
      if (service) reportServiceError(service);
      throw error;
    }
  }, [expireSession]);

  const validateSession = useCallback(async () => {
    try {
      await loadDashboard();
      return true;
    } catch {
      return false;
    }
  }, [loadDashboard]);

  return (
    <AuthContext.Provider
      value={{
        user,
        dashboard,
        loading,
        isAuthenticated,
        authRecoveryRequired,
        sessionExpired,
        sessionExpiredEmail,
        showAuthRecovery: () => expireSession(),
        login: (email, password) => authenticate("/auth/login", { email, password }),
        register: values => authenticate("/auth/signup", values),
        googleSignIn: credential => authenticate("/auth/google", { credential }),
        logout,
        refresh: async () => { if (hasActiveSession()) await loadDashboard(); },
        validateSession,
        request,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth requires AuthProvider");
  return context;
}
