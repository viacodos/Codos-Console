"use client";

import React, { useMemo, useSyncExternalStore } from "react";
import { Clock, Globe } from "lucide-react";
import { Select } from "./ui";
import { browserTimezone, localPreview, timezoneOptionGroups } from "./timezones";

function subscribeMinute(cb: () => void) {
  const timer = window.setInterval(cb, 10000);
  document.addEventListener("visibilitychange", cb);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", cb);
  };
}

function getMinuteSnapshot() {
  return Math.floor(Date.now() / 60000);
}

interface TimezoneSelectProps {
  value: string;
  onChange: (timezone: string) => void;
  label?: string;
  id?: string;
}

export const TimezoneSelect: React.FC<TimezoneSelectProps> = ({
  value,
  onChange,
  label = "Operating Timezone",
  id,
}) => {
  const minute = useSyncExternalStore(subscribeMinute, getMinuteSnapshot, () => null);
  const groups = useMemo(
    () => (minute === null ? [] : timezoneOptionGroups(value, new Date(minute * 60000))),
    [value, minute]
  );

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="block text-xs font-semibold uppercase tracking-wider text-slate-300"
        >
          {label}
        </label>
        <button
          type="button"
          onClick={() => onChange(browserTimezone())}
          className="text-[11px] text-[#14B8A6] hover:text-[#2DD4BF] flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Globe className="w-3 h-3" aria-hidden="true" /> Auto-detect
        </button>
      </div>
      <Select
        id={id}
        aria-label={label}
        groups={groups}
        searchable
        searchPlaceholder="Search city, country, code, or UTC offset…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {minute !== null && (
        <p className="flex items-center gap-1.5 text-xs text-slate-400">
          <Clock size={13} aria-hidden="true" />
          {localPreview(value, new Date(minute * 60000))}
        </p>
      )}
    </div>
  );
};
