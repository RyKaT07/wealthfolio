import type { AccountValuation, CurrentAccountValuation, Holding } from "@/lib/types";

// Opt-in "net worth if sold today": values net of an estimated tax on unrealised gains
// plus optional per-instrument exit costs. Stored server-side in Settings.afterTax.
// Holds no jurisdiction rules: the rate and exit costs are whatever the user enters.

export const AFTER_TAX_CONFIG_VERSION = 1;

export interface ExitCostRule {
  /** Matches instruments whose symbol starts with this text (case-insensitive). */
  symbolPrefix: string;
  /** Cost of selling or redeeming one unit, in the base currency. */
  feePerUnit: number;
  /** Only holdings opened before this date (YYYY-MM-DD). */
  openedBefore?: string;
  /** Only holdings opened on or after this date (YYYY-MM-DD). */
  openedFrom?: string;
  /** Never charge more than the holding's unrealised gain. */
  capAtGain?: boolean;
}

export interface AfterTaxConfig {
  version: number;
  enabled: boolean;
  /** Tax rate on unrealised gains as a fraction, e.g. 0.2 for 20%. */
  rate: number;
  /** Accounts whose gains are not taxed (exit costs still apply). */
  exemptAccountIds: string[];
  exitCosts: ExitCostRule[];
}

export const DEFAULT_AFTER_TAX: AfterTaxConfig = {
  version: AFTER_TAX_CONFIG_VERSION,
  enabled: false,
  rate: 0,
  exemptAccountIds: [],
  exitCosts: [],
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function parseRule(raw: unknown, index: number): ExitCostRule {
  const where = `exitCosts[${index}]`;
  if (!isObject(raw)) throw new Error(`${where} must be an object`);
  const { symbolPrefix, feePerUnit, openedBefore, openedFrom, capAtGain } = raw;
  if (typeof symbolPrefix !== "string" || symbolPrefix.trim() === "")
    throw new Error(`${where}.symbolPrefix must be a non-empty string`);
  if (typeof feePerUnit !== "number" || !Number.isFinite(feePerUnit) || feePerUnit < 0)
    throw new Error(`${where}.feePerUnit must be a number ≥ 0`);
  for (const [name, value] of [
    ["openedBefore", openedBefore],
    ["openedFrom", openedFrom],
  ] as const) {
    if (value !== undefined && (typeof value !== "string" || !DATE_RE.test(value)))
      throw new Error(`${where}.${name} must be a YYYY-MM-DD date`);
  }
  if (capAtGain !== undefined && typeof capAtGain !== "boolean")
    throw new Error(`${where}.capAtGain must be true or false`);
  return {
    symbolPrefix: symbolPrefix.trim(),
    feePerUnit,
    ...(openedBefore !== undefined ? { openedBefore: openedBefore as string } : {}),
    ...(openedFrom !== undefined ? { openedFrom: openedFrom as string } : {}),
    ...(capAtGain !== undefined ? { capAtGain } : {}),
  };
}

/** Validates a config (e.g. pasted JSON). Throws with a readable message. */
export function parseAfterTaxConfig(raw: unknown): AfterTaxConfig {
  if (!isObject(raw)) throw new Error("Configuration must be a JSON object");
  const { version, enabled, rate, exemptAccountIds, exitCosts } = raw;
  if (version !== undefined && version !== AFTER_TAX_CONFIG_VERSION)
    throw new Error(`Unsupported version ${JSON.stringify(version)}`);
  if (enabled !== undefined && typeof enabled !== "boolean")
    throw new Error("enabled must be true or false");
  if (rate !== undefined && (typeof rate !== "number" || !(rate >= 0 && rate <= 1)))
    throw new Error("rate must be a fraction between 0 and 1");
  if (
    exemptAccountIds !== undefined &&
    !(Array.isArray(exemptAccountIds) && exemptAccountIds.every((id) => typeof id === "string"))
  )
    throw new Error("exemptAccountIds must be a list of account ids");
  if (exitCosts !== undefined && !Array.isArray(exitCosts))
    throw new Error("exitCosts must be a list");
  return {
    version: AFTER_TAX_CONFIG_VERSION,
    enabled: (enabled as boolean | undefined) ?? DEFAULT_AFTER_TAX.enabled,
    rate: (rate as number | undefined) ?? DEFAULT_AFTER_TAX.rate,
    exemptAccountIds: [...new Set((exemptAccountIds as string[] | undefined) ?? [])],
    exitCosts: ((exitCosts as unknown[] | undefined) ?? []).map(parseRule),
  };
}

/** Reads the stored setting; anything missing or invalid falls back to the default (off). */
export function readAfterTaxConfig(raw: unknown): AfterTaxConfig {
  try {
    return raw == null ? DEFAULT_AFTER_TAX : parseAfterTaxConfig(raw);
  } catch {
    return DEFAULT_AFTER_TAX;
  }
}

/**
 * Unrealised gain (base currency) per account: investment market value − cost basis.
 * Portfolio-wide holdings carry a synthetic "all" account id, so per-account figures
 * come from valuations.
 */
export function gainByAccountFromValuations(
  valuations: AccountValuation[] | undefined,
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const v of valuations ?? []) {
    map[v.accountId] = (v.investmentMarketValueBase ?? 0) - (v.costBasisBase ?? 0);
  }
  return map;
}

function openedOn(holding: Holding): string | null {
  if (!holding.openDate) return null;
  const d = new Date(holding.openDate);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function ruleFor(holding: Holding, rules: ExitCostRule[]): ExitCostRule | undefined {
  const symbol = (holding.instrument?.symbol ?? "").toUpperCase();
  const opened = openedOn(holding);
  return rules.find((r) => {
    if (!symbol.startsWith(r.symbolPrefix.toUpperCase())) return false;
    if (r.openedBefore && !(opened && opened < r.openedBefore)) return false;
    if (r.openedFrom && !(opened && opened >= r.openedFrom)) return false;
    return true;
  });
}

/** Exit cost per account from the first matching rule of each holding. Pass per-account holdings. */
export function exitCostsByAccount(
  holdings: Holding[] | undefined,
  rules: ExitCostRule[],
): Record<string, number> {
  const map: Record<string, number> = {};
  if (rules.length === 0) return map;
  for (const h of holdings ?? []) {
    const rule = ruleFor(h, rules);
    if (!rule) continue;
    let fee = rule.feePerUnit * Math.max(0, h.quantity ?? 0);
    if (rule.capAtGain) {
      const gain = (h.marketValue?.base ?? 0) - (h.costBasis?.base ?? 0);
      fee = Math.min(fee, Math.max(0, gain));
    }
    map[h.accountId] = (map[h.accountId] ?? 0) + fee;
  }
  return map;
}

export interface NetValuation {
  netAccounts: CurrentAccountValuation[];
  netTotalBase: number;
  totalDeductionBase: number;
  deductionByAccount: Record<string, number>;
}

/**
 * Net account values: exit costs, then tax on what is left of a positive gain.
 * Losses are floored at 0 (no offset across accounts); exempt accounts pay no tax.
 */
export function computeNetValuation(
  accounts: CurrentAccountValuation[] | undefined,
  grossTotalBase: number,
  gainByAccount: Record<string, number>,
  cfg: AfterTaxConfig,
  exitCostByAccount: Record<string, number> = {},
): NetValuation {
  const exempt = new Set(cfg.exemptAccountIds);
  const deductionByAccount: Record<string, number> = {};
  let total = 0;
  const netAccounts = (accounts ?? []).map((account) => {
    const fees = exitCostByAccount[account.accountId] ?? 0;
    const taxable = exempt.has(account.accountId)
      ? 0
      : Math.max(0, (gainByAccount[account.accountId] ?? 0) - fees);
    const deduction = fees + Math.max(0, cfg.rate) * taxable;
    deductionByAccount[account.accountId] = deduction;
    total += deduction;
    return { ...account, totalValueBase: account.totalValueBase - deduction };
  });
  return {
    netAccounts,
    netTotalBase: grossTotalBase - total,
    totalDeductionBase: total,
    deductionByAccount,
  };
}
