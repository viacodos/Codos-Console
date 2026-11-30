"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type Profile = { id: string; full_name: string; email: string; country: string; contact_number: string; auth_provider: "email" | "google"; role: "user" | "admin"; account_status: "active" | "suspended"; created_at: string };
export type Service = { service_type: "skybeak" | "call_colleague"; status: "active" | "pending_payment"; plan: string; api_key_prefix: string | null; created_at: string };
export type Dashboard = { profile: Profile; role: Profile["role"]; services: Partial<Record<Service["service_type"], Service>>; onboarded_services: Service["service_type"][]; master_api_key_prefix: string | null; features: { service_type: string; name: string; href: string }[] };

const API = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8010/api/v1";
const TOKEN_KEY = "codos_access_token";

type AuthState = { user: Profile | null; dashboard: Dashboard | null; token: string | null; loading: boolean; login: (email: string, password: string) => Promise<void>; register: (values: { full_name: string; email: string; password: string; country: string; contact_number: string }) => Promise<void>; logout: () => void; refresh: () => Promise<void>; request: (path: string, init?: RequestInit) => Promise<Response> };
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<Profile | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);

  const clear = useCallback(() => { localStorage.removeItem(TOKEN_KEY); setToken(null); setUser(null); setDashboard(null); }, []);
  const loadDashboard = useCallback(async (accessToken: string) => {
    const response = await fetch(`${API}/users/me/dashboard`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
    if (!response.ok) { clear(); throw new Error("Session expired. Please sign in again."); }
    const data = await response.json() as Dashboard;
    setDashboard(data); setUser(data.profile);
  }, [clear]);
  useEffect(() => {
    const saved = localStorage.getItem(TOKEN_KEY);
    if (!saved) { setLoading(false); return; }
    setToken(saved);
    loadDashboard(saved).catch(() => undefined).finally(() => setLoading(false));
  }, [loadDashboard]);
  const authenticate = async (path: string, body: object) => {
    const response = await fetch(`${API}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || "Authentication failed");
    localStorage.setItem(TOKEN_KEY, result.access_token);
    setToken(result.access_token);
    await loadDashboard(result.access_token);
  };
  const request = useCallback((path: string, init: RequestInit = {}) => {
    return fetch(`${API}${path}`, { ...init, headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, cache: "no-store" });
  }, [token]);
  return <AuthContext.Provider value={{ user, dashboard, token, loading, login: (email, password) => authenticate("/auth/login", { email, password }), register: values => authenticate("/auth/register", values), logout: clear, refresh: async () => { if (token) await loadDashboard(token); }, request }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth requires AuthProvider");
  return context;
}
