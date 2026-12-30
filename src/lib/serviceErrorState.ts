import { useSyncExternalStore } from "react";
import {
  hasActiveSession,
  notifySessionExpired,
  shouldTriggerSessionExpiry,
} from "@/lib/sessionEvents";

export type ServiceType = "skybeak" | "call_colleague";

const errors: Record<ServiceType, boolean> = { skybeak: false, call_colleague: false };
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  listeners.forEach(listener => listener());
}

export function reportServiceError(service: ServiceType) {
  if (errors[service]) return;
  errors[service] = true;
  notify();
}

export function clearServiceError(service: ServiceType) {
  if (!errors[service]) return;
  errors[service] = false;
  notify();
}

export function clearServiceErrors() {
  clearServiceError("skybeak");
  clearServiceError("call_colleague");
}

export function useServiceError(service?: ServiceType) {
  return useSyncExternalStore(subscribe, () => service ? errors[service] : false, () => false);
}

export async function serviceFetch(service: ServiceType, input: RequestInfo | URL, init?: RequestInit) {
  const credentials = init?.credentials ?? "include";
  try {
    const response = await fetch(input, { ...init, credentials });
    if (response.status === 401 && typeof window !== "undefined") {
      if (
        credentials === "include" &&
        shouldTriggerSessionExpiry(input, init?.headers, hasActiveSession())
      ) {
        notifySessionExpired();
        return response;
      }
    }
    if (!response.ok) reportServiceError(service);
    return response;
  } catch (error) {
    reportServiceError(service);
    throw error;
  }
}

export const callColleagueFetch = (input: RequestInfo | URL, init?: RequestInit) => serviceFetch("call_colleague", input, init);
