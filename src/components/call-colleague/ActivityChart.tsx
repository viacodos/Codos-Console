"use client";

import { useId, useState } from "react";
import { dailyCalls } from "./activity";
import type { CallLogItem } from "./types";
import { Card } from "./ui";

export function ActivityChart({calls}: {calls: CallLogItem[]}) {
  const [days, setDays] = useState(7);
  const id = useId();
  const data = dailyCalls(calls, days);
  const total = data.reduce((sum, item) => sum + item.count, 0);
  const peak = Math.max(1, ...data.map(d => d.count));
  const x = (i: number) => i * 500 / (days - 1);
  const y = (value: number) => 136 - value * 126 / peak;
  const path = data.map((d,i) => (i ? "L" : "M") + x(i) + "," + y(d.count)).join(" ");
  const label = (date: string) => new Date(date).toLocaleDateString("en-US", {month:"short",day:"numeric", timeZone:"UTC"});
  return <Card className="p-5">
    <div className="cc-chart-head">
      <div><h3>Call activity</h3><p>{total} calls over the last {days} days (UTC)</p></div>
      <div className="cc-segment">{[7,30].map(n =>
        <button key={n} type="button" aria-pressed={n === days} onClick={() => setDays(n)}>{n} days</button>
      )}</div>
    </div>
    {total ? <>
      <svg className="w-full h-36 mt-4 overflow-visible" role="img"
        aria-label={data.map(d => label(d.day) + " " + d.count + " calls").join(", ")}
        viewBox="0 0 500 140" preserveAspectRatio="none">
        <defs><linearGradient id={id} x2="0" y2="1">
          <stop stopColor="var(--cc-brand)" stopOpacity=".28"/>
          <stop offset="1" stopColor="var(--cc-brand)" stopOpacity=".015"/>
        </linearGradient></defs>
        {[10,52,94,136].map(level => <path key={level} d={"M0 "+level+" H500"} stroke="var(--cc-line)" strokeDasharray="4 4"/>)}
        <path d={path+" L500 136 H0 Z"} fill={"url(#"+id+")"}/>
        <path d={path} stroke="var(--cc-brand)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" fill="none"/>
        {data.map((d,i) => <g key={d.day}>
          <circle cx={x(i)} cy={y(d.count)} r={days===7?4:2} fill="var(--cc-brand)"/>
          <rect x={x(i)-x(1)/2} width={x(1)} height="140" fill="transparent">
            <title>{label(d.day)} / {d.count} calls</title>
          </rect>
        </g>)}
      </svg>
      <div className="cc-caption flex justify-between mt-2">
        <span>{label(data[0].day)}</span><span>Peak {peak} calls</span><span>{label(data[days-1].day)}</span>
      </div>
    </> : <div className="cc-caption grid place-content-center h-44 text-center">No dated calls in this period.</div>}
  </Card>;
}
