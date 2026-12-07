"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Activity, CreditCard, LayoutDashboard, ScrollText, UserRound, Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { SignOutButton } from "@/components/SignOutButton";

const links = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/workspace", label: "Admin Profile & Workspace", icon: UserRound },
  { href: "/admin/payouts", label: "Payouts / Billing", icon: CreditCard },
  { href: "/admin/audit-logs", label: "Audit Logs", icon: ScrollText },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/");
    else if (user.role !== "admin") router.replace("/console");
  }, [loading, user, router]);

  if (loading || user?.role !== "admin") {
    return <div className="grid min-h-screen place-items-center bg-[#08131D] text-slate-300">Checking admin access…</div>;
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_15%_0%,rgba(16,185,129,0.11),transparent_32%),#08131D] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-emerald-300/10 bg-[#08131D]/85 px-4 py-3 backdrop-blur-xl sm:px-6">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4">
          <Link href="/admin" className="inline-flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-400/25 bg-emerald-400/10 text-emerald-300"><Activity className="h-5 w-5" /></span><span><strong className="block text-sm">Codos Admin</strong><span className="block text-[10px] uppercase tracking-[0.22em] text-emerald-300/70">Via Codos Cloud</span></span></Link>
          <div className="flex flex-wrap items-center gap-2"><nav className="flex flex-wrap gap-2 text-xs font-medium text-slate-300" aria-label="Platform navigation">
            <Link className="rounded-full border border-slate-700/80 px-3 py-1.5 hover:border-emerald-400/50" href="/console">Console</Link>
            <Link className="rounded-full border border-slate-700/80 px-3 py-1.5 hover:border-emerald-400/50" href="/models">Models</Link>
            <Link className="rounded-full border border-slate-700/80 px-3 py-1.5 hover:border-emerald-400/50" href="/apis">APIs</Link>
          </nav><SignOutButton className="border border-emerald-400/30 bg-emerald-400/10 text-emerald-100 hover:bg-emerald-400/20" /></div>
        </div>
      </header>
      <div className="mx-auto flex max-w-[1600px] flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
        <aside className="w-full shrink-0 rounded-2xl border border-emerald-300/10 bg-[#102332]/75 p-3 shadow-[0_20px_60px_rgba(0,0,0,0.18)] backdrop-blur-xl lg:sticky lg:top-24 lg:h-fit lg:w-64">
          <p className="px-3 pb-3 pt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-300/70">Administration</p>
          <nav className="grid gap-1 sm:grid-cols-2 lg:grid-cols-1" aria-label="Admin sections">
            {links.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${pathname === href ? "border border-emerald-400/25 bg-emerald-400/15 font-semibold text-emerald-200" : "border border-transparent text-slate-300 hover:bg-white/5 hover:text-white"}`}><Icon className="h-4 w-4 shrink-0" />{label}</Link>)}
          </nav>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
