"use client";

import { Search } from "lucide-react";
import type { ModelCategory } from "./types";

export type PricingFilter = "All" | "Pay-as-you-go" | "Subscription";
export type SortOption = "Featured" | "Lowest Latency" | "Newest";

export const MODEL_CATEGORIES: ModelCategory[] = [
  "Text generation & LLMs",
  "Industry-specific AI",
];

interface Props {
  search: string;
  onSearch: (value: string) => void;
  category: "All" | ModelCategory;
  onCategory: (value: "All" | ModelCategory) => void;
  pricing: PricingFilter;
  onPricing: (value: PricingFilter) => void;
  sort: SortOption;
  onSort: (value: SortOption) => void;
}

const selectClass = "h-9 rounded-lg bg-[#0B1120] text-slate-100 border border-slate-700/80 px-3 text-xs focus:border-teal-400 focus:outline-none";
const optionClass = "bg-[#0B1120] text-slate-100";

export default function ModelFilterBar(props: Props) {
  return (
    <div className="glass-panel rounded-2xl p-3 sm:p-4 space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#CBD5E1]" />
        <input
          value={props.search}
          onChange={(event) => props.onSearch(event.target.value)}
          placeholder="Search Via Codos models or use cases..."
          className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#0F172A]/40 border border-[#F1F5F9]/12 text-sm outline-none focus:border-[#14B8A6]"
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <select value={props.category} onChange={(event) => props.onCategory(event.target.value as "All" | ModelCategory)} className={selectClass}>
          <option className={optionClass} value="All">All Categories</option>
          {MODEL_CATEGORIES.map((category) => <option className={optionClass} key={category} value={category}>{category}</option>)}
        </select>
        <select value={props.pricing} onChange={(event) => props.onPricing(event.target.value as PricingFilter)} className={selectClass}>
          <option className={optionClass}>All</option>
          <option className={optionClass}>Pay-as-you-go</option>
          <option className={optionClass}>Subscription</option>
        </select>
        <select value={props.sort} onChange={(event) => props.onSort(event.target.value as SortOption)} className={selectClass}>
          <option className={optionClass}>Featured</option>
          <option className={optionClass}>Lowest Latency</option>
          <option className={optionClass}>Newest</option>
        </select>
      </div>
    </div>
  );
}
