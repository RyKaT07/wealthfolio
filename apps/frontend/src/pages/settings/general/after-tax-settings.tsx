import { useAccounts } from "@/hooks/use-accounts";
import { parseAfterTaxConfig, readAfterTaxConfig, type AfterTaxConfig } from "@/lib/after-tax";
import { useSettingsContext } from "@/lib/settings-provider";
import { Button } from "@wealthfolio/ui/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@wealthfolio/ui/components/ui/card";
import { Checkbox } from "@wealthfolio/ui/components/ui/checkbox";
import { Input } from "@wealthfolio/ui/components/ui/input";
import { Label } from "@wealthfolio/ui/components/ui/label";
import { Switch } from "@wealthfolio/ui/components/ui/switch";
import { Textarea } from "@wealthfolio/ui/components/ui/textarea";
import { toast } from "@wealthfolio/ui/components/ui/use-toast";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

const toJson = (cfg: AfterTaxConfig) => JSON.stringify(cfg, null, 2);

/** Opt-in after-tax view: flat rate, tax-exempt accounts and per-instrument exit costs. */
export function AfterTaxSettings() {
  const { t } = useTranslation();
  const { settings, updateSettings } = useSettingsContext();
  const { accounts } = useAccounts();
  const cfg = readAfterTaxConfig(settings?.afterTax);
  const [ratePct, setRatePct] = useState(() => String(+(cfg.rate * 100).toFixed(4)));
  const [json, setJson] = useState(() => toJson(cfg));
  const stored = JSON.stringify(settings?.afterTax ?? null);

  // Keep the inputs in step with saved changes (dashboard toggle, JSON import, other devices).
  useEffect(() => {
    const current = readAfterTaxConfig(JSON.parse(stored));
    setRatePct(String(+(current.rate * 100).toFixed(4)));
    setJson(toJson(current));
  }, [stored]);

  const save = async (next: AfterTaxConfig) => {
    try {
      await updateSettings({ afterTax: { ...next } });
    } catch (error) {
      toast({
        title: t("common:error"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    }
  };

  const saveRate = () => {
    const pct = Number(ratePct.replace(",", "."));
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      setRatePct(String(+(cfg.rate * 100).toFixed(4)));
      return;
    }
    if (pct / 100 !== cfg.rate) void save({ ...cfg, rate: pct / 100 });
  };

  const toggleExempt = (id: string, exempt: boolean) =>
    void save({
      ...cfg,
      exemptAccountIds: exempt
        ? [...new Set([...cfg.exemptAccountIds, id])]
        : cfg.exemptAccountIds.filter((x) => x !== id),
    });

  const saveJson = () => {
    let next: AfterTaxConfig;
    try {
      next = parseAfterTaxConfig(JSON.parse(json));
    } catch (error) {
      toast({
        title: t("settings:after_tax_json_invalid"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
      return;
    }
    void save(next);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t("settings:after_tax_title")}</CardTitle>
        <CardDescription>{t("settings:after_tax_description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="after-tax-enabled">{t("settings:after_tax_enabled")}</Label>
          <Switch
            id="after-tax-enabled"
            checked={cfg.enabled}
            onCheckedChange={(enabled) => void save({ ...cfg, enabled })}
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="after-tax-rate">{t("settings:after_tax_rate")}</Label>
          <Input
            id="after-tax-rate"
            inputMode="decimal"
            className="w-[120px]"
            value={ratePct}
            onChange={(e) => setRatePct(e.target.value)}
            onBlur={saveRate}
            onKeyDown={(e) => e.key === "Enter" && saveRate()}
          />
        </div>

        <div className="space-y-2">
          <Label>{t("settings:after_tax_exempt_accounts")}</Label>
          <p className="text-muted-foreground text-sm">
            {t("settings:after_tax_exempt_accounts_description")}
          </p>
          <div className="space-y-2 pt-1">
            {accounts.map((account) => (
              <div key={account.id} className="flex items-center gap-2">
                <Checkbox
                  id={`after-tax-exempt-${account.id}`}
                  checked={cfg.exemptAccountIds.includes(account.id)}
                  onCheckedChange={(v) => toggleExempt(account.id, v === true)}
                />
                <Label htmlFor={`after-tax-exempt-${account.id}`} className="font-normal">
                  {account.name}
                </Label>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="after-tax-json">{t("settings:after_tax_json")}</Label>
          <p className="text-muted-foreground text-sm">
            {t("settings:after_tax_json_description")}
          </p>
          <Textarea
            id="after-tax-json"
            className="min-h-[180px] font-mono text-xs"
            spellCheck={false}
            value={json}
            onChange={(e) => setJson(e.target.value)}
          />
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={saveJson}>
              {t("settings:after_tax_json_save")}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
