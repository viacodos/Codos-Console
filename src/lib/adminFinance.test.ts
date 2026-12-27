import { describe, expect, it } from "vitest";
import {
  DASHBOARD_FINANCE_KEYS,
  buildFinanceMetrics,
  computeFinanceSummary,
  computeServiceReport,
  type TotalRow,
} from "./adminFinance";

const GLOBAL_TOTALS: TotalRow[] = [
  { service: "skybeak", action: "invoice", cents: 10000 },
  { service: "skybeak", action: "payment", cents: 6000 },
  { service: "marketplace", action: "topup", cents: 4500 },
  { service: "skybeak", action: "earned", cents: 3000 },
  { service: "skybeak", action: "expense", cents: 1000 },
  { service: "skybeak", action: "refund", cents: 500 },
  { service: "marketplace", action: "invoice", cents: 4000 },
  { service: "shared", action: "expense", cents: 1500 },
  { service: "call_colleague", action: "payment", cents: 5000 },
];

const BUYER_A_TOTALS: TotalRow[] = [
  { service: "skybeak", action: "invoice", cents: 10000 },
  { service: "skybeak", action: "payment", cents: 6000 },
  { service: "marketplace", action: "topup", cents: 4500 },
  { service: "skybeak", action: "earned", cents: 3000 },
  { service: "skybeak", action: "expense", cents: 1000 },
  { service: "skybeak", action: "refund", cents: 500 },
  { service: "marketplace", action: "invoice", cents: 4000 },
];

describe("adminFinance reconciliation helpers", () => {
  it("matches global Dashboard and Finance metrics for the full scenario", () => {
    const fin = computeFinanceSummary(GLOBAL_TOTALS, 5500);
    expect(fin).toMatchObject({
      cash: 15000,
      earned: 3000,
      cost: 2500,
      profit: 500,
      cashMovement: 12500,
      outstanding: 5500,
    });
    expect(fin.marginPct).toBeCloseTo(16.6667, 3);

    const metrics = buildFinanceMetrics(
      { customers: 2, subscriptions: 1, outstanding: 5500, totals: GLOBAL_TOTALS },
      true
    );
    expect(metrics["Net receipts"]).toBe("$150.00");
    expect(metrics["Recorded expenses"]).toBe("$25.00");
    expect(metrics["Earned revenue"]).toBe("$30.00");
    expect(metrics["Estimated profit"]).toBe("$5.00");
    expect(metrics["Margin"]).toBe("16.7%");
    expect(metrics["Cash movement"]).toBe("$125.00");
    expect(metrics["Outstanding invoices"]).toBe("$55.00");

    const dashboardSubset = Object.fromEntries(
      DASHBOARD_FINANCE_KEYS.map((key) => [key, metrics[key]])
    );
    expect(dashboardSubset).toEqual({
      "Net receipts": "$150.00",
      "Outstanding invoices": "$55.00",
      "Estimated profit": "$5.00",
    });
  });

  it("matches customer-scoped Finance metrics excluding shared overhead and other customers", () => {
    const metrics = buildFinanceMetrics(
      { customers: 2, subscriptions: 1, outstanding: 5500, totals: BUYER_A_TOTALS },
      true
    );
    expect(metrics["Net receipts"]).toBe("$100.00");
    expect(metrics["Recorded expenses"]).toBe("$10.00");
    expect(metrics["Earned revenue"]).toBe("$30.00");
    expect(metrics["Estimated profit"]).toBe("$20.00");
    expect(metrics["Margin"]).toBe("66.7%");
    expect(metrics["Cash movement"]).toBe("$90.00");
    expect(metrics["Outstanding invoices"]).toBe("$55.00");
  });

  it("reconciles service report rows with global totals", () => {
    const report = computeServiceReport(GLOBAL_TOTALS);
    const byId = Object.fromEntries(report.rows.map((r) => [r.id, r]));

    expect(byId.call_colleague).toMatchObject({ netReceipts: 5000, earned: 0, expenses: 0 });
    expect(byId.skybeak).toMatchObject({ netReceipts: 5500, earned: 3000, expenses: 1000 });
    expect(byId.marketplace).toMatchObject({ netReceipts: 4500, earned: 0, expenses: 0 });
    expect(byId.shared).toMatchObject({ netReceipts: 0, earned: 0, expenses: 1500 });

    const fin = computeFinanceSummary(GLOBAL_TOTALS, 5500);
    expect(report.total).toEqual({
      netReceipts: fin.cash,
      earned: fin.earned,
      expenses: fin.cost,
    });
  });

  it("marks profit and margin incomplete when no earned revenue is recorded", () => {
    const metrics = buildFinanceMetrics(
      {
        customers: 1,
        subscriptions: 0,
        outstanding: 1000,
        totals: [{ service: "skybeak", action: "expense", cents: 500 }],
      },
      true
    );
    expect(metrics["Earned revenue"]).toBe("Unverified");
    expect(metrics["Estimated profit"]).toBe("Incomplete");
    expect(metrics["Margin"]).toBe("Unavailable");
  });

  it("ignores gateway reserve/usage/release rows in financial totals", () => {
    const withGateway: TotalRow[] = [
      ...GLOBAL_TOTALS,
      { service: "marketplace", action: "reserve", cents: 700 },
      { service: "marketplace", action: "usage", cents: 500 },
      { service: "marketplace", action: "release", cents: 200 },
    ];
    expect(computeFinanceSummary(withGateway, 5500)).toEqual(
      computeFinanceSummary(GLOBAL_TOTALS, 5500)
    );
    expect(computeServiceReport(withGateway)).toEqual(
      computeServiceReport(GLOBAL_TOTALS)
    );
  });
});
