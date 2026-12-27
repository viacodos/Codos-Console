"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { clearServiceErrors, reportServiceError, type ServiceType } from "@/lib/serviceErrorState";
import { backendApiV1Base } from "@/lib/backendApiBase";

export type Profile = { picture?: string; id: string; full_name: string; email: string; country: string; contact_number: string; auth_provider: "email" | "google"; role: "user" | "admin"; account_status: "active" | "suspended"; created_at: string };
export type Service = { service_type: "skybeak" | "call_colleague"; status: "active" | "pending_billing"; plan: string; api_key_prefix: string | null; created_at: string };
export type Dashboard = { profile: Profile; role: Profile["role"]; services: Partial<Record<Service["service_type"], Service>>; onboarded_services: Service["service_type"][]; master_api_key_prefix: string | null; features: { service_type: string; name: string; href: string }[] };

const API = backendApiV1Base;
const TOKEN_KEY = "codos_access_token";
const PROFILE_KEY = "codos_profile";

function serviceForPath(path: string): ServiceType | null {
  if (path.startsWith("/skybeak") || path.startsWith("/users/me/onboard/skybeak") || path.startsWith("/users/me/service-key/skybeak")) return "skybeak";
  if (path.startsWith("/voice") || path.startsWith("/users/me/onboard/call_colleague") || path.startsWith("/users/me/service-key/call_colleague") || path.startsWith("/users/me/call-colleague-draft")) return "call_colleague";
  return null;
}

function tokenIsCurrent(value: string): boolean {
  try {
    const segment = value.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(segment.padEnd(Math.ceil(segment.length / 4) * 4, "="))) as { exp?: number };
    return typeof payload.exp === "number" && payload.exp > Date.now() / 1000;
  } catch { return false; }
}

function cachedProfile(): Profile | null {
  try {
    const value = localStorage.getItem(PROFILE_KEY);
    if (!value) return null;
    const profile = JSON.parse(value) as Profile;
    return typeof profile.id === "string" && typeof profile.email === "string" && typeof profile.full_name === "string" ? profile : null;
  } catch { return null; }
}

type AuthState = { user: Profile | null; dashboard: Dashboard | null; token: string | null; loading: boolean; isAuthenticated: boolean; authRecoveryRequired: boolean; showAuthRecovery: () => void; login: (email: string, password: string) => Promise<void>; register: (values: { full_name: string; email: string; password: string; country: string; contact_number: string }) => Promise<void>; googleSignIn: (credential: string) => Promise<void>; logout: () => void; refresh: () => Promise<void>; validateSession: () => Promise<boolean>; request: (path: string, init?: RequestInit) => Promise<Response> };
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<Profile | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [authRecoveryRequired, setAuthRecoveryRequired] = useState(false);

  const clear = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(PROFILE_KEY);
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
    setToken(null); setUser(null); setDashboard(null); setAuthRecoveryRequired(false); clearServiceErrors();
  }, []);
  const loadDashboard = useCallback(async (accessToken: string) => {
    const response = await fetch(`${API}/users/me/dashboard`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) clear();
      throw new Error(response.status === 401 || response.status === 403 ? "Session expired. Please sign in again." : "Could not load your workspace. Please retry.");
    }
    const data = await response.json() as Dashboard;
    const cached = cachedProfile();
    if (cached?.id === data.profile.id && cached.picture && !data.profile.picture) {
      data.profile.picture = cached.picture;
    }
    setDashboard(data); setUser(data.profile);
    localStorage.setItem(PROFILE_KEY, JSON.stringify(data.profile));
  }, [clear]);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      const saved = localStorage.getItem(TOKEN_KEY);
      if (!saved || !tokenIsCurrent(saved)) {
        if (saved) clear();
        setLoading(false);
        return;
      }
      setToken(saved);
      setUser(cachedProfile());
      try {
        await loadDashboard(saved);
      } catch {
        // Ignore transient hydration failures; AuthRecovery handles 401.
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [clear, loadDashboard]);
  const authenticate = async (path: string, body: object) => {
    const response = await fetch(`${API}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) {
      const detail = result.detail;
      const message = typeof detail === "string" ? detail : Array.isArray(detail) ? detail[0]?.msg : "Authentication failed";
      throw new Error(message || "Authentication failed");
    }
    localStorage.setItem(TOKEN_KEY, result.access_token);
    setToken(result.access_token);
    setUser(result.user as Profile);
    setAuthRecoveryRequired(false);
    clearServiceErrors();
    localStorage.setItem(PROFILE_KEY, JSON.stringify(result.user));
    try { await loadDashboard(result.access_token); }
    catch (error) { if (!localStorage.getItem(TOKEN_KEY)) throw error; }
  };
  const request = useCallback(async (path: string, init: RequestInit = {}) => {
    const accessToken = localStorage.getItem(TOKEN_KEY);
    const service = serviceForPath(path);
    try {
      const response = await fetch(`${API}${path}`, { ...init, headers: { ...init.headers, ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) }, cache: "no-store" });
      if (accessToken && accessToken === localStorage.getItem(TOKEN_KEY)) {
        if (response.status === 401) setAuthRecoveryRequired(true);
        else if (response.ok && path.startsWith("/users/me/")) setAuthRecoveryRequired(false);
      }
      if (service && !response.ok) reportServiceError(service);
      return response;
    } catch (error) {
      if (service) reportServiceError(service);
      throw error;
    }
  }, []);
  const validateSession = useCallback(async () => {
    const accessToken = localStorage.getItem(TOKEN_KEY);
    if (!accessToken || !tokenIsCurrent(accessToken)) { if (accessToken) clear(); return false; }
    try { await loadDashboard(accessToken); return true; } catch { return Boolean(localStorage.getItem(TOKEN_KEY) && user); }
  }, [clear, loadDashboard, user]);
  return <AuthContext.Provider value={{ user, dashboard, token, loading, isAuthenticated: Boolean(user && token && !loading), authRecoveryRequired, showAuthRecovery: () => setAuthRecoveryRequired(true), login: (email, password) => authenticate("/auth/login", { email, password }), register: values => authenticate("/auth/signup", values), googleSignIn: credential => authenticate("/auth/google", { credential }), logout: clear, refresh: async () => { const accessToken = localStorage.getItem(TOKEN_KEY); if (accessToken) await loadDashboard(accessToken); }, validateSession, request }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth requires AuthProvider");
  return context;
}
