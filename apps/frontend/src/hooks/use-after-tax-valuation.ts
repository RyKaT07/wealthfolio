import { getHoldingsList, getLatestValuations } from "@/adapters";
import {
  computeNetValuation,
  exitCostsByAccount,
  gainByAccountFromValuations,
  readAfterTaxConfig,
} from "@/lib/after-tax";
import { QueryKeys } from "@/lib/query-keys";
import { useSettingsContext } from "@/lib/settings-provider";
import type { AccountScope, CurrentValuationResponse, HoldingsListResponse } from "@/lib/types";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

/**
 * Net-of-tax view of a current valuation, driven by Settings.afterTax.
 * Gains come from per-account valuations and exit costs from per-account holdings,
 * because portfolio-wide holdings carry a synthetic "all" account id.
 */
export function useAfterTaxValuation(currentValuation: CurrentValuationResponse | undefined) {
  const { settings, updateSettings } = useSettingsContext();
  const config = useMemo(() => readAfterTaxConfig(settings?.afterTax), [settings?.afterTax]);
  const configured = config.rate > 0 || config.exitCosts.length > 0;
  const active = config.enabled && configured;
  const accountIds = useMemo(
    () => currentValuation?.accounts?.map((a) => a.accountId) ?? [],
    [currentValuation],
  );

  const { data: latestValuations } = useQuery({
    queryKey: [QueryKeys.latestValuations, accountIds],
    queryFn: () => getLatestValuations(accountIds),
    enabled: active && accountIds.length > 0,
  });

  const combineExitCosts = useCallback(
    (results: { data?: HoldingsListResponse }[]) =>
      exitCostsByAccount(
        results.flatMap((r) => r.data?.holdings ?? []),
        config.exitCosts,
      ),
    [config.exitCosts],
  );
  const exitCosts = useQueries({
    queries: accountIds.map((accountId) => {
      const scope: AccountScope = { type: "account", accountId };
      return {
        queryKey: [QueryKeys.HOLDINGS, scope, { includeClosed: false }],
        queryFn: () => getHoldingsList(scope, { includeClosed: false }),
        enabled: active && config.exitCosts.length > 0,
      };
    }),
    combine: combineExitCosts,
  });

  const netValuation = useMemo(
    () =>
      active
        ? computeNetValuation(
            currentValuation?.accounts,
            currentValuation?.summary.totalValueBase ?? 0,
            gainByAccountFromValuations(latestValuations),
            config,
            exitCosts,
          )
        : null,
    [active, config, currentValuation, latestValuations, exitCosts],
  );

  const toggle = useCallback(
    () => updateSettings({ afterTax: { ...config, enabled: !config.enabled } }),
    [config, updateSettings],
  );

  return { config, configured, netValuation, toggle };
}
