"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter, useSelectedLayoutSegment } from "next/navigation";
import Link from "next/link";
import { ViaCodosLogo } from "@/components/ViaCodosLogo";
import {
  ShieldCheck,
  LogOut,
  Sun,
  Moon,
  LayoutDashboard,
  Users,
  CreditCard,
  ChartColumn,
  Layers,
  Activity,
  Settings,
} from "lucide-react";
import { api, type Staff } from "./adminApi";
import { AdminShellSkeleton } from "./AdminSkeletons";
import { groups, canView } from "./[[...section]]/navigation";
import "./[[...section]]/operations.css";

type SessionContextValue = {
  staff: Staff | undefined;
  refreshSession: () => Promise<Staff>;
  clearSession: () => void;
};

const SessionContext = createContext<SessionContextValue>({
  staff: undefined,
  refreshSession: async () => {
    throw new Error("AdminShell session context is unavailable.");
  },
  clearSession: () => undefined,
});

export const useAdminStaff = () => useContext(SessionContext).staff;
export const useAdminSession = () => useContext(SessionContext);

const icons = {
  Dashboard: LayoutDashboard,
  Customers: Users,
  "Payments & Top-ups": CreditCard,
  Finance: ChartColumn,
  Services: Layers,
  Infrastructure: Activity,
  Settings,
};

export default function AdminShell({
  root,
  children,
}: {
  root: string;
  children: ReactNode;
}) {
  const section = useSelectedLayoutSegment() || "overview";
  const login = section === "login";
  const router = useRouter();
  const [staff, setStaff] = useState<Staff | undefined>(undefined);
  const [error, setError] = useState("");

  const refreshSession = useCallback(async () => {
    const value = (await api("session")) as Staff;
    setStaff(value);
    setError("");
    return value;
  }, []);

  const clearSession = useCallback(() => {
    setStaff(undefined);
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setStaff(undefined);
      router.replace(root + "/login");
    };
    window.addEventListener("ops-session-expired", onExpired);
    return () => {
      window.removeEventListener("ops-session-expired", onExpired);
    };
  }, [root, router]);

  useEffect(() => {
    if (login || staff) return;
    let active = true;
    api("session")
      .then((value) => {
        if (active) setStaff(value as Staff);
      })
      .catch(() => {
        if (active) {
          setStaff(undefined);
          router.replace(root + "/login");
        }
      });
    return () => {
      active = false;
    };
  }, [login, staff, root, router]);

  const contextValue = useMemo<SessionContextValue>(
    () => ({ staff, refreshSession, clearSession }),
    [staff, refreshSession, clearSession]
  );

  const bar = (
    <header className="ops-bar">
      <ViaCodosLogo size="sm" />
      <div className="ops-tools">
        <span className="ops-role">
          <ShieldCheck size={15} /> {staff?.permission || "Admin"}
        </span>
        <button
          type="button"
          className="ops-theme codos-cta-btn"
          aria-label="Toggle light or dark theme"
          onClick={() => {
            const next =
              document.documentElement.dataset.theme === "light"
                ? "dark"
                : "light";
            document.documentElement.dataset.theme = next;
            localStorage.setItem("codos-theme", next);
          }}
        >
          <Sun size={16} className="ops-sun" />
          <Moon size={16} className="ops-moon" />
        </button>
        {staff && !login && (
          <button
            type="button"
            className="ops-exit"
            aria-label="Sign out"
            onClick={async () => {
              try {
                await api("session", "DELETE", undefined, staff.csrf);
                setStaff(undefined);
                window.location.replace(root + "/login");
              } catch {
                setError("Sign out failed. Please try again.");
              }
            }}
          >
            <LogOut size={15} />
            <span>Sign out</span>
          </button>
        )}
      </div>
    </header>
  );

  if (login) {
    return (
      <SessionContext.Provider value={contextValue}>
        <main className="ops antialiased">
          {bar}
          {children}
        </main>
      </SessionContext.Provider>
    );
  }

  if (!staff) {
    return (
      <SessionContext.Provider value={contextValue}>
        <main className="ops antialiased">
          {bar}
          <AdminShellSkeleton label="Checking access…" />
          {children}
        </main>
      </SessionContext.Provider>
    );
  }

  const visible = groups
    .map((group) => ({
      name: group.name,
      tabs: Object.entries(group.tabs).filter(([id]) =>
        canView(id, staff.permission)
      ),
    }))
    .filter((group) => group.tabs.length);

  const current = visible.find((group) =>
    group.tabs.some(([id]) => section === id)
  );
  const SectionIcon = current ? icons[current.name] : ShieldCheck;
  const href = (id: string) => (id === "overview" ? root : root + "/" + id);

  return (
    <SessionContext.Provider value={contextValue}>
      <main className="ops antialiased">
        {bar}
        <div className="ops-shell">
          <aside>
            <small>Administration</small>
            <nav aria-label="Admin sections">
              {visible.map((group) => {
                const Icon = icons[group.name];
                return (
                  <Link
                    key={group.name}
                    href={href(group.tabs[0][0])}
                    aria-current={current === group ? "location" : undefined}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {group.name}
                  </Link>
                );
              })}
            </nav>
          </aside>
          <article>
            {error && <p role="alert">{error}</p>}
            {current ? (
              <>
                <div className="ops-title">
                  <SectionIcon size={22} />
                  <div>
                    <h1>{current.name}</h1>
                    <small>{staff.email}</small>
                  </div>
                </div>
                {(current.tabs.length > 1 || section === "audit-logs") && (
                  <nav className="ops-tabs" aria-label={current.name}>
                    {current.tabs.map(([id, label]) => (
                      <Link
                        key={id}
                        href={href(id)}
                        aria-current={section === id ? "page" : undefined}
                      >
                        {label}
                      </Link>
                    ))}
                  </nav>
                )}
                {children}
              </>
            ) : (
              <section>
                {children}
                <h3>Access restricted</h3>
                <p>You do not have permission to view this section.</p>
                <div className="ops-row">
                  <Link href={root}>Return to dashboard</Link>
                </div>
              </section>
            )}
          </article>
        </div>
      </main>
    </SessionContext.Provider>
  );
}
