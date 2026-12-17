/** @vitest-environment jsdom */
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/client/api.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/client/api.ts")>()),
	jsonRequest: mocks.request,
}));

import { parseUsage } from "../src/client/parsers.ts";
import { useProviderUsage } from "../src/client/useProviderUsage.ts";

afterEach(() => {
	cleanup();
	mocks.request.mockReset();
});

function usage(percent: number) {
	return { rateLimits: [{ id: "session", windows: [{ usedPercent: percent, windowSeconds: 18_000 }] }] };
}

interface HookProps {
	enabled: boolean;
	account: string | undefined;
}

function renderUsage(initial: HookProps) {
	return renderHook(
		({ enabled, account }: HookProps) =>
			useProviderUsage("/plugins/dsh-grok-build/claude/usage", parseUsage, enabled, account, "unavailable"),
		{ initialProps: initial },
	);
}

describe("useProviderUsage", () => {
	it("stays hidden and silent while disabled", () => {
		const { result } = renderUsage({ enabled: false, account: undefined });
		expect(result.current).toEqual({ show: false, usage: undefined, error: undefined, loading: false });
		expect(mocks.request).not.toHaveBeenCalled();
	});

	it("loads quota and reloads it when the active account changes", async () => {
		mocks.request.mockResolvedValueOnce(usage(10)).mockResolvedValueOnce(usage(70));
		const view = renderUsage({ enabled: true, account: "acct-a" });
		await waitFor(() => expect(view.result.current.usage?.rateLimits[0]?.windows[0]?.usedPercent).toBe(10));

		view.rerender({ enabled: true, account: "acct-b" });
		// The previous account's numbers are cleared while the new account loads.
		expect(view.result.current.usage).toBeUndefined();
		expect(view.result.current.loading).toBe(true);
		await waitFor(() => expect(view.result.current.usage?.rateLimits[0]?.windows[0]?.usedPercent).toBe(70));
		expect(mocks.request).toHaveBeenCalledTimes(2);
	});

	it("drops a late answer for the previous account", async () => {
		let releaseFirst: ((value: unknown) => void) | undefined;
		mocks.request
			.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						releaseFirst = resolve;
					}),
			)
			.mockResolvedValueOnce(usage(70));
		const view = renderUsage({ enabled: true, account: "acct-a" });
		view.rerender({ enabled: true, account: "acct-b" });
		await waitFor(() => expect(view.result.current.usage?.rateLimits[0]?.windows[0]?.usedPercent).toBe(70));
		releaseFirst?.(usage(10));
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(view.result.current.usage?.rateLimits[0]?.windows[0]?.usedPercent).toBe(70);
	});

	it("shows the server's error message and hides everything again on sign-out", async () => {
		mocks.request.mockRejectedValueOnce(new Error("Claude Code sign-in needs to be renewed"));
		const view = renderUsage({ enabled: true, account: "acct-a" });
		await waitFor(() => expect(view.result.current.error).toBe("Claude Code sign-in needs to be renewed"));
		expect(view.result.current.show).toBe(true);
		view.rerender({ enabled: false, account: undefined });
		expect(view.result.current).toEqual({ show: false, usage: undefined, error: undefined, loading: false });
	});
});
