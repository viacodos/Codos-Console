export const groups = [
  { name: "Dashboard", tabs: { overview: "Dashboard" } },
  { name: "Customers", tabs: { customers: "All customers", subscriptions: "Subscriptions" } },
  { name: "Payments & Top-ups", tabs: { payments: "Payments", topups: "Top-ups", invoices: "Invoices", refunds: "Refunds" } },
  { name: "Finance", tabs: { finance: "Revenue & profit", expenses: "Expenses", reports: "Financial reports" } },
  { name: "Services", tabs: { call_colleague: "Call Colleague", skybeak: "SkyBeak", marketplace: "API Marketplace" } },
  { name: "Infrastructure", tabs: { providers: "Provider balances", health: "System health", usage: "Usage analytics" } },
  { name: "Settings", tabs: { settings: "Admin accounts", security: "Security", "audit-logs": "Audit logs" } },
] as const;

export function canView(id: string, permission: string) {
  return permission === "owner" || ["overview", "customers", "subscriptions"].includes(id)
    || (permission === "support" && id === "audit-logs")
    || (permission === "finance" && !["settings", "security"].includes(id));
}
