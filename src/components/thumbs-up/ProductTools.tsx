"use client";

// The working screens of one ThumbsUp service (templates, logs, projects, sheets ...).
// Opened from a service page with "Open <service> tools"; the hub's Back button returns to that page.

import React, { useState } from "react";
import {
  BookOpen,
  Compass,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe2,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Mail,
  Send,
  Webhook,
} from "lucide-react";
import type { TuProduct, TuUser } from "./api";
import type { TuView } from "./ThumbsUpEmailWorkspace";
import { OverviewView } from "./OverviewView";
import { KeysView } from "./KeysView";
import { TemplatesView } from "./TemplatesView";
import { SendTestView } from "./SendTestView";
import { LogsView } from "./LogsView";
import { WebhooksView } from "./WebhooksView";
import { DocsView } from "./DocsView";
import { DomainsView } from "./DomainsView";
import { DriveAssetsView } from "./DriveAssetsView";
import { SheetsView } from "./SheetsView";
import { DriveGuide, EmailGuide, SheetsGuide } from "./Guides";
import { cx } from "./ui";

const EMAIL_NAV: { id: TuView; label: string; icon: typeof Mail }[] = [
  { id: "guide", label: "Start here", icon: Compass },
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "keys", label: "API Keys", icon: KeyRound },
  { id: "templates", label: "Templates", icon: FileText },
  { id: "send", label: "Send Test", icon: Send },
  { id: "logs", label: "Email Logs", icon: ListChecks },
  { id: "domains", label: "Domains", icon: Globe2 },
  { id: "webhooks", label: "Webhooks", icon: Webhook },
  { id: "docs", label: "Docs & Code", icon: BookOpen },
];

function SubNav<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly { id: T; label: string; icon: typeof Mail }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <nav className="flex gap-1 overflow-x-auto pb-1 -mx-1 px-1">
      {items.map((n) => {
        const Icon = n.icon;
        return (
          <button
            key={n.id}
            onClick={() => onChange(n.id)}
            className={cx(
              "flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-all cursor-pointer",
              value === n.id
                ? "codos-cta-btn bg-[#14B8A6] text-[#0F172A] shadow-lg"
                : "text-[#F1F5F9]/75 hover:bg-[#14B8A6]/10 hover:text-[#14B8A6]"
            )}
          >
            <Icon className="w-4 h-4" />
            {n.label}
          </button>
        );
      })}
    </nav>
  );
}

export function ProductTools({ product, user }: { product: TuProduct; user: TuUser }) {
  if (product === "email") return <EmailTools user={user} />;
  if (product === "drive") return <DriveTools user={user} />;
  return <SheetsTools />;
}

function EmailTools({ user }: { user: TuUser }) {
  const [view, setView] = useState<TuView>("guide");
  return (
    <div className="space-y-6">
      <SubNav items={EMAIL_NAV} value={view} onChange={setView} />
      {view === "guide" && <EmailGuide go={setView} />}
      {view === "overview" && <OverviewView user={user} go={setView} />}
      {view === "keys" && <KeysView go={setView} product="email" />}
      {view === "templates" && <TemplatesView />}
      {view === "send" && <SendTestView go={setView} />}
      {view === "logs" && <LogsView />}
      {view === "domains" && <DomainsView verified={user.email_verified} />}
      {view === "webhooks" && <WebhooksView />}
      {view === "docs" && <DocsView go={setView} />}
    </div>
  );
}

const DRIVE_NAV = [
  { id: "guide", label: "Start here", icon: Compass },
  { id: "projects", label: "Projects", icon: FolderOpen },
  { id: "keys", label: "API Keys", icon: KeyRound },
] as const;

function DriveTools({ user }: { user: TuUser }) {
  const [view, setView] = useState<(typeof DRIVE_NAV)[number]["id"]>("guide");
  return (
    <div className="space-y-6">
      <SubNav items={DRIVE_NAV} value={view} onChange={setView} />
      {view === "guide" && <DriveGuide goProjects={() => setView("projects")} goKeys={() => setView("keys")} />}
      {view === "projects" && <DriveAssetsView verified={user.email_verified} />}
      {view === "keys" && <KeysView go={() => setView("projects")} product="drive" />}
    </div>
  );
}

const SHEETS_NAV = [
  { id: "guide", label: "Start here", icon: Compass },
  { id: "sheets", label: "Sheets", icon: FileSpreadsheet },
  { id: "keys", label: "API Keys", icon: KeyRound },
] as const;

function SheetsTools() {
  // Back from "Sign in with Google": open the Sheets list straight away
  const [view, setView] = useState<(typeof SHEETS_NAV)[number]["id"]>(() => {
    if (typeof window === "undefined") return "guide";
    const p = new URLSearchParams(window.location.search);
    return p.has("tu_sheets") || p.has("tu_sheets_error") ? "sheets" : "guide";
  });
  return (
    <div className="space-y-6">
      <SubNav items={SHEETS_NAV} value={view} onChange={setView} />
      {view === "guide" && <SheetsGuide goSheets={() => setView("sheets")} goKeys={() => setView("keys")} />}
      {view === "sheets" && <SheetsView />}
      {view === "keys" && <KeysView go={() => setView("sheets")} product="sheets" />}
    </div>
  );
}
