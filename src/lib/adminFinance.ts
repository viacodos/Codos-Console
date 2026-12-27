export type TotalRow = {
  service: string;
  action: string;
  cents: number | string;
};

export const ADMIN_SERVICES = {
  call_colleague: "Call Colleague",
  skybeak: "SkyBeak",
  marketplace: "API Marketplace",
  shared: "Shared",
} as const;

export const DASHBOARD_FINANCE_KEYS = [
  "Net receipts",
  "Outstanding invoices",
  "Estimated profit",
] as const;

export const formatUsd = (cents: number) =>
  (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });

export function sumTotals(
  totals: TotalRow[] | undefined,
  action: string,
  service?: string
): number {
  return (
    totals
      ?.filter((t) => t.action === action && (!service || service === t.service))
      .reduce((n, t) => n + Number(t.cents), 0) || 0
  );
}

export function computeFinanceSummary(
  totals: TotalRow[] | undefined,
  outstanding = 0
) {
  const cash =
    sumTotals(totals, "payment") +
    sumTotals(totals, "topup") -
    sumTotals(totals, "refund");
  const earned = sumTotals(totals, "earned");
  const cost = sumTotals(totals, "expense");
  const profit = earned - cost;
  const marginPct = earned ? (profit * 100) / earned : null;
  const cashMovement = cash - cost;
  return {
    cash,
    earned,
    cost,
    profit,
    marginPct,
    cashMovement,
    outstanding,
  };
}

export function computeServiceReport(totals: TotalRow[] | undefined) {
  const rows = (
    Object.entries(ADMIN_SERVICES) as [keyof typeof ADMIN_SERVICES, string][]
  ).map(([id, name]) => ({
    id,
    name,
    netReceipts:
      sumTotals(totals, "payment", id) +
      sumTotals(totals, "topup", id) -
      sumTotals(totals, "refund", id),
    earned: sumTotals(totals, "earned", id),
    expenses: sumTotals(totals, "expense", id),
  }));

  const total = rows.reduce(
    (acc, row) => ({
      netReceipts: acc.netReceipts + row.netReceipts,
      earned: acc.earned + row.earned,
      expenses: acc.expenses + row.expenses,
    }),
    { netReceipts: 0, earned: 0, expenses: 0 }
  );

  return { rows, total };
}

export function buildFinanceMetrics(
  summary:
    | {
        customers?: number;
        subscriptions?: number;
        outstanding?: number;
        totals?: TotalRow[];
      }
    | undefined,
  finance: boolean
): Record<string, string | number> {
  const metrics: Record<string, string | number> = {
    Customers: summary?.customers ?? "...",
    "Active subscriptions": summary?.subscriptions ?? "...",
  };

  if (finance && summary) {
    const fin = computeFinanceSummary(summary.totals, summary.outstanding || 0);
    Object.assign(metrics, {
      "Net receipts": formatUsd(fin.cash),
      "Recorded expenses": formatUsd(fin.cost),
      "Earned revenue": fin.earned ? formatUsd(fin.earned) : "Unverified",
      "Estimated profit": fin.earned ? formatUsd(fin.profit) : "Incomplete",
      Margin:
        fin.marginPct !== null ? fin.marginPct.toFixed(1) + "%" : "Unavailable",
      "Cash movement": formatUsd(fin.cashMovement),
      "Outstanding invoices": formatUsd(fin.outstanding),
    });
  }

  return metrics;
}
