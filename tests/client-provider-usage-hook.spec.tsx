/** @vitest-environment jsdom */
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/client/api.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/client/api.ts")>()),
	jsonRequest: mocks.request,
}));

import { SUBSCRIPTION_USAGE_PATH } from "../src/client/constants.ts";
import type { CodingOAuthStatus } from "../src/client/types.ts";
import {
	anyUsageProviderSignedIn,
	subscriptionUsageKey,
	useSubscriptionUsage,
} from "../src/client/useSubscriptionUsage.ts";

afterEach(() => {
	cleanup();
	mocks.request.mockReset();
});

/** Aggregate answer with one Claude account at `percent` used. */
function answer(accountId: string, percent: number) {
	return {
		providers: {
			claude: {
				supported: true,
				accounts: [
					{
						id: accountId,
						active: true,
						usage: { rateLimits: [{ id: "session", windows: [{ usedPercent: percent, windowSeconds: 18_000 }] }] },
					},
				],
			},
		},
	};
}

function sessionPercent(view: { result: { current: ReturnType<typeof useSubscriptionUsage> } }, accountId: string) {
	return view.result.current.data?.claude?.accounts.find((entry) => entry.id === accountId)?.usage?.rateLimits[0]
		?.windows[0]?.usedPercent;
}

interface HookProps {
	enabled: boolean;
	accountsKey: string;
}

function renderUsage(initial: HookProps) {
	return renderHook(
		({ enabled, accountsKey }: HookProps) => useSubscriptionUsage(enabled, accountsKey, "unavailable"),
		{ initialProps: initial },
	);
}

function claudeStatus(activeAccountId: string, ids: string[]): CodingOAuthStatus {
	const signedOut = { status: "signed-out" };
	return {
		providers: {
			grok: signedOut,
			codex: signedOut,
			kimi: signedOut,
			claude: {
				status: "signed-in",
				activeAccountId,
				accounts: ids.map((id) => ({ id, expires: 2_000_000_000_000 })),
			},
		},
	} as unknown as CodingOAuthStatus;
}

describe("useSubscriptionUsage", () => {
	it("stays idle and silent while no quota provider is signed in", () => {
		const { result } = renderUsage({ enabled: false, accountsKey: "" });
		expect(result.current).toEqual({ data: undefined, loading: false, error: undefined });
		expect(mocks.request).not.toHaveBeenCalled();
	});

	it("reads every account through the one aggregate route", async () => {
		mocks.request.mockResolvedValueOnce(answer("acct-a", 10));
		const view = renderUsage({ enabled: true, accountsKey: "k1" });
		await waitFor(() => expect(sessionPercent(view, "acct-a")).toBe(10));
		expect(mocks.request).toHaveBeenCalledWith(SUBSCRIPTION_USAGE_PATH);
		expect(view.result.current.loading).toBe(false);
	});

	it("reloads when the accounts or the active account change", async () => {
		mocks.request.mockResolvedValueOnce(answer("acct-a", 10)).mockResolvedValueOnce(answer("acct-a", 70));
		const view = renderUsage({ enabled: true, accountsKey: "k1" });
		await waitFor(() => expect(sessionPercent(view, "acct-a")).toBe(10));

		view.rerender({ enabled: true, accountsKey: "k2" });
		// The previous answer stays visible (it is keyed by account) while reloading.
		expect(view.result.current.loading).toBe(true);
		expect(sessionPercent(view, "acct-a")).toBe(10);
		await waitFor(() => expect(sessionPercent(view, "acct-a")).toBe(70));
		expect(mocks.request).toHaveBeenCalledTimes(2);
	});

	it("does not reload for a re-render with the same accounts", async () => {
		mocks.request.mockResolvedValueOnce(answer("acct-a", 10));
		const view = renderUsage({ enabled: true, accountsKey: "k1" });
		await waitFor(() => expect(sessionPercent(view, "acct-a")).toBe(10));
		view.rerender({ enabled: true, accountsKey: "k1" });
		expect(mocks.request).toHaveBeenCalledTimes(1);
	});

	it("drops a late answer from before the accounts changed", async () => {
		let releaseFirst: ((value: unknown) => void) | undefined;
		mocks.request
			.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						releaseFirst = resolve;
					}),
			)
			.mockResolvedValueOnce(answer("acct-b", 70));
		const view = renderUsage({ enabled: true, accountsKey: "k1" });
		view.rerender({ enabled: true, accountsKey: "k2" });
		await waitFor(() => expect(sessionPercent(view, "acct-b")).toBe(70));
		releaseFirst?.(answer("acct-a", 10));
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(sessionPercent(view, "acct-b")).toBe(70);
		expect(sessionPercent(view, "acct-a")).toBeUndefined();
	});

	it("reports the server's error and clears everything when signed out", async () => {
		mocks.request.mockRejectedValueOnce(new Error("request failed"));
		const view = renderUsage({ enabled: true, accountsKey: "k1" });
		await waitFor(() => expect(view.result.current.error).toBe("request failed"));
		view.rerender({ enabled: false, accountsKey: "" });
		expect(view.result.current).toEqual({ data: undefined, loading: false, error: undefined });
	});
});

describe("subscriptionUsageKey", () => {
	it("changes when the active account switches or an account is added, not when nothing changed", () => {
		const base = subscriptionUsageKey(claudeStatus("acct-a", ["acct-a", "acct-b"]));
		expect(subscriptionUsageKey(claudeStatus("acct-a", ["acct-a", "acct-b"]))).toBe(base);
		expect(subscriptionUsageKey(claudeStatus("acct-b", ["acct-a", "acct-b"]))).not.toBe(base);
		expect(subscriptionUsageKey(claudeStatus("acct-a", ["acct-a", "acct-b", "acct-c"]))).not.toBe(base);
		expect(subscriptionUsageKey(claudeStatus("acct-a", ["acct-a"]))).not.toBe(base);
	});

	it("enables loading only while a quota provider is signed in", () => {
		expect(anyUsageProviderSignedIn(undefined)).toBe(false);
		expect(anyUsageProviderSignedIn(claudeStatus("acct-a", ["acct-a"]))).toBe(true);
	});
});
