"use client";

import { LogOut } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export function SignOutButton({ className = "" }: { className?: string }) {
  const { user, logout } = useAuth();

  if (!user) return null;

  return <button type="button" aria-label="Sign out" onClick={() => { logout(); window.location.replace("/"); }} className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${className}`}><LogOut className="h-4 w-4" aria-hidden="true" /><span>Sign out</span></button>;
}
