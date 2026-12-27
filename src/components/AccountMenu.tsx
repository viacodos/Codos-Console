"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { CreditCard, UserRound } from "lucide-react";
import type { Profile } from "@/context/AuthContext";
import { SignOutButton } from "./SignOutButton";

type Props = {
  user: Profile;
  light: boolean;
  onSelect: (tab: "profile" | "billing") => void;
};

export function AccountMenu({ user, light, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const [failedPhoto, setFailedPhoto] = useState<string>();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const names = user.full_name.trim().split(/\s+/);
  const initials = ((names[0][0] || user.email[0]) + (names.length > 1 ? names[names.length - 1][0] : "")).toUpperCase();
  const picture = user.picture && /^https:\/\/[\w.-]+\.googleusercontent\.com\//i.test(user.picture)
    ? user.picture : undefined;

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  const item = "flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-teal-500/10 focus-visible:outline-teal-500";
  return (
    <div ref={container} className="relative" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (event.key === "Escape" && open) close();
    }}>
      <button type="button" ref={trigger} aria-expanded={open}
        aria-label={`Account for ${user.full_name || user.email}`}
        onClick={() => setOpen(value => !value)}
        className={`grid size-8 cursor-pointer place-items-center overflow-hidden rounded-full text-xs font-bold shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500 ${light ? "bg-[#14213D] !text-white" : "bg-teal-500 text-slate-950"}`}>
        {picture && failedPhoto !== picture ? (
          <Image unoptimized src={picture} alt="" width={32} height={32} referrerPolicy="no-referrer"
            className="size-8 object-cover" onError={() => setFailedPhoto(picture)} />
        ) : initials}
      </button>
      {open && (
        <div className={`absolute right-0 top-full z-50 mt-3 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border p-2 shadow-xl ${light ? "border-slate-200 bg-white text-slate-900" : "border-slate-700 bg-slate-900 text-slate-100"}`}>
          <div className="mb-1 border-b border-current/10 px-3 py-3 break-words">
            <p className="text-sm font-semibold">{user.full_name}</p>
            <p className="mt-1 text-xs opacity-75">{user.email}</p>
          </div>
          <button type="button" className={item} onClick={() => { close(); onSelect("profile"); }}>
            <UserRound size={16} /> My Profile
          </button>
          <button type="button" className={item} onClick={() => { close(); onSelect("billing"); }}>
            <CreditCard size={16} /> Billing &amp; Usage
          </button>
          <div className="mt-1 border-t border-current/10 pt-1">
            <SignOutButton className="w-full justify-start! hover:bg-rose-500/10" />
          </div>
        </div>
      )}
    </div>
  );
}
