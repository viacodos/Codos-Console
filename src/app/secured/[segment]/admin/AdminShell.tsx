"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useRouter, useSelectedLayoutSegment } from "next/navigation";
import Link from "next/link";
import { ViaCodosLogo } from "@/components/ViaCodosLogo";
import {
  ShieldCheck,
  LogOut,
  LayoutDashboard,
  Users,
  CreditCard,
  ChartColumn,
  Layers,
  Activity,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";

const OPS_SIDEBAR_KEY = "codos-ops-sidebar-collapsed";
const OPS_SIDEBAR_EVENT = "codos-ops-sidebar-change";

function subscribeOpsSidebar(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(OPS_SIDEBAR_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(OPS_SIDEBAR_EVENT, onStoreChange);
  };
}

function getOpsSidebarSnapshot() {
  try {
    return window.localStorage.getItem(OPS_SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}
import { EnterpriseLoadingScreen } from "@/components/EnterpriseLoadingScreen";
import { api, type Staff } from "./adminApi";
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
  const collapsed = useSyncExternalStore(
    subscribeOpsSidebar,
    getOpsSidebarSnapshot,
    () => false
  );

  const toggleSidebar = () => {
    try {
      window.localStorage.setItem(OPS_SIDEBAR_KEY, collapsed ? "0" : "1");
    } catch {
      // Ignore storage errors.
    }
    window.dispatchEvent(new Event(OPS_SIDEBAR_EVENT));
  };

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
        <EnterpriseLoadingScreen
          title="Verifying administrator session"
          subtitle="Confirming your MFA session and permissions…"
          badge="MFA-protected session · Via Codos Operations"
        />
        {children}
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

  const sidebarSections = [
    { title: "Overview", names: ["Dashboard"] },
    { title: "Operations", names: ["Customers", "Payments & Top-ups", "Finance"] },
    { title: "Platform", names: ["Services", "Infrastructure"] },
    { title: "System", names: ["Settings"] },
  ]
    .map((sec) => ({
      title: sec.title,
      items: visible.filter((group) => sec.names.includes(group.name)),
    }))
    .filter((sec) => sec.items.length > 0);

  const current = visible.find((group) =>
    group.tabs.some(([id]) => section === id)
  );
  const SectionIcon = current ? icons[current.name] : ShieldCheck;
  const href = (id: string) => (id === "overview" ? root : root + "/" + id);

  return (
    <SessionContext.Provider value={contextValue}>
      <main className="ops antialiased">
        {bar}
        <div className="ops-shell" data-collapsed={collapsed ? "true" : "false"}>
          <aside>
            <div className="ops-aside-head">
              <span className="ops-aside-head-title">Navigation</span>
              <button
                type="button"
                className="ops-collapse-btn"
                onClick={toggleSidebar}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-expanded={!collapsed}
                title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {collapsed ? (
                  <PanelLeftOpen size={16} aria-hidden="true" />
                ) : (
                  <PanelLeftClose size={16} aria-hidden="true" />
                )}
              </button>
            </div>
            <div className="ops-aside-scroll">
              <nav aria-label="Admin sections" className="ops-aside-nav">
                {sidebarSections.map((sec) => (
                  <div key={sec.title} className="ops-nav-group">
                    <small className="ops-nav-label">{sec.title}</small>
                    {sec.items.map((group) => {
                      const Icon = icons[group.name];
                      return (
                        <Link
                          key={group.name}
                          href={href(group.tabs[0][0])}
                          aria-label={group.name}
                          title={collapsed ? group.name : undefined}
                          aria-current={current === group ? "location" : undefined}
                        >
                          <Icon size={16} aria-hidden="true" />
                          <span>{group.name}</span>
                        </Link>
                      );
                    })}
                  </div>
                ))}
              </nav>
            </div>
            <div className="ops-aside-foot">
              <div
                className="ops-operator-card"
                title={
                  collapsed
                    ? `${staff.permission} · ${staff.email} (MFA verified)`
                    : undefined
                }
              >
                <div className="ops-operator-badge" aria-hidden="true">
                  <ShieldCheck size={15} />
                </div>
                <div className="ops-operator-copy">
                  <div className="ops-operator-top">
                    <span className="ops-operator-role">{staff.permission}</span>
                    <span className="ops-operator-mfa">
                      <span className="ops-operator-dot" aria-hidden="true" />
                      MFA
                    </span>
                  </div>
                  <span className="ops-operator-email" title={staff.email}>
                    {staff.email}
                  </span>
                </div>
              </div>
            </div>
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
