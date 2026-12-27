"use client";

import React, { useState } from "react";
import { Clock, Search, Calendar, User, Send, XCircle, RefreshCw } from "lucide-react";
import { api, ccAuthFetch } from "./hooks";
import { ViewAllButton } from "./ViewAllButton";
import { useAdminStore } from "./CallColleagueContext";
import { AppointmentItem } from "./types";
import { Card, Button, Badge, Input, Select, Modal, Pagination } from "./ui";

interface BookingsManagerProps {
  limit?: number;
  onViewAll?: () => void;
}

export const BookingsManager: React.FC<BookingsManagerProps> = ({
  limit,
  onViewAll,
}) => {
  const { user, appointments, updateAppointmentStatus, rescheduleAppointment, refreshActivity, activityError } =
    useAdminStore();
  const [smsToast, setSmsToast] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [rescheduleTarget, setRescheduleTarget] =
    useState<AppointmentItem | null>(null);
  const [newDateSlot, setNewDateSlot] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [calendar, setCalendar] = useState(false);
  const [selectedDay, setSelectedDay] = useState("");
  const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: user?.timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const [now, setNow] = useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const today = formatter.format(now);
  const [month, setMonth] = useState(today.slice(0, 7));
  const origin = new Date(month + "-01T00:00:00Z");
  const shift = (delta: number) => {
    const next = new Date(origin);
    next.setUTCMonth(next.getUTCMonth() + delta);
    setMonth(next.toISOString().slice(0, 7));
    setSelectedDay("");
    setPage(1);
  };
  const count = new Date(Date.UTC(origin.getUTCFullYear(), origin.getUTCMonth()+1, 0)).getUTCDate();
  const dateOf = (apt: AppointmentItem) => apt.startsUtc ? formatter.format(new Date(apt.startsUtc)) : "";
  const matches = appointments.filter((apt) => {
    const matchesSearch =
      apt.clientName.toLowerCase().includes(search.toLowerCase()) ||
      apt.serviceName.toLowerCase().includes(search.toLowerCase()) ||
      apt.staffMember.toLowerCase().includes(search.toLowerCase());
    const matchesStatus =
      statusFilter === "all" || apt.status === statusFilter ||
      (statusFilter === "today" && dateOf(apt) === today && apt.status !== "cancelled") ||
      (statusFilter === "upcoming" && apt.startsUtc && Date.parse(apt.startsUtc) >= now && apt.status !== "cancelled");
    return matchesSearch && matchesStatus;
  });

  const filtered = calendar && !limit ? matches.filter(apt =>
    selectedDay ? dateOf(apt) === selectedDay : dateOf(apt).startsWith(month)
  ).sort((a,b) => (a.startsUtc ?? "").localeCompare(b.startsUtc ?? "")) : matches;
  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize))
  );
  const displayed = limit
    ? filtered.slice(0, limit)
    : filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const sendSmsReminder = async (apt: AppointmentItem) => {
    const apiBase =
      process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";
    try {
      const response = await ccAuthFetch(`${apiBase}/appointments/${encodeURIComponent(apt.id)}`, {
        method: "POST",
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      setSmsToast(result.deliveryMode === "twilio" ? "Reminder submitted to Twilio." : "Simulated reminder. No SMS sent.");
    } catch {
      setSmsToast("Could not send the reminder.");
    }
    setTimeout(() => setSmsToast(null), 3500);
  };

  const handleConfirmReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || !newDateSlot.trim()) return;
    if (!await rescheduleAppointment(rescheduleTarget.id, newDateSlot.trim())) return;
    setSmsToast(
      `Rescheduled ${rescheduleTarget.clientName} to ${newDateSlot.trim()}.`
    );
    setRescheduleTarget(null);
    setTimeout(() => setSmsToast(null), 3500);
  };



  return (
    <Card className="p-0 overflow-hidden">
      <div className="p-5 border-b border-slate-800/80 flex flex-col items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#14B8A6]" />
            Appointments
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {user?.googleCalendarConnected ? "Google Calendar connected" : "Workspace calendar"} / {user?.timezone || "UTC"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!limit && (
            <>
              <div className="cc-segment">
                {["List","Calendar"].map((name,index) => <button key={name} type="button"
                  aria-pressed={calendar === Boolean(index)}
                  onClick={() => { setCalendar(Boolean(index)); setSelectedDay(""); setPage(1); }}>{name}</button>)}
              </div>
              <div className="w-48 max-w-full">
                <Input
                  placeholder="Search client or staff..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  icon={<Search className="w-3.5 h-3.5" />}
                  className="py-1.5 text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                {["all", "today", "upcoming", "confirmed", "rescheduled", "cancelled"].map((st) => (
                  <button
                    key={st}
                    onClick={() => {
                      setStatusFilter(st);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize transition cursor-pointer ${statusFilter === st
                        ? "bg-[#14B8A6] text-[#0F172A]"
                        : "text-slate-400 hover:text-white"
                      }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </>
          )}

          <button
            onClick={refreshActivity}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300 transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh appointments
          </button>

          {activityError && <p role="alert">{activityError}</p>}
          {limit && onViewAll && (
            <ViewAllButton label="Manage all" count={appointments.length} onClick={onViewAll} />
          )}
        </div>
      </div>

      {smsToast && (
        <div className="mx-5 mt-4 p-3 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-xs text-[#14B8A6] flex items-center justify-between">
          <span>{smsToast}</span>
        </div>
      )}

      {calendar && !limit && <section className="p-4" aria-label="Booking calendar">
        <div className="cc-chart-head mb-4">
          <Button size="sm" variant="outline" onClick={() => shift(-1)} aria-label="Previous month">&larr;</Button>
          <strong>{origin.toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"})}</strong>
          <Button size="sm" variant="outline" onClick={() => shift(1)} aria-label="Next month">&rarr;</Button>
        </div>
        <div className="cc-calendar">
          {["Su","Mo","Tu","We","Th","Fr","Sa"].map(d => <span key={d}>{d}</span>)}
          {Array.from({length:count},(_,i) => {
            const day = month + "-" + String(i+1).padStart(2,"0");
            const total = matches.filter(a => dateOf(a) === day).length;
            return <button type="button" key={day} style={i===0?{gridColumnStart:origin.getUTCDay()+1}:undefined}
              aria-label={day + ", " + total + " appointments"} aria-pressed={selectedDay===day}
              aria-current={today===day?"date":undefined}
              onClick={() => { setSelectedDay(selectedDay===day?"":day); setPage(1); }}>
              {i+1}{total>0 && <small>{total}</small>}
            </button>;
          })}
        </div>
        <p className="cc-caption mt-2">{selectedDay || month} / {filtered.length} appointments. Undated records appear in List.</p>
      </section>}
      <div className="divide-y divide-slate-800/60">
        {displayed.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No appointments match your current filter.
          </div>
        ) : (
          displayed.map((apt) => (
            <div
              key={apt.id}
              className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-800/25 transition"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-bold text-white text-sm">
                    {apt.clientName}
                  </span>
                  <span className="text-xs text-slate-500 font-mono">
                    {apt.clientPhone}
                  </span>
                  <Badge
                    variant={
                      apt.status === "confirmed"
                        ? "success"
                        : apt.status === "rescheduled"
                          ? "warning"
                          : "default"
                    }
                  >
                    {apt.status}
                  </Badge>
                  <Badge variant="info">${apt.price}</Badge>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 pt-1">
                  <span className="font-medium text-[#14B8A6]">
                    {apt.serviceName}
                  </span>
                  <span className="flex items-center gap-1 text-slate-400">
                    <User className="w-3.5 h-3.5" /> {apt.staffMember}
                  </span>
                  <span className="flex items-center gap-1 text-[#2DD4BF] font-medium">
                    <Clock className="w-3.5 h-3.5" /> {apt.dateTime}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!apt.smsConsent || apt.status === "cancelled"}
                  title={apt.smsConsent ? "Send reminder" : "SMS consent required"}
                  onClick={() => sendSmsReminder(apt)}
                >
                  <Send className="w-3.5 h-3.5" /> SMS Reminder
                </Button>
                {apt.status !== "cancelled" && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setRescheduleTarget(apt);
                        setNewDateSlot("");
                      }}
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Reschedule
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        window.confirm("Cancel the appointment for " + apt.clientName + "?") && updateAppointmentStatus(apt.id, "cancelled")
                      }
                      className="text-rose-400 hover:text-rose-300"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Cancel
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {!limit && (
        <Pagination
          page={safePage}
          pageSize={pageSize}
          totalItems={filtered.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="appointments"
          className="px-5 py-3.5 border-t border-slate-800/80"
        />
      )}

      <Modal
        isOpen={!!rescheduleTarget}
        onClose={() => setRescheduleTarget(null)}
        title={`Reschedule Appointment — ${rescheduleTarget?.clientName}`}
      >
        <form onSubmit={handleConfirmReschedule} className="space-y-4">
          <p className="text-xs text-slate-400">
            Select or enter a new date & time slot for{" "}
            <strong className="text-white">
              {rescheduleTarget?.serviceName}
            </strong>{" "}
            with{" "}
            <strong className="text-white">
              {rescheduleTarget?.staffMember}
            </strong>
            .
          </p>
          {activityError && <p role="alert">{activityError}</p>}
          <Input
            type="datetime-local"
            label="New date and time in the business timezone"
            value={newDateSlot}
            onChange={(e) => setNewDateSlot(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRescheduleTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Confirm & Notify Client
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
};
