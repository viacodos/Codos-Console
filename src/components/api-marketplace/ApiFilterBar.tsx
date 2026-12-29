"use client";

import { Search } from "lucide-react";
import { API_AUTH_METHODS, API_CATEGORIES } from "@/lib/apiMarketplaceApi";
import type { ApiAuthMethod, ApiCategory } from "./types";
import { MarketplaceSelect } from "./MarketplaceSelect";

export type ApiPricingFilter = "All" | "Pay-per-Request" | "Monthly Subscription";
export type ApiSortOption = "Featured" | "Lowest Latency" | "Highest Uptime";

interface Props {
  search: string;
  onSearch: (value: string) => void;
  category: "All" | ApiCategory;
  onCategory: (value: "All" | ApiCategory) => void;
  pricing: ApiPricingFilter;
  onPricing: (value: ApiPricingFilter) => void;
  auth: "All" | ApiAuthMethod;
  onAuth: (value: "All" | ApiAuthMethod) => void;
  sort: ApiSortOption;
  onSort: (value: ApiSortOption) => void;
}

export default function ApiFilterBar(props: Props) {
  return (
    <div className="glass-panel rounded-2xl p-3 sm:p-4 space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#CBD5E1]" />
        <input value={props.search} onChange={(event) => props.onSearch(event.target.value)} placeholder="Search Via Codos APIs and capabilities..." className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#0F172A]/40 border border-[#F1F5F9]/12 text-sm outline-none focus:border-[#14B8A6]" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
        <MarketplaceSelect
          ariaLabel="Filter by category"
          value={props.category}
          onChange={(val) => props.onCategory(val as "All" | ApiCategory)}
          options={[
            { value: "All", label: "All Categories" },
            ...API_CATEGORIES.map((item) => ({ value: item, label: item })),
          ]}
          className="w-full"
        />
        <MarketplaceSelect
          ariaLabel="Filter by pricing"
          value={props.pricing}
          onChange={(val) => props.onPricing(val as ApiPricingFilter)}
          options={[
            { value: "All", label: "All Pricing" },
            { value: "Pay-per-Request", label: "Pay-per-Request" },
            { value: "Monthly Subscription", label: "Monthly Subscription" },
          ]}
          className="w-full"
        />
        <MarketplaceSelect
          ariaLabel="Filter by auth type"
          value={props.auth}
          onChange={(val) => props.onAuth(val as "All" | ApiAuthMethod)}
          options={[
            { value: "All", label: "All Auth Types" },
            ...API_AUTH_METHODS.map((item) => ({ value: item, label: item })),
          ]}
          className="w-full"
        />
        <MarketplaceSelect
          ariaLabel="Sort APIs"
          value={props.sort}
          onChange={(val) => props.onSort(val as ApiSortOption)}
          options={[
            { value: "Featured", label: "Featured" },
            { value: "Lowest Latency", label: "Lowest Latency" },
            { value: "Highest Uptime", label: "Highest Uptime" },
          ]}
          className="w-full"
        />
      </div>
    </div>
  );
}
