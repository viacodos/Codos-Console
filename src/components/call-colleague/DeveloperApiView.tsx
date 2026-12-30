"use client";

import React, { useEffect, useState } from "react";
import {
  KeyRound,
  Copy,
  Check,
  Plus,
  Trash2,
  Code2,
  Terminal,
  Play,
  AlertCircle,
  Lock,
  Wand2,
} from "lucide-react";
import {
  useAdminStore,
  useCallColleagueNavigation,
} from "./CallColleagueContext";
import { ccAuthFetch } from "./hooks";
import { Card, Button, Badge, Input, Select } from "./ui";

interface ColleagueApiKey {
  id: string;
  tenantId?: string;
  name: string;
  agentName: string;
  keyPrefix?: string;
  keySecret: string;
  maskedSecret?: string;
  scopes: string[];
  webhookUrl: string;
  created: string;
}

const AVAILABLE_KEY_SCOPES = [
  { id: "voice:vapi-assistant", label: "Read Agent & Triggers" },
  { id: "voice:outbound-call", label: "Outbound Dispatch" },
  { id: "voice:inbound-sip", label: "Inbound SIP Bridge" },
  { id: "calendar:google-sync", label: "Calendar Sync" },
] as const;

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";

export const DeveloperApiView: React.FC = () => {
  const { user, agents } = useAdminStore();
  const { navigateTo } = useCallColleagueNavigation();

  const isDeployedAgent = Boolean(
    user &&
      !user.id.startsWith("ag_demo_") &&
      user.id !== "usr_demo_01" &&
      agents.some((a) => a.id === user.id)
  );

  const activeTenantId = user?.id;
  const activeBusinessName = user?.businessName || "CallColleague Business";
  const activePersonaName = user?.voicePersona?.name || "Sophia";
  const activePhone = user?.virtualPhoneNumber || "+1 (888) 412-9940";

  const [apiKeys, setApiKeys] = useState<ColleagueApiKey[]>([]);
  const [isLoadingKeys, setIsLoadingKeys] = useState(true);
  const [newKeyLabel, setNewKeyLabel] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    "voice:vapi-assistant",
    "voice:outbound-call",
    "voice:inbound-sip",
  ]);
  const [isMinting, setIsMinting] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [justMintedKey, setJustMintedKey] = useState<{
    name: string;
    plainSecret: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const [snippetLang, setSnippetLang] = useState<"curl" | "ts" | "python">(
    "curl"
  );
  const [testApiKey, setTestApiKey] = useState("");
  const [testEndpoint, setTestEndpoint] = useState<
    "agent" | "calls" | "appointments" | "dispatch_dry"
  >("agent");
  const [testCustomerPhone, setTestCustomerPhone] = useState("+14158901234");
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: number;
    ok: boolean;
    body: string;
  } | null>(null);

  useEffect(() => {
    if (!isDeployedAgent || !activeTenantId) return;
    let active = true;
    ccAuthFetch(
      `${API_BASE_URL}/voice/keys?tenantId=${encodeURIComponent(activeTenantId)}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { keys?: ColleagueApiKey[] } | null) => {
        if (!active) return;
        if (data?.keys && Array.isArray(data.keys)) {
          setApiKeys(data.keys);
        }
        setIsLoadingKeys(false);
      })
      .catch(() => {
        if (active) setIsLoadingKeys(false);
      });
    return () => {
      active = false;
    };
  }, [isDeployedAgent, activeTenantId]);

  if (!isDeployedAgent || !user) {
    return (
      <Card className="p-8 text-center space-y-4 border-amber-500/30 bg-slate-900/80">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div className="max-w-lg mx-auto space-y-2">
          <Badge variant="warning">Agent Deployment Required</Badge>
          <h2 className="text-xl font-bold text-white">
            Deploy an AI Agent to Unlock Live Voice API Keys
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Scoped <code className="text-[#14B8A6] font-mono">cc_live_...</code>{" "}
            API keys are bound to a provisioned business workspace. Complete the{" "}
            <strong className="text-white">6-Step Agent Setup Studio</strong>{" "}
            first (or switch to a deployed agent in the workspace dropdown
            above) to mint keys and test the external REST API.
          </p>
        </div>
        <div className="pt-2 flex justify-center">
          <Button
            type="button"
            variant="primary"
            onClick={() => navigateTo("onboarding")}
          >
            <Wand2 className="w-4 h-4" />
            <span>Complete 6-Step Agent Setup →</span>
          </Button>
        </div>
      </Card>
    );
  }

  const handleToggleScope = (scopeId: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId)
        ? prev.filter((s) => s !== scopeId)
        : [...prev, scopeId]
    );
  };

  const handleCopyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setIsMinting(true);
    setKeyError(null);
    const nextNum = apiKeys.length + 1;
    const label =
      newKeyLabel.trim() || `${activeBusinessName} Voice Key #${nextNum}`;
    const agentLabel = `${activeBusinessName} (${activePersonaName})`;

    try {
      const res = await ccAuthFetch(`${API_BASE_URL}/voice/keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: activeTenantId,
          name: label,
          agentName: agentLabel,
          scopes:
            selectedScopes.length > 0
              ? selectedScopes
              : ["voice:vapi-assistant"],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          key: ColleagueApiKey;
          plainSecret: string;
        };
        setApiKeys((prev) => [data.key, ...prev]);
        setNewKeyLabel("");
        setJustMintedKey({
          name: data.key.name,
          plainSecret: data.plainSecret,
        });
        setTestApiKey(data.plainSecret);
        handleCopyText(data.key.id, data.plainSecret);
      } else {
        const err = (await res.json().catch(() => ({}))) as {
          detail?: string;
        };
        setKeyError(err.detail || `Failed to mint Voice API key (${res.status}).`);
      }
    } catch {
      setKeyError("Network error while minting Voice API key.");
    } finally {
      setIsMinting(false);
    }
  };

  const handleRevokeKey = async (id: string) => {
    if (!window.confirm("Revoke this API key? Applications using it will lose access immediately.")) return;
    setApiKeys((prev) => prev.filter((k) => k.id !== id));
    ccAuthFetch(`${API_BASE_URL}/voice/keys?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    }).catch(() => {});
  };

  const handleRunLiveKeyTest = async () => {
    if (!testApiKey.trim()) return;
    setIsTestingKey(true);
    setTestResult(null);
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${testApiKey.trim()}`,
      };
      let url = `${API_BASE_URL}/voice/v1/${testEndpoint}`;
      const init: RequestInit = { method: "GET", headers };

      if (testEndpoint === "dispatch_dry") {
        url = `${API_BASE_URL}/voice/v1/calls/dispatch`;
        headers["Content-Type"] = "application/json";
        init.method = "POST";
        init.body = JSON.stringify({
          customerPhone: testCustomerPhone.trim() || "+14158901234",
          customerName: "API Test Caller",
          dryRun: true,
        });
      }

      const res = await fetch(url, init);
      const raw = await res.text();
      let formatted = raw;
      try {
        formatted = JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        // Leave plain text if not JSON
      }
      setTestResult({ status: res.status, ok: res.ok, body: formatted });
    } catch (err) {
      setTestResult({
        status: 0,
        ok: false,
        body: err instanceof Error ? err.message : "Network request failed.",
      });
    } finally {
      setIsTestingKey(false);
    }
  };

  const snippets: Record<"curl" | "ts" | "python", string> = {
    curl: `# 1. Inspect your live AI agent config & hours (${activeBusinessName})
curl -s "${API_BASE_URL}/voice/v1/agent" \\
  -H "Authorization: Bearer $CALL_COLLEAGUE_API_KEY"

# 2. Trigger an outbound AI callback (set dryRun=false for a real phone call)
curl -s -X POST "${API_BASE_URL}/voice/v1/calls/dispatch" \\
  -H "Authorization: Bearer $CALL_COLLEAGUE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "customerPhone": "+14158901234",
    "customerName": "Alex Rivera",
    "dryRun": true
  }'`,
    ts: `// TypeScript / Next.js Route Handler — ${activeBusinessName} (${activePhone})
const headers = {
  Authorization: \`Bearer \${process.env.CALL_COLLEAGUE_API_KEY}\`,
  "Content-Type": "application/json",
};

// Fetch recent call transcripts & AI-booked appointments
const callsRes = await fetch("${API_BASE_URL}/voice/v1/calls?limit=10", { headers });
const { calls } = await callsRes.json();

// Trigger an outbound callback (set dryRun: false for live dialing)
const dispatchRes = await fetch("${API_BASE_URL}/voice/v1/calls/dispatch", {
  method: "POST",
  headers,
  body: JSON.stringify({
    customerPhone: "+14158901234",
    customerName: "Alex Rivera",
    dryRun: true,
  }),
});
const result = await dispatchRes.json();`,
    python: `import os, httpx

headers = {"Authorization": f"Bearer {os.environ['CALL_COLLEAGUE_API_KEY']}"}

# Pull booked appointments synced by your AI receptionist
appts = httpx.get("${API_BASE_URL}/voice/v1/appointments", headers=headers).json()

# Dispatch an outbound follow-up call (set dryRun=False to dial live)
dispatch = httpx.post(
    "${API_BASE_URL}/voice/v1/calls/dispatch",
    headers=headers,
    json={"customerPhone": "+14158901234", "customerName": "Alex Rivera", "dryRun": True},
).json()`,
  };

  const activeSnippet = snippets[snippetLang];

  const copySnippet = () => {
    navigator.clipboard.writeText(activeSnippet);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 1800);
  };

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <Badge variant="info" className="mb-2">
              <KeyRound className="w-3 h-3 mr-1" /> Scoped Voice API Keys
            </Badge>
            <h2 className="text-xl font-bold text-white">
              CallColleague.ai Developer Keys & External REST API
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Workspace:{" "}
              <strong className="text-white">{activeBusinessName}</strong> (
              <span className="text-[#14B8A6] font-mono">{activePhone}</span>).
              Keys are SHA-256 hashed in PostgreSQL and authorize{" "}
              <code className="text-[#14B8A6] font-mono">
                Authorization: Bearer cc_live_...
              </code>
              .
            </p>
          </div>
        </div>

        <form
          onSubmit={handleCreateKey}
          className="space-y-3 mb-6 p-4 rounded-xl bg-slate-950/80 border border-slate-800"
        >
          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
            <div className="flex-1">
              <Input
                label="Generate Scoped Voice API Key"
                placeholder="e.g., CRM Webhook & Outbound Callback Key"
                value={newKeyLabel}
                onChange={(e) => setNewKeyLabel(e.target.value)}
              />
            </div>
            <Button type="submit" variant="primary" isLoading={isMinting}>
              <Plus className="w-4 h-4" /> Mint Voice API Key
            </Button>
          </div>

          {keyError && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{keyError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] font-semibold text-slate-400 mr-1">
              Scopes:
            </span>
            {AVAILABLE_KEY_SCOPES.map((sc) => {
              const checked = selectedScopes.includes(sc.id);
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => handleToggleScope(sc.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition cursor-pointer ${
                    checked
                      ? "bg-[#14B8A6]/15 border-[#14B8A6] text-[#14B8A6]"
                      : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                  }`}
                >
                  {sc.id}
                </button>
              );
            })}
          </div>
        </form>

        {justMintedKey && (
          <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/35 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-300">
                Key Minted: {justMintedKey.name} — Copy Now (Shown Once)
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  handleCopyText("just-minted", justMintedKey.plainSecret)
                }
              >
                {copiedId === "just-minted" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#14B8A6]" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copy Secret Key
                  </>
                )}
              </Button>
            </div>
            <code className="block w-full px-3 py-2 rounded-lg bg-slate-950 border border-emerald-500/30 text-xs font-mono text-emerald-200 break-all">
              {justMintedKey.plainSecret}
            </code>
          </div>
        )}

        <div className="space-y-3">
          {isLoadingKeys && apiKeys.length === 0 ? (
            <div role="status" aria-busy="true" className="space-y-3">
              <span className="sr-only">Loading API keys…</span>
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  aria-hidden="true"
                  className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-2.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="codos-skel h-4 w-40" />
                      <span className="codos-skel h-5 w-24 rounded-full" />
                      <span className="codos-skel h-3.5 w-20" />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="codos-skel h-6 w-44 rounded-lg" />
                      <span className="codos-skel h-5 w-24 rounded" />
                      <span className="codos-skel h-5 w-28 rounded" />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="codos-skel h-8 w-20 rounded-lg" />
                  </div>
                </div>
              ))}
            </div>
          ) : apiKeys.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              No API keys minted for {activeBusinessName} yet. Generate one
              above to integrate via REST API.
            </p>
          ) : (
            apiKeys.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white">
                      {item.name}
                    </span>
                    <Badge variant="info">{item.agentName}</Badge>
                    <span className="text-[11px] text-slate-500">
                      {item.created}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <code className="px-2.5 py-1 rounded-lg bg-slate-900 border border-[#14B8A6]/30 text-xs font-mono text-[#14B8A6]">
                      {item.maskedSecret || item.keyPrefix || "cc_live_••••••"}
                    </code>
                    {item.scopes.map((sc) => (
                      <span
                        key={sc}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800"
                      >
                        {sc}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {item.keySecret.startsWith("cc_live_") && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleCopyText(item.id, item.keySecret)}
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#14B8A6]" />{" "}
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy Key
                        </>
                      )}
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRevokeKey(item.id)}
                    className="p-2 text-slate-500 hover:text-rose-400 transition cursor-pointer"
                    title="Revoke Key"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#14B8A6]" />
            <h3 className="text-sm font-bold text-white">
              Test Voice API Key Live
            </h3>
          </div>
          <Badge variant="default">Authenticated via SHA-256 Key Lookup</Badge>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end mb-4">
          <div className="md:col-span-5">
            <Input
              label="Bearer API Key (cc_live_...)"
              placeholder="Mint or paste a cc_live_... secret key"
              value={testApiKey}
              onChange={(e) => setTestApiKey(e.target.value)}
            />
          </div>
          <div className="md:col-span-4">
            <Select
              label="Developer Endpoint"
              value={testEndpoint}
              onChange={(e) =>
                setTestEndpoint(
                  e.target.value as
                    | "agent"
                    | "calls"
                    | "appointments"
                    | "dispatch_dry"
                )
              }
              options={[
                { value: "agent", label: "GET /voice/v1/agent" },
                { value: "calls", label: "GET /voice/v1/calls" },
                { value: "appointments", label: "GET /voice/v1/appointments" },
                {
                  value: "dispatch_dry",
                  label: "POST /voice/v1/calls/dispatch (Dry Run)",
                },
              ]}
            />
          </div>
          <div className="md:col-span-3">
            <Button
              type="button"
              variant="primary"
              className="w-full"
              disabled={!testApiKey.trim()}
              isLoading={isTestingKey}
              onClick={() => void handleRunLiveKeyTest()}
            >
              <Play className="w-3.5 h-3.5" /> Run Live Test
            </Button>
          </div>
        </div>

        {testEndpoint === "dispatch_dry" && (
          <div className="mb-4 max-w-xs">
            <Input
              label="Dry-Run Target Phone (E.164)"
              value={testCustomerPhone}
              onChange={(e) => setTestCustomerPhone(e.target.value)}
            />
          </div>
        )}

        {testResult && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs">
              <Badge variant={testResult.ok ? "success" : "danger"}>
                HTTP {testResult.status || "ERR"}
              </Badge>
              {!testResult.ok && (
                <span className="text-rose-300 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" /> Check your key or
                  required scopes
                </span>
              )}
            </div>
            <pre className="p-3.5 rounded-xl bg-[#070B14] border border-slate-800 text-[11px] font-mono text-slate-200 max-h-56 overflow-auto">
              {testResult.body}
            </pre>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-[#14B8A6]" />
            <h3 className="text-sm font-bold text-white">
              REST API Integration Quickstart (Live Endpoints)
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-[11px]">
              {(
                [
                  { id: "curl", label: "cURL" },
                  { id: "ts", label: "TypeScript fetch" },
                  { id: "python", label: "Python" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSnippetLang(tab.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
                    snippetLang === tab.id
                      ? "bg-[#14B8A6] text-[#0F172A]"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <Button size="sm" variant="secondary" onClick={copySnippet}>
              {copiedSnippet ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#14B8A6]" /> Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" /> Copy
                </>
              )}
            </Button>
          </div>
        </div>

        <pre className="p-4 rounded-xl bg-[#070B14] border border-slate-800 text-xs font-mono overflow-x-auto leading-relaxed text-slate-200">
          <code>{activeSnippet}</code>
        </pre>
      </Card>
    </div>
  );
};
