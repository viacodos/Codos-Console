"use client";

import { useEffect, useRef, useState } from "react";
import { Wallet } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

const services = {
  tokens: "SkyBeak",
  minutes: "Call Colleague",
  prepaidCents: "API Marketplace",
};
type Service = keyof typeof services;
type Balances = Record<Service, number | null>;
type Props = { service?: Service };

export function ServiceBalances({ service }: Props) {
  const { user } = useAuth();
  return user ? <BalanceMenu key={user.id} service={service} /> : null;
}

function BalanceMenu({ service }: Props) {
  const { request } = useAuth();
  const [balances, setBalances] = useState<Balances | null>();
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await request("/users/me/balances");
        const data = response.ok ? await response.json() : null;
        if (active) setBalances(data);
      } catch {
        if (active) setBalances(null);
      } finally {
        pending = false;
      }
    }
    function close(event: PointerEvent) {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false;
    }
    function onBalancesUpdated(event: Event) {
      const detail = (event as CustomEvent<Balances>).detail;
      if (active && detail && typeof detail === "object") {
        setBalances({
          tokens: detail.tokens ?? null,
          minutes: detail.minutes ?? null,
          prepaidCents: detail.prepaidCents ?? null,
        });
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    document.addEventListener("pointerdown", close);
    window.addEventListener("codos:balances-updated", onBalancesUpdated);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      document.removeEventListener("pointerdown", close);
      window.removeEventListener("codos:balances-updated", onBalancesUpdated);
    };
  }, [request, service]);

  function format(key: Service) {
    if (balances === undefined) {
      return (
        <>
          <span className="codos-skel inline-block h-3.5 w-16 align-middle rounded-full" aria-hidden="true" />
          <span className="sr-only">Loading balances</span>
        </>
      );
    }
    const value = balances?.[key];
    if (value === null) return "Not set";
    if (typeof value !== "number") return "Unavailable";
    if (key === "prepaidCents") return "$" + (value / 100).toFixed(2);
    return value.toLocaleString("en-US") + (key === "tokens" ? " tokens" : " min");
  }

  return (
    <details ref={menu} className="relative text-xs" onKeyDown={event => {
      if (event.key === "Escape") {
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }
    }}>
      <summary className="glass-panel flex cursor-pointer list-none items-center gap-2 whitespace-nowrap shrink-0 rounded-full px-3 py-2 font-semibold" aria-label="Service balances">
        <Wallet size={15} className="text-teal-500" />
        <span className="hidden sm:inline-flex sm:items-center sm:gap-1.5">
          {service ? <>{services[service]} {format(service)}</> : "Balances"}
        </span>
      </summary>
      <div className="fixed inset-x-3 top-16 z-50 rounded-xl border border-teal-500/30 bg-slate-900 p-4 text-slate-100 shadow-xl [[data-theme=light]_&]:bg-white [[data-theme=light]_&]:text-slate-900 sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
        {(Object.keys(services) as Service[]).map(key => (
          <div key={key} className="flex items-center justify-between gap-2 py-2">
            <div className="font-semibold">{services[key]}
              <div className="font-normal opacity-75">{key === "tokens" ? "Remaining AI tokens" : key === "minutes" ? "Remaining voice minutes" : "Available prepaid credits"}</div>
            </div>
            <strong className="tabular-nums">{format(key)}</strong>
          </div>
        ))}
      </div>
    </details>
  );
}
