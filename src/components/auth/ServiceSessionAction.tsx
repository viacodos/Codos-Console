"use client";

import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useServiceError, type ServiceType } from "@/lib/serviceErrorState";
import ServiceAuthModal from "./ServiceAuthModal";

export function ServiceSessionAction({ serviceName, serviceType, forceShow = false }: { serviceName: string; serviceType?: ServiceType; forceShow?: boolean }) {
  const { user, loading, authRecoveryRequired } = useAuth();
  const serviceError = useServiceError(serviceType);
  const [open, setOpen] = useState(false);
  if (loading) return <span className="text-xs text-[#CBD5E1]" role="status">Checking session…</span>;
  return <>
    {user && !authRecoveryRequired && !serviceError && !forceShow ? <span className="max-w-36 truncate rounded-xl border border-[#14B8A6]/40 bg-[#14B8A6]/10 px-3 py-2 text-xs font-semibold text-[#F1F5F9]" title={`Signed in as ${user.full_name} (${user.email})`}>{user.full_name}</span> : <button type="button" onClick={() => setOpen(true)} className="rounded-xl border border-[#14B8A6]/50 bg-[#14B8A6]/15 px-3 py-2 text-xs font-bold text-[#F1F5F9] hover:bg-[#14B8A6]/25">Login / Sign Up</button>}
    <ServiceAuthModal open={open} serviceName={serviceName} onClose={() => setOpen(false)} />
  </>;
}
