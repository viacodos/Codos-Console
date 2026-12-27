"use client";

import React, { useEffect, useRef, useState } from "react";
import { MailCheck, X } from "lucide-react";
import { AnalyticsSelect } from "./AnalyticsSelect";
import { useAuth } from "@/context/AuthContext";
import {
  confirmEmailVerification,
  fetchAnalyticsPreferences,
  requestEmailVerification,
  updateAnalyticsPreferences,
} from "@/lib/analytics/api";
import type { AlertService, ServicePreference, ThresholdType } from "@/types/analytics";

interface NotificationSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

const SERVICE_LABELS: Record<AlertService, { title: string; unitHint: string }> = {
  voice: { title: "Call Colleague", unitHint: "minutes" },
  skybeak: { title: "SkyBeak AI", unitHint: "tokens" },
  marketplace: { title: "API Marketplace", unitHint: "USD (stored in cents)" },
};

interface EditableRow {
  service: AlertService;
  dashboardEnabled: boolean;
  emailEnabled: boolean;
  thresholdType: ThresholdType;
  warningInput: string;
  criticalInput: string;
  fallbackWarning?: number;
  fallbackCritical?: number;
}

function toEditable(pref: ServicePreference): EditableRow {
  const isMarketplace = pref.service === "marketplace";
  return {
    service: pref.service,
    dashboardEnabled: pref.dashboardEnabled,
    emailEnabled: pref.emailEnabled,
    thresholdType: isMarketplace ? "absolute" : pref.thresholdType,
    warningInput: isMarketplace
      ? (pref.warningThreshold / 100).toFixed(2)
      : String(pref.warningThreshold),
    criticalInput: isMarketplace
      ? (pref.criticalThreshold / 100).toFixed(2)
      : String(pref.criticalThreshold),
    fallbackWarning: pref.fallbackWarning,
    fallbackCritical: pref.fallbackCritical,
  };
}

export const NotificationSettingsModal: React.FC<NotificationSettingsModalProps> = ({
  open,
  onClose,
  onSaved,
  returnFocusRef,
}) => {
  const { request } = useAuth();
  const dialogRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [email, setEmail] = useState("");
  const [emailVerified, setEmailVerified] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpReason, setSmtpReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const load = async () => {
      try {
        const data = await fetchAnalyticsPreferences(request);
        if (!active) return;
        setRows(data.preferences.map(toEditable));
        setEmail(data.email);
        setEmailVerified(data.emailVerified);
        setSmtpConfigured(data.emailDeliveryConfigured);
        setSmtpReason(data.emailDeliveryUnavailableReason);
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load notification settings.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        returnFocusRef?.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    dialogRef.current?.focus();
    return () => {
      active = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, request, onClose, returnFocusRef]);

  if (!open) return null;

  const updateRow = (service: AlertService, patch: Partial<EditableRow>) => {
    setRows((prev) => prev.map((r) => (r.service === service ? { ...r, ...patch } : r)));
  };

  const handleClose = () => {
    onClose();
    returnFocusRef?.current?.focus();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);

    const payload: Array<{
      service: AlertService;
      dashboardEnabled: boolean;
      emailEnabled: boolean;
      thresholdType: ThresholdType;
      warningThreshold: number;
      criticalThreshold: number;
    }> = [];

    for (const row of rows) {
      const isMarketplace = row.service === "marketplace";
      const label = SERVICE_LABELS[row.service].title;
      let warningVal: number;
      let criticalVal: number;

      if (isMarketplace) {
        const wNum = Number(row.warningInput);
        const cNum = Number(row.criticalInput);
        if (!Number.isFinite(wNum) || !Number.isFinite(cNum)) {
          setError(`${label}: Enter valid dollar amounts.`);
          return;
        }
        warningVal = Math.round(wNum * 100);
        criticalVal = Math.round(cNum * 100);
      } else {
        if (!/^\d+$/.test(row.warningInput.trim()) || !/^\d+$/.test(row.criticalInput.trim())) {
          setError(`${label}: Thresholds must be whole positive integers.`);
          return;
        }
        warningVal = parseInt(row.warningInput.trim(), 10);
        criticalVal = parseInt(row.criticalInput.trim(), 10);
      }

      if (warningVal <= 0 || criticalVal <= 0) {
        setError(`${label}: Thresholds must be greater than zero.`);
        return;
      }
      if (criticalVal >= warningVal) {
        setError(`${label}: Critical threshold must be below warning threshold.`);
        return;
      }
      if (!isMarketplace && row.thresholdType === "percent" && warningVal > 100) {
        setError(`${label}: Percentage thresholds cannot exceed 100%.`);
        return;
      }

      payload.push({
        service: row.service,
        dashboardEnabled: row.dashboardEnabled,
        emailEnabled: row.emailEnabled,
        thresholdType: isMarketplace ? "absolute" : row.thresholdType,
        warningThreshold: warningVal,
        criticalThreshold: criticalVal,
      });
    }

    setSaving(true);
    try {
      const res = await updateAnalyticsPreferences(request, payload);
      setRows(res.preferences.map(toEditable));
      setEmailVerified(res.emailVerified);
      setSmtpConfigured(res.emailDeliveryConfigured);
      setSmtpReason(res.emailDeliveryUnavailableReason);
      setStatusMsg("Notification preferences saved.");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save preferences.");
    } finally {
      setSaving(false);
    }
  };

  const handleRequestVerification = async () => {
    setError(null);
    setStatusMsg(null);
    setVerifyBusy(true);
    try {
      const res = await requestEmailVerification(request);
      setEmailVerified(res.emailVerified);
      setStatusMsg(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send verification email.");
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleConfirmVerification = async () => {
    if (!verifyCode.trim()) return;
    setError(null);
    setStatusMsg(null);
    setVerifyBusy(true);
    try {
      const res = await confirmEmailVerification(request, verifyCode.trim());
      setEmailVerified(res.emailVerified);
      setVerifyCode("");
      setStatusMsg(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid verification code.");
    } finally {
      setVerifyBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(2, 6, 23, 0.72)", backdropFilter: "blur(4px)" }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ua-notif-modal-title"
        className="ua-dialog w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="ua-notif-modal-title" className="text-lg font-bold" style={{ color: "var(--ua-ink)" }}>
              Manage notifications
            </h2>
            <p className="text-xs mt-1" style={{ color: "var(--ua-muted)" }}>
              Configure dashboard warnings and optional low-balance email alerts.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close notification settings"
            className="ua-control-btn px-2"
            style={{ minHeight: "34px" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Email verification & SMTP availability */}
        <div
          className="rounded-xl p-4 space-y-3 text-xs"
          style={{ background: "var(--ua-raised)", border: "1px solid var(--ua-line)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MailCheck
                className="w-4 h-4"
                style={{ color: emailVerified ? "var(--ua-good)" : "var(--ua-warn)" }}
                aria-hidden="true"
              />
              <span className="font-semibold" style={{ color: "var(--ua-ink)" }}>
                Account email: {email || "—"}
              </span>
            </div>
            <span
              className="px-2 py-0.5 rounded-full font-semibold"
              style={{
                background: emailVerified ? "var(--ua-good-bg)" : "var(--ua-warn-bg)",
                color: emailVerified ? "var(--ua-good)" : "var(--ua-warn)",
              }}
            >
              {emailVerified ? "Verified" : "Unverified"}
            </span>
          </div>

          {!smtpConfigured && smtpReason && (
            <p style={{ color: "var(--ua-warn)" }}>
              {smtpReason} Dashboard warnings remain fully active.
            </p>
          )}

          {!emailVerified && smtpConfigured && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                className="ua-control-btn text-xs"
                style={{ minHeight: "32px" }}
                disabled={verifyBusy}
                onClick={handleRequestVerification}
              >
                Send verification code
              </button>
              <input
                type="text"
                aria-label="Email verification code"
                placeholder="Enter verification code"
                value={verifyCode}
                onChange={(e) => setVerifyCode(e.target.value)}
                className="ua-control text-xs flex-1 min-w-[160px]"
                style={{ minHeight: "32px" }}
              />
              <button
                type="button"
                className="ua-primary-btn text-xs"
                style={{ minHeight: "32px" }}
                disabled={verifyBusy || !verifyCode.trim()}
                onClick={handleConfirmVerification}
              >
                Verify
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="ua-skeleton h-28 w-full" />
            ))}
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            {rows.map((row) => {
              const info = SERVICE_LABELS[row.service];
              const isMarketplace = row.service === "marketplace";
              return (
                <div
                  key={row.service}
                  className="rounded-xl p-4 space-y-3"
                  style={{ border: "1px solid var(--ua-line)", background: "var(--ua-panel)" }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold" style={{ color: "var(--ua-ink)" }}>
                        {info.title}
                      </h3>
                      <p className="text-[11px]" style={{ color: "var(--ua-muted)" }}>
                        Unit: {info.unitHint}
                        {!isMarketplace && row.fallbackWarning && row.fallbackCritical
                          ? ` · Fallback when allocation unknown: ${row.fallbackWarning.toLocaleString("en-US")} / ${row.fallbackCritical.toLocaleString("en-US")} ${info.unitHint}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.dashboardEnabled}
                          onChange={(e) =>
                            updateRow(row.service, { dashboardEnabled: e.target.checked })
                          }
                        />
                        <span>Dashboard</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.emailEnabled}
                          onChange={(e) =>
                            updateRow(row.service, { emailEnabled: e.target.checked })
                          }
                        />
                        <span>Email</span>
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    {!isMarketplace ? (
                      <div className="flex flex-col gap-1">
                        <span style={{ color: "var(--ua-muted)" }}>Threshold mode</span>
                        <AnalyticsSelect
                          ariaLabel={`${info.title} threshold mode`}
                          value={row.thresholdType}
                          onChange={(val) =>
                            updateRow(row.service, {
                              thresholdType: val as ThresholdType,
                            })
                          }
                          options={[
                            { value: "percent", label: "Percentage (%)" },
                            { value: "absolute", label: `Absolute (${info.unitHint})` },
                          ]}
                          className="w-full"
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1">
                        <span style={{ color: "var(--ua-muted)" }}>Threshold mode</span>
                        <div className="ua-control flex items-center" style={{ color: "var(--ua-muted)" }}>
                          Absolute USD
                        </div>
                      </div>
                    )}

                    <label className="flex flex-col gap-1">
                      <span style={{ color: "var(--ua-muted)" }}>
                        Warning ({isMarketplace ? "USD" : row.thresholdType === "percent" ? "%" : info.unitHint})
                      </span>
                      <input
                        type="number"
                        step={isMarketplace ? "0.01" : "1"}
                        min={isMarketplace ? "0.02" : "2"}
                        max={!isMarketplace && row.thresholdType === "percent" ? "100" : undefined}
                        className="ua-control"
                        value={row.warningInput}
                        onChange={(e) =>
                          updateRow(row.service, { warningInput: e.target.value })
                        }
                      />
                    </label>

                    <label className="flex flex-col gap-1">
                      <span style={{ color: "var(--ua-muted)" }}>
                        Critical ({isMarketplace ? "USD" : row.thresholdType === "percent" ? "%" : info.unitHint})
                      </span>
                      <input
                        type="number"
                        step={isMarketplace ? "0.01" : "1"}
                        min={isMarketplace ? "0.01" : "1"}
                        max={!isMarketplace && row.thresholdType === "percent" ? "99" : undefined}
                        className="ua-control"
                        value={row.criticalInput}
                        onChange={(e) =>
                          updateRow(row.service, { criticalInput: e.target.value })
                        }
                      />
                    </label>
                  </div>
                </div>
              );
            })}

            {error && (
              <p role="alert" className="text-xs font-medium" style={{ color: "var(--ua-bad)" }}>
                {error}
              </p>
            )}
            {statusMsg && (
              <p role="status" className="text-xs font-medium" style={{ color: "var(--ua-good)" }}>
                {statusMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" className="ua-control-btn" onClick={handleClose}>
                Cancel
              </button>
              <button type="submit" className="ua-primary-btn" disabled={saving}>
                {saving ? "Saving…" : "Save preferences"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
