import { describe, expect, it } from "vitest";
import type { AccountValuation, CurrentAccountValuation, Holding } from "@/lib/types";
import {
  DEFAULT_AFTER_TAX,
  computeNetValuation,
  exitCostsByAccount,
  gainByAccountFromValuations,
  parseAfterTaxConfig,
  readAfterTaxConfig,
  type AfterTaxConfig,
} from "./after-tax";

const acct = (accountId: string, totalValueBase: number): CurrentAccountValuation =>
  ({ accountId, totalValueBase }) as CurrentAccountValuation;

const holding = (
  accountId: string,
  symbol: string,
  quantity: number,
  openDate: string,
  value: number,
  cost: number,
): Holding =>
  ({
    accountId,
    instrument: { symbol },
    quantity,
    openDate,
    marketValue: { local: value, base: value },
    costBasis: { local: cost, base: cost },
  }) as unknown as Holding;

const cfg = (over: Partial<AfterTaxConfig> = {}): AfterTaxConfig => ({
  ...DEFAULT_AFTER_TAX,
  enabled: true,
  rate: 0.2,
  ...over,
});

describe("readAfterTaxConfig", () => {
  it.each([undefined, null, "x", [], { rate: 5 }, { version: 9 }])(
    "falls back to the default (off) for %j",
    (raw) => {
      expect(readAfterTaxConfig(raw)).toEqual(DEFAULT_AFTER_TAX);
    },
  );

  it("is off with no rate by default", () => {
    expect(DEFAULT_AFTER_TAX.enabled).toBe(false);
    expect(DEFAULT_AFTER_TAX.rate).toBe(0);
  });
});

describe("parseAfterTaxConfig", () => {
  it("accepts a full config and fills omitted fields", () => {
    const parsed = parseAfterTaxConfig({
      rate: 0.25,
      exitCosts: [{ symbolPrefix: " bond ", feePerUnit: 1, openedBefore: "2024-01-01" }],
    });
    expect(parsed).toEqual({
      version: 1,
      enabled: false,
      rate: 0.25,
      exemptAccountIds: [],
      exitCosts: [{ symbolPrefix: "bond", feePerUnit: 1, openedBefore: "2024-01-01" }],
    });
  });

  it.each([
    [{ rate: 19 }, "rate"],
    [{ exemptAccountIds: [1] }, "exemptAccountIds"],
    [{ exitCosts: [{ symbolPrefix: "", feePerUnit: 1 }] }, "symbolPrefix"],
    [{ exitCosts: [{ symbolPrefix: "X", feePerUnit: -1 }] }, "feePerUnit"],
    [{ exitCosts: [{ symbolPrefix: "X", feePerUnit: 1, openedFrom: "01.01.2024" }] }, "openedFrom"],
  ])("rejects %j with a message naming %s", (raw, field) => {
    expect(() => parseAfterTaxConfig(raw)).toThrow(field);
  });
});

describe("gainByAccountFromValuations", () => {
  it("is investment market value − cost basis per real account id", () => {
    const vals = [
      { accountId: "A", investmentMarketValueBase: 5000, costBasisBase: 3000 },
      { accountId: "B", investmentMarketValueBase: 900, costBasisBase: 1000 },
    ] as AccountValuation[];
    expect(gainByAccountFromValuations(vals)).toEqual({ A: 2000, B: -100 });
  });
});

describe("exitCostsByAccount", () => {
  const rules = [
    { symbolPrefix: "BOND", feePerUnit: 2, openedBefore: "2024-09-01", capAtGain: true },
    { symbolPrefix: "BOND", feePerUnit: 3, openedFrom: "2024-09-01", capAtGain: true },
  ];

  it("applies the first matching rule by symbol prefix and open date", () => {
    const costs = exitCostsByAccount(
      [
        holding("A", "BOND0824", 10, "2024-08-16", 1100, 1000),
        holding("A", "bond0925", 5, "2025-09-10", 550, 500),
        holding("A", "STOCK", 3, "2024-01-01", 900, 300),
      ],
      rules,
    );
    expect(costs).toEqual({ A: 35 });
  });

  it("caps the fee at the holding's gain when asked", () => {
    expect(
      exitCostsByAccount([holding("A", "BOND1126", 4, "2026-11-01", 406, 400)], rules),
    ).toEqual({ A: 6 });
  });

  it("does nothing without rules", () => {
    expect(exitCostsByAccount([holding("A", "BOND", 1, "2024-01-01", 110, 100)], [])).toEqual({});
  });
});

describe("computeNetValuation", () => {
  const accounts = [acct("TAX", 5000), acct("FREE", 4000)];
  const gains = { TAX: 1000, FREE: 800 };

  it("taxes taxable accounts and leaves exempt ones", () => {
    const r = computeNetValuation(accounts, 9000, gains, cfg({ exemptAccountIds: ["FREE"] }));
    expect(r.deductionByAccount).toEqual({ TAX: 200, FREE: 0 });
    expect(r.netTotalBase).toBeCloseTo(8800);
    expect(r.netAccounts.find((a) => a.accountId === "TAX")?.totalValueBase).toBeCloseTo(4800);
  });

  it("floors losses at zero", () => {
    const r = computeNetValuation([acct("L", 900)], 900, { L: -100 }, cfg());
    expect(r.totalDeductionBase).toBe(0);
  });

  it("takes exit costs first, then taxes the remaining gain", () => {
    const r = computeNetValuation([acct("B", 1650)], 1650, { B: 150 }, cfg(), { B: 35 });
    expect(r.deductionByAccount.B).toBeCloseTo(35 + 0.2 * 115);
  });

  it("still charges exit costs on exempt accounts", () => {
    const r = computeNetValuation(
      [acct("B", 1650)],
      1650,
      { B: 150 },
      cfg({ exemptAccountIds: ["B"] }),
      { B: 35 },
    );
    expect(r.deductionByAccount.B).toBe(35);
  });

  it("deducts nothing with a zero rate and no exit costs", () => {
    const r = computeNetValuation(accounts, 9000, gains, cfg({ rate: 0 }));
    expect(r.netTotalBase).toBe(9000);
  });
});
