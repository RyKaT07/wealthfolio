import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AfterTaxSettings } from "./after-tax-settings";

const mocks = vi.hoisted(() => ({
  updateSettings: vi.fn(),
  toast: vi.fn(),
  afterTax: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/settings-provider", () => ({
  useSettingsContext: () => ({
    settings: { afterTax: mocks.afterTax },
    updateSettings: mocks.updateSettings,
  }),
}));

vi.mock("@/hooks/use-accounts", () => ({
  useAccounts: () => ({ accounts: [{ id: "acc-1", name: "Retirement" }] }),
}));

vi.mock("@wealthfolio/ui/components/ui/use-toast", () => ({ toast: mocks.toast }));

async function pasteJson(text: string) {
  const box = screen.getByLabelText("Configuration (JSON)");
  await userEvent.clear(box);
  await userEvent.click(box);
  await userEvent.paste(text);
  await userEvent.click(screen.getByRole("button", { name: "Save configuration" }));
}

describe("AfterTaxSettings", () => {
  beforeEach(() => {
    mocks.updateSettings.mockReset().mockResolvedValue(undefined);
    mocks.toast.mockReset();
    mocks.afterTax = null;
  });

  it("starts off with no rate", () => {
    render(<AfterTaxSettings />);

    expect(screen.getByRole("switch")).not.toBeChecked();
    expect(screen.getByLabelText("Tax rate on gains (%)")).toHaveValue("0");
  });

  it("saves a pasted configuration", async () => {
    render(<AfterTaxSettings />);

    await pasteJson('{"enabled": true, "rate": 0.25, "exemptAccountIds": ["acc-1"]}');

    expect(mocks.updateSettings).toHaveBeenCalledWith({
      afterTax: {
        version: 1,
        enabled: true,
        rate: 0.25,
        exemptAccountIds: ["acc-1"],
        exitCosts: [],
      },
    });
  });

  it("rejects an invalid configuration without saving", async () => {
    render(<AfterTaxSettings />);

    await pasteJson('{"rate": 25}');

    expect(mocks.updateSettings).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining("rate") }),
    );
  });

  it("marks an account as tax-exempt", async () => {
    mocks.afterTax = { version: 1, enabled: true, rate: 0.2 };
    render(<AfterTaxSettings />);

    await userEvent.click(screen.getByRole("checkbox", { name: "Retirement" }));

    expect(mocks.updateSettings).toHaveBeenCalledWith({
      afterTax: expect.objectContaining({ rate: 0.2, exemptAccountIds: ["acc-1"] }),
    });
  });
});
