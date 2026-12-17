/** @vitest-environment jsdom */
import { createElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderCard, type ProviderCardProps } from "../src/client/components/ProviderCard.tsx";
import { PROVIDERS } from "../src/client/constants.ts";
import { usageWindowLabelKey } from "../src/client/display.ts";
import { en, zh } from "../src/client/locales.ts";
import type { ProviderQuotaState, UsageView } from "../src/client/types.ts";
import { compactUsageSummary, formatTimeUntil, resetText, usageWindowRows } from "../src/client/usage-display.ts";

afterEach(cleanup);

const interpolate = (key: keyof typeof en, params?: Record<string, unknown>): string =>
	en[key].replace(/\{(\w+)\}/gu, (_match, name: string) => String(params?.[name] ?? `{${name}}`));

const NOW = Date.parse("2026-12-17T20:00:00Z");
/** 2h 14m and 5d 17h after NOW, in epoch seconds. */
const IN_2H14M = (NOW + (2 * 60 + 14) * 60_000) / 1000;
const IN_5D17H = (NOW + (5 * 24 + 17) * 3_600_000) / 1000;

function claudeUsage(session: number, weekly: number, scoped = 25): UsageView {
	return {
		rateLimits: [
			{ id: "session", windows: [{ usedPercent: session, windowSeconds: 18_000, resetsAt: IN_2H14M }] },
			{ id: "weekly_all", windows: [{ usedPercent: weekly, windowSeconds: 604_800, resetsAt: IN_5D17H }] },
			{ id: "weekly_scoped:fable", name: "Fable", windows: [{ usedPercent: scoped, windowSeconds: 604_800 }] },
		],
	};
}

function signedIn(slug: "codex" | "kimi" | "claude") {
	return {
		status: "signed-in" as const,
		provider: slug,
		route: slug,
		displayName: slug,
		loginMethods: ["browser" as const],
		recommendedLoginMethod: "browser" as const,
		models: ["model-a"],
		available: ["model-a"],
		selected: ["model-a"],
		accounts: [
			{ id: "acct-work", label: "Work", expires: 2_000_000_000_000 },
			{ id: "acct-home", expires: 2_000_000_000_000 },
		],
		activeAccountId: "acct-work",
	};
}

function props(slug: "codex" | "kimi" | "claude", quota: ProviderQuotaState | undefined): ProviderCardProps {
	return {
		t: interpolate,
		definition: PROVIDERS.find((item) => item.slug === slug)!,
		providerStatus: signedIn(slug),
		busy: false,
		sourcesBusy: false,
		remote: false,
		codeInput: "",
		popupBlocked: false,
		expanded: false,
		source: undefined,
		quota,
		onSignIn: vi.fn(),
		onSignOut: vi.fn(),
		onCancelLogin: vi.fn(),
		onSubmitCode: vi.fn(),
		onCodeChange: vi.fn(),
		onToggleExpanded: vi.fn(),
		onPreviewSource: vi.fn(),
		onSaveModels: vi.fn(async () => undefined),
		onSetDefaultAccount: vi.fn(),
		onRemoveAccount: vi.fn(async () => true),
		onRenameAccount: vi.fn(async () => undefined),
		onRetryStatus: vi.fn(),
	};
}

function quotaFor(accounts: ProviderQuotaState["provider"]): ProviderQuotaState {
	return { provider: accounts, loading: false, error: undefined };
}

function row(id: string): HTMLElement {
	const element = document.querySelector<HTMLElement>(`[data-account-id="${id}"]`);
	if (element === null) throw new Error(`no row for ${id}`);
	return element;
}

describe("account rows carry their own quota", () => {
	it("draws every window on the active and the inactive account", () => {
		render(
			createElement(
				ProviderCard,
				props(
					"claude",
					quotaFor({
						supported: true,
						accounts: [
							{ id: "acct-work", active: true, usage: claudeUsage(12, 79) },
							{ id: "acct-home", active: false, usage: claudeUsage(3, 41, 7) },
						],
					}),
				),
			),
		);
		const work = within(row("acct-work"));
		const home = within(row("acct-home"));
		expect(work.getAllByRole("progressbar")).toHaveLength(3);
		expect(home.getAllByRole("progressbar")).toHaveLength(3);
		expect(work.getByText(en.usageLimitSession)).toBeTruthy();
		expect(work.getByText(en.usageLimitWeekly)).toBeTruthy();
		expect(work.getByText(`${en.usageLimitWeekly} · Fable`)).toBeTruthy();
		// The inactive account shows its own numbers, not the active account's.
		expect(home.getByRole("progressbar", { name: "acct-home, 5-hour limit: 3% used" }).getAttribute("aria-valuenow")).toBe(
			"3",
		);
		expect(home.getByRole("progressbar", { name: "acct-home, Weekly limit: 41% used" })).toBeTruthy();
		expect(work.getByRole("progressbar", { name: "Work, Weekly limit: 79% used" }).getAttribute("aria-valuenow")).toBe(
			"79",
		);
		expect(row("acct-home").textContent).not.toContain("79% used");
	});

	it("says how much is used and when each window resets, with the local time as a tooltip", () => {
		vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
		try {
			render(
				createElement(
					ProviderCard,
					props(
						"claude",
						quotaFor({ supported: true, accounts: [{ id: "acct-work", active: true, usage: claudeUsage(12, 79) }] }),
					),
				),
			);
			const work = within(row("acct-work"));
			const session = work.getByText("12% used · Resets in 2h 14m");
			expect(session.getAttribute("title")).toBe(new Date(IN_2H14M * 1000).toLocaleString());
			expect(work.getByText("79% used · Resets in 5d 17h")).toBeTruthy();
			// A window without a reset time shows only its percentage.
			expect(work.getByText("25% used")).toBeTruthy();
		} finally {
			vi.useRealTimers();
		}
	});

	it("shows a per-account error without hiding the other account's quota", () => {
		render(
			createElement(
				ProviderCard,
				props(
					"claude",
					quotaFor({
						supported: true,
						accounts: [
							{ id: "acct-work", active: true, usage: claudeUsage(12, 79) },
							{
								id: "acct-home",
								active: false,
								error: "Claude Code sign-in for this account could not be refreshed; authorize it again",
							},
						],
					}),
				),
			),
		);
		expect(row("acct-home").textContent).toContain("could not be refreshed; authorize it again");
		expect(within(row("acct-home")).queryAllByRole("progressbar")).toHaveLength(0);
		expect(within(row("acct-work")).getAllByRole("progressbar")).toHaveLength(3);
	});

	it("shows Claude extra usage only when the account reports it", () => {
		const withExtra = claudeUsage(12, 79);
		withExtra.extraUsage = { used: "12.34", limit: "50.00", currency: "USD", usedPercent: 25 };
		render(
			createElement(
				ProviderCard,
				props(
					"claude",
					quotaFor({
						supported: true,
						accounts: [
							{ id: "acct-work", active: true, usage: withExtra },
							{ id: "acct-home", active: false, usage: claudeUsage(3, 41) },
						],
					}),
				),
			),
		);
		expect(within(row("acct-work")).getByText("Extra usage 12.34 / 50.00 USD")).toBeTruthy();
		expect(row("acct-home").textContent).not.toContain("Extra usage");
	});

	it("shows extra usage without a cap when no limit is set", () => {
		const usage = claudeUsage(12, 79);
		usage.extraUsage = { used: "3.10", currency: "EUR" };
		render(
			createElement(
				ProviderCard,
				props("claude", quotaFor({ supported: true, accounts: [{ id: "acct-work", active: true, usage }] })),
			),
		);
		expect(screen.getByText("Extra usage 3.10 EUR")).toBeTruthy();
	});

	it("shows loading on each row until the first answer, and the aggregate error once", () => {
		const view = render(
			createElement(ProviderCard, props("kimi", { provider: undefined, loading: true, error: undefined })),
		);
		expect(within(row("acct-work")).getByText(en.usageLoading)).toBeTruthy();
		expect(within(row("acct-home")).getByText(en.usageLoading)).toBeTruthy();
		view.rerender(
			createElement(ProviderCard, props("kimi", { provider: undefined, loading: false, error: "request failed" })),
		);
		expect(screen.getByRole("alert").textContent).toBe("request failed");
		expect(screen.queryByText(en.usageLoading)).toBeNull();
	});

	it("draws no quota at all for a provider without quota (Grok)", () => {
		const options = props("claude", undefined);
		render(createElement(ProviderCard, options));
		expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
		expect(document.querySelector("[data-account-quota]")).toBeNull();
	});

	it("reads Codex primary and secondary windows without repeating the provider name", () => {
		render(
			createElement(
				ProviderCard,
				props(
					"codex",
					quotaFor({
						supported: true,
						accounts: [
							{
								id: "acct-work",
								active: true,
								usage: {
									rateLimits: [
										{
											id: "codex",
											name: "Codex",
											windows: [
												{ usedPercent: 8, windowSeconds: 18_000 },
												{ usedPercent: 13, windowSeconds: 604_800 },
											],
										},
										{ id: "code_review", name: "Code review", windows: [{ usedPercent: 2, windowSeconds: 604_800 }] },
									],
								},
							},
						],
					}),
				),
			),
		);
		const work = within(row("acct-work"));
		expect(work.getByText(en.usageLimitSession)).toBeTruthy();
		expect(work.getByText(en.usageLimitWeekly)).toBeTruthy();
		expect(work.getByText(`${en.usageLimitWeekly} · Code review`)).toBeTruthy();
		expect(work.queryByText(/Codex/u)).toBeNull();
	});
});

describe("collapsed card summary", () => {
	it("names each number for the default account instead of a bare percentage", () => {
		render(
			createElement(
				ProviderCard,
				props(
					"claude",
					quotaFor({
						supported: true,
						accounts: [
							{ id: "acct-work", active: true, usage: claudeUsage(12, 79) },
							{ id: "acct-home", active: false, usage: claudeUsage(3, 41) },
						],
					}),
				),
			),
		);
		const summary = screen.getByText(/models visible/u);
		expect(summary.textContent).toContain("5h 12% · Wk 79%");
		expect(summary.textContent).not.toContain("3%");
	});

	it("follows the default account when it changes", () => {
		const quota = quotaFor({
			supported: true,
			accounts: [
				{ id: "acct-work", active: false, usage: claudeUsage(12, 79) },
				{ id: "acct-home", active: true, usage: claudeUsage(3, 41) },
			],
		});
		const options = props("claude", quota);
		options.providerStatus = { ...signedIn("claude"), activeAccountId: "acct-home" };
		render(createElement(ProviderCard, options));
		expect(screen.getByText(/models visible/u).textContent).toContain("5h 3% · Wk 41%");
	});
});

describe("quota wording helpers", () => {
	const t = interpolate;

	it("classifies 5-hour, weekly, and unknown windows", () => {
		expect(usageWindowLabelKey(18_000)).toBe("usageLimitSession");
		expect(usageWindowLabelKey(3_600)).toBe("usageLimitSession");
		expect(usageWindowLabelKey(604_800)).toBe("usageLimitWeekly");
		expect(usageWindowLabelKey(undefined)).toBe("usageRateLimit");
		expect(usageWindowLabelKey(0)).toBe("usageRateLimit");
		expect(usageWindowLabelKey(86_400)).toBe("usageRateLimit");
	});

	it("formats time until reset in days, hours, or minutes", () => {
		expect(formatTimeUntil(IN_2H14M, t, NOW)).toBe("2h 14m");
		expect(formatTimeUntil(IN_5D17H, t, NOW)).toBe("5d 17h");
		expect(formatTimeUntil(NOW / 1000 + 90, t, NOW)).toBe("2m");
		// A reset that already passed still reads as imminent rather than negative.
		expect(formatTimeUntil(NOW / 1000 - 600, t, NOW)).toBe("1m");
		expect(resetText(undefined, t, NOW)).toBeUndefined();
	});

	it("derives used percent from remaining when only that is reported", () => {
		expect(
			usageWindowRows({ rateLimits: [{ id: "kimi-0", windows: [{ remainingPercent: 92, windowSeconds: 18_000 }] }] }),
		).toEqual([{ key: "kimi-0-0", kind: "session", usedPercent: 8 }]);
	});

	it("falls back to the first two windows when no plan-wide 5-hour or weekly window exists", () => {
		expect(
			compactUsageSummary(
				{
					rateLimits: [
						{ id: "a", name: "Spark", windows: [{ usedPercent: 10, windowSeconds: 86_400 }] },
						{ id: "b", name: "Review", windows: [{ usedPercent: 20, windowSeconds: 86_400 }] },
						{ id: "c", name: "Other", windows: [{ usedPercent: 30, windowSeconds: 86_400 }] },
					],
				},
				t,
			),
		).toBe("Spark 10% · Review 20%");
		expect(compactUsageSummary({ rateLimits: [] }, t)).toBeUndefined();
	});

	it("ships English and Chinese copy for every quota string", () => {
		for (const key of [
			"usageLimitSession",
			"usageLimitWeekly",
			"usageShortSession",
			"usageShortWeekly",
			"usagePercentUsed",
			"usageResetsIn",
			"usageDurationDays",
			"usageDurationHours",
			"usageDurationMinutes",
			"usageProgressLabel",
			"usageExtra",
			"usageExtraNoLimit",
			"usageAccountFallback",
		] as const) {
			expect(en[key].length).toBeGreaterThan(0);
			expect(zh[key].length).toBeGreaterThan(0);
			expect(zh[key]).not.toBe(en[key]);
		}
		// "used" everywhere, never "left" or "remaining".
		expect(en.usagePercentUsed).toBe("{value}% used");
		expect(Object.entries(en).filter(([key, value]) => key.startsWith("usage") && /\bleft\b/u.test(value))).toEqual([]);
	});
});
