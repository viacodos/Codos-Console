"use client";

import React, { useState, useEffect } from "react";
import { PhoneCall, Clock, Search, Play, Pause, Volume2, MessageSquare, FileText } from "lucide-react";
import { ViewAllButton } from "./ViewAllButton";
import { useAdminStore } from "./CallColleagueContext";
import { CallLogItem } from "./types";
import { Card, Button, Badge, Input, Modal, Pagination, cn } from "./ui";

interface CallDetailModalProps {
  call: CallLogItem | null;
  onClose: () => void;
}

const CallDetailModalContent: React.FC<{
  call: CallLogItem;
  onClose: () => void;
}> = ({ call, onClose }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          setIsPlaying(false);
          return 0;
        }
        return prev + 2 * playbackSpeed;
      });
    }, 200);
    return () => clearInterval(interval);
  }, [isPlaying, playbackSpeed]);

  const toggleTranscriptPlayback = () => {
    if (isPlaying) {
      setIsPlaying(false);
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      return;
    }

    setIsPlaying(true);
    if ("speechSynthesis" in window && call.transcript.length > 0) {
      window.speechSynthesis.cancel();
      const combined = call.transcript.map((t) => t.text).join(" ... ");
      const utterance = new SpeechSynthesisUtterance(combined);
      utterance.rate = playbackSpeed;
      utterance.onend = () => {
        setIsPlaying(false);
        setProgress(100);
      };
      window.speechSynthesis.speak(utterance);
    }
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(playbackSpeed) + 1) % speeds.length];
    setPlaybackSpeed(next);
  };

  return (
    <Modal
      drawer
      isOpen={true}
      onClose={onClose}
      title={`Call Recording & Transcript — ${call.callerName}`}
      className="max-w-2xl"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-950 border border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-[#14B8A6]/15 text-[#14B8A6]">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-bold text-white text-sm">
                {call.callerName}{" "}
                <span className="text-slate-400 font-normal">
                  ({call.callerPhone})
                </span>
              </h4>
              <p className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
                <Clock className="w-3 h-3" /> {call.timestamp} • Duration:{" "}
                {call.duration}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Badge
              variant={
                call.sentiment === "positive"
                  ? "success"
                  : call.sentiment === "urgent"
                    ? "warning"
                    : "default"
              }
            >
              Sentiment: {call.sentiment}
            </Badge>
            <Badge variant="info">{call.status.toUpperCase()}</Badge>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Volume2 className="w-4 h-4 text-[#14B8A6]" />
              {call.recordingUrl ? "Call Recording" : "Transcript Audio Preview"}
            </span>
            <span className="font-mono text-slate-400">{call.duration}</span>
          </div>

          {call.recordingUrl ? (
            <audio
              controls
              preload="metadata"
              src={call.recordingUrl}
              className="w-full h-9"
            />
          ) : (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleTranscriptPlayback}
                className="w-9 h-9 rounded-full bg-[#14B8A6] hover:bg-[#0D9488] text-[#0F172A] flex items-center justify-center transition cursor-pointer shrink-0"
                aria-label={isPlaying ? "Pause audio" : "Play audio"}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" />
                )}
              </button>

              <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#14B8A6] transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <button
                type="button"
                onClick={cycleSpeed}
                className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono text-slate-300 hover:text-white cursor-pointer shrink-0"
                title="Change Playback Speed"
              >
                {playbackSpeed}x
              </button>
            </div>
          )}
        </div>

        <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800">
          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-1.5">
            <FileText className="w-3.5 h-3.5 text-[#14B8A6]" /> AI Call Summary
            & Intent
          </h5>
          <p className="text-xs text-slate-200 leading-relaxed">
            {call.summary}
          </p>
          {call.serviceRequested && (
            <p className="text-xs text-[#14B8A6] font-medium mt-2">
              Requested Service: {call.serviceRequested}
            </p>
          )}
        </div>

        <div>
          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-2.5">
            <MessageSquare className="w-3.5 h-3.5 text-[#14B8A6]" />{" "}
            Turn-by-Turn Conversation Transcript
          </h5>
          <div className="max-h-60 overflow-y-auto space-y-2.5 p-3.5 rounded-xl bg-slate-950 border border-slate-800">
            {call.transcript.map((line, i) => (
              <div
                key={i}
                className={cn(
                  "p-3 rounded-xl text-xs max-w-[88%]",
                  line.role === "agent"
                    ? "bg-[#14B8A6]/15 border border-[#14B8A6]/35 text-teal-100 mr-auto"
                    : "bg-slate-900 border border-slate-800 text-slate-200 ml-auto"
                )}
              >
                <span className="font-bold text-[10px] uppercase tracking-wider block mb-1 opacity-70">
                  {line.role === "agent" ? "AI Receptionist" : call.callerName}
                </span>
                {line.text}
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close Inspector
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export const CallDetailModal: React.FC<CallDetailModalProps> = ({
  call,
  onClose,
}) => {
  if (!call) return null;
  return <CallDetailModalContent key={call.id} call={call} onClose={onClose} />;
};

interface CallLogsTableProps {
  limit?: number;
  onViewAll?: () => void;
}

export const CallLogsTable: React.FC<CallLogsTableProps> = ({
  limit,
  onViewAll,
}) => {
  const { callLogs, activityError, refreshActivity } = useAdminStore();
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedCall, setSelectedCall] = useState<CallLogItem | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filtered = callLogs.filter((call) => {
    const matchesSearch =
      call.callerName.toLowerCase().includes(search.toLowerCase()) ||
      call.callerPhone.includes(search) ||
      call.summary.toLowerCase().includes(search.toLowerCase());
    const matchesStatus =
      statusFilter === "all" || call.status === statusFilter;
    const day = call.createdAt?.slice(0, 10);
    return matchesSearch && matchesStatus &&
      (!from || (day && day >= from)) && (!until || (day && day <= until));
  });

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize))
  );
  const displayedCalls = limit
    ? filtered.slice(0, limit)
    : filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const downloadCalls = () => {
    const quote = (value: string) => {
      const text = /^[\s]*[=+@-]/.test(value) ? "'" + value : value;
      return '"' + text.replaceAll('"', '""') + '"';
    };
    const rows = filtered.map(c => [c.createdAt ?? c.timestamp, c.callerName, c.callerPhone,
      c.status, c.duration, String(c.billedMinutes ?? "")].map(quote).join(","));
    const csv = ["Time,Caller,Number,Outcome,Duration,Billed minutes", ...rows].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "call-history.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getStatusBadge = (status: CallLogItem["status"]) => {
    switch (status) {
      case "booked":
        return <Badge variant="success">Appointment Booked</Badge>;
      case "transferred":
        return <Badge variant="warning">Warm Transferred</Badge>;
      case "completed":
        return <Badge variant="info">FAQ Answered</Badge>;
      case "missed":
        return <Badge variant="default">Missed</Badge>;
    }
  };

  return (
    <Card className="p-0 overflow-hidden">
      <div className="p-5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <PhoneCall className="w-4 h-4 text-[#14B8A6]" />
            Call history and transcripts
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Select a call to review its transcript and any available recording.
          </p>
        </div>

        {activityError && <p role="alert">{activityError}</p>}
        {!limit ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="From date UTC" value={from} onChange={e => setFrom(e.target.value)} />
            <Input type="date" aria-label="Through date UTC" value={until} onChange={e => setUntil(e.target.value)} />
            <Button size="sm" variant="outline" onClick={refreshActivity}>Refresh</Button>
            <Button size="sm" variant="outline" disabled={!filtered.length} onClick={downloadCalls}>Export CSV</Button>
            <div className="w-56">
              <Input
                placeholder="Search caller or topic..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                icon={<Search className="w-3.5 h-3.5" />}
                className="py-1.5 text-xs"
              />
            </div>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              {["all", "booked", "completed", "transferred"].map((st) => (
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
          </div>
        ) : (
          onViewAll && (
            <ViewAllButton label="View all calls" count={callLogs.length} onClick={onViewAll} />
          )
        )}
      </div>

      <div className="cc-call-table overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400 bg-slate-950/40">
              <th className="py-3.5 px-5">Caller</th>
              <th className="py-3.5 px-4">Outcome</th>
              <th className="py-3.5 px-4">AI Summary</th>
              <th className="py-3.5 px-4">Duration</th>
              <th className="py-3.5 px-4">Time</th>
              <th className="py-3.5 px-5 text-right">Recording</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 text-xs">
            {displayedCalls.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="py-8 px-5 text-center text-xs text-slate-500"
                >
                  No calls match your current filter.
                </td>
              </tr>
            ) : (
              displayedCalls.map((call) => (
                <tr
                  key={call.id}
                  onClick={() => setSelectedCall(call)}
                  className="hover:bg-slate-800/40 transition cursor-pointer group"
                >
                  <td className="py-4 px-5">
                    <div className="font-semibold text-white group-hover:text-[#14B8A6] transition">
                      {call.callerName}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {call.callerPhone}
                    </div>
                  </td>
                  <td className="py-4 px-4">{getStatusBadge(call.status)}</td>
                  <td className="py-4 px-4 max-w-xs">
                    <p className="text-slate-300 line-clamp-1">{call.summary}</p>
                    {call.serviceRequested && (
                      <span className="text-[11px] text-[#14B8A6] font-medium">
                        {call.serviceRequested}
                      </span>
                    )}
                  </td>
                  <td className="py-4 px-4 font-mono text-slate-300">
                    {call.duration}
                  </td>
                  <td className="py-4 px-4 text-slate-400">{call.timestamp}</td>
                  <td className="py-4 px-5 text-right">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCall(call);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#14B8A6]/15 hover:bg-[#14B8A6]/25 text-[#14B8A6] border border-[#14B8A6]/30 font-semibold transition cursor-pointer"
                    >
                      <FileText className="w-3 h-3" /> Details
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!limit && (
        <Pagination
          page={safePage}
          pageSize={pageSize}
          totalItems={filtered.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="calls"
          className="px-5 py-3.5 border-t border-slate-800/80"
        />
      )}

      <CallDetailModal
        call={selectedCall}
        onClose={() => setSelectedCall(null)}
      />
    </Card>
  );
};
