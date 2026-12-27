import { expect, it } from "vitest";
import { groupCustomerBilling, type Entry } from "./customerBilling";

it("applies linked cash amounts once and keeps standalone receipts separate", () => {
  const invoice: Entry = {id: 1, action: "invoice", cents: 2000, units: null,
    related: null, service: "call_colleague", reference: null, created_at: "2026-12-01"};
  const partial: Entry = {...invoice, id: 2, action: "payment", cents: 500, related: 1};
  const topup: Entry = {...invoice, id: 3, action: "topup", cents: 1500, units: 100, related: 1};
  const standalone: Entry = {...topup, id: 4, related: null};
  expect(groupCustomerBilling([invoice, partial, standalone]).due(invoice)).toBe(1500);
  const report = groupCustomerBilling([invoice, partial, topup, standalone]);
  expect(report.due(invoice)).toBe(0);
  expect(report.payments.get(1)).toEqual([partial, topup]);
  expect(report.transactions).toEqual([partial, topup, standalone]);
});

it("matches admin outstanding across partial payments, refunds, standalone and linked top-ups", () => {
  const invoice1: Entry = {
    id: 1,
    action: "invoice",
    cents: 10000,
    units: null,
    related: null,
    service: "skybeak",
    reference: "inv-1",
    created_at: "2026-12-26T00:00:00Z",
  };
  const payment1: Entry = {
    ...invoice1,
    id: 2,
    action: "payment",
    cents: 6000,
    related: 1,
    reference: "pay-1",
  };
  const standaloneTopup: Entry = {
    id: 3,
    action: "topup",
    cents: 2000,
    units: 2000,
    related: null,
    service: "marketplace",
    reference: "top-1",
    created_at: "2026-12-26T00:00:00Z",
  };
  const refund1: Entry = {
    ...invoice1,
    id: 4,
    action: "refund",
    cents: 500,
    related: 2,
    reference: "ref-1",
  };
  const invoice2: Entry = {
    id: 5,
    action: "invoice",
    cents: 4000,
    units: null,
    related: null,
    service: "marketplace",
    reference: "inv-2",
    created_at: "2026-12-26T00:00:00Z",
  };
  const linkedTopup: Entry = {
    ...invoice2,
    id: 6,
    action: "topup",
    cents: 2500,
    units: 2500,
    related: 5,
    reference: "top-2",
  };

  const report = groupCustomerBilling([
    invoice1,
    payment1,
    standaloneTopup,
    refund1,
    invoice2,
    linkedTopup,
  ]);
  expect(report.due(invoice1)).toBe(4000);
  expect(report.due(invoice2)).toBe(1500);
  expect(report.invoices.reduce((sum, inv) => sum + report.due(inv), 0)).toBe(5500);
  expect(report.payments.get(1)).toEqual([payment1]);
  expect(report.payments.get(5)).toEqual([linkedTopup]);
  expect(report.transactions).toHaveLength(4);
});
