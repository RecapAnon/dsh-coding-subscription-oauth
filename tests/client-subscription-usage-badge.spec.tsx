/** @vitest-environment jsdom */
/**
 * Regression coverage for the composer subscription-usage badge: the data
 * pipeline the migrated feature depends on (`/oauth/usage` aggregate, its
 * per-provider fallbacks, and the window projection the pill renders) must
 * turn real server payloads into a visible pill, and the pill must follow the
 * selected model's provider rather than any provider that happens to have data.
 */
import { createElement } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	SUBSCRIPTION_USAGE_PATH,
	CODEX_USAGE_PATH,
	KIMI_USAGE_PATH,
	STATUS_PATH,
} from "../src/client/constants.ts";
import { SubscriptionUsageBadge, providerKeyOf } from "../src/client/SubscriptionUsageBadge.tsx";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	window.localStorage.clear();
});

/** One fixed selection, as the badge's `currentModel` seat would report. */
function selectsModel(provider: string, model: string) {
	return async () => ({ provider, model });
}

/** Exact projection the plugin's `/plugins/dsh-grok-build/kimi/usage` route served. */
const kimiPayload = {
	summary: {
		used: 1,
		limit: 100,
		remaining: 99,
		remainingPercent: 99,
		resetAt: "2026-10-10T04:37:37.838304Z",
		window: { duration: 1, unit: "week" },
	},
	limits: [
		{
			window: { duration: 5, unit: "hour" },
			used: 4,
			limit: 100,
			remaining: 96,
			remainingPercent: 96,
			resetAt: "2026-10-04T11:37:37.838304Z",
		},
	],
	extraUsage: null,
	fetchedAt: 1_791_113_203_417,
};

/** Shipped `CodexUsage` projection (camelCase, epoch-second resets). */
const codexPayload = {
	rateLimits: [
		{
			id: "codex",
			name: "Codex",
			windows: [
				{ usedPercent: 25, remainingPercent: 75, windowSeconds: 18_000, resetsAt: 1_791_113_203 },
				{ usedPercent: 40, remainingPercent: 60, windowSeconds: 604_800, resetsAt: 1_791_713_203 },
			],
		},
	],
	fetchedAt: 1_791_113_203_417,
};

function stubFetch(routes: Record<string, unknown>): string[] {
	const requested: string[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL) => {
			const url = String(input);
			requested.push(url);
			if (!(url in routes)) return new Response("{}", { status: 500 });
			return new Response(JSON.stringify(routes[url]), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		}),
	);
	return requested;
}

it("renders the pill for usage returned by the plugin's own HTTP routes", async () => {
	stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: { codex: { supported: true, usage: codexPayload }, kimi: { supported: false } },
		},
	});
	render(createElement(SubscriptionUsageBadge, { currentModel: selectsModel("codex-oauth", "gpt-5-codex") }));
	const pill = await screen.findByRole("button", { name: /Subscription usage · Codex/u });
	expect(pill.textContent).toContain("Codex");
	expect(pill.textContent).toContain("25%");
});

it("renders the Kimi pill from the aggregate route without the codex fallback", async () => {
	const requested = stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: { codex: { supported: false }, kimi: { supported: true, usage: kimiPayload } },
		},
	});
	render(createElement(SubscriptionUsageBadge, { currentModel: selectsModel("kimi-code-oauth", "kimi-k2") }));
	const pill = await screen.findByRole("button", { name: /Subscription usage · Kimi/u });
	expect(pill.textContent).toContain("Kimi");
	expect(pill.textContent).toContain("4%");
	expect(requested).toEqual([SUBSCRIPTION_USAGE_PATH]);
	expect(requested).not.toContain(CODEX_USAGE_PATH);
});

it("falls back to the per-provider routes when the aggregate omits a provider", async () => {
	const requested = stubFetch({
		// Older plugin builds answered `/oauth/usage` without per-provider shares.
		[SUBSCRIPTION_USAGE_PATH]: {},
		[CODEX_USAGE_PATH]: codexPayload,
		[KIMI_USAGE_PATH]: kimiPayload,
	});
	render(createElement(SubscriptionUsageBadge, { currentModel: selectsModel("codex-oauth", "gpt-5-codex") }));
	await screen.findByRole("button", { name: /Subscription usage/u });
	await waitFor(() => expect(requested).toContain(CODEX_USAGE_PATH));
	expect(requested).toContain(KIMI_USAGE_PATH);
});

it("treats the aggregate's own answer as authoritative for a provider", async () => {
	const requested = stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: { codex: { supported: false }, kimi: { supported: true, usage: kimiPayload } },
		},
		[CODEX_USAGE_PATH]: codexPayload,
		[KIMI_USAGE_PATH]: kimiPayload,
	});
	render(createElement(SubscriptionUsageBadge, { currentModel: selectsModel("kimi-code-oauth", "kimi-k2") }));
	const pill = await screen.findByRole("button", { name: /Subscription usage · Kimi/u });
	expect(pill.textContent).toContain("Kimi");
	expect(requested).not.toContain(CODEX_USAGE_PATH);
	expect(requested).not.toContain(KIMI_USAGE_PATH);
});

it("renders nothing when no provider reports usage", async () => {
	stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: { providers: { codex: { supported: false }, kimi: { supported: false } } },
		[CODEX_USAGE_PATH]: { error: "not connected" },
		[KIMI_USAGE_PATH]: { error: "not connected" },
	});
	const view = render(
		createElement(SubscriptionUsageBadge, { currentModel: selectsModel("codex-oauth", "gpt-5-codex") }),
	);
	await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
	expect(view.container.querySelector("span")).not.toBeNull();
});

it("renders nothing while the selected model is outside every supported subscription", async () => {
	stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: { codex: { supported: true, usage: codexPayload }, kimi: { supported: true, usage: kimiPayload } },
		},
	});
	const view = render(
		createElement(SubscriptionUsageBadge, { currentModel: selectsModel("deepseek-account", "deepseek-v4") }),
	);
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(screen.queryByRole("button")).toBeNull();
	expect(view.container.querySelector("span")).not.toBeNull();
});

it("renders nothing before the selected model is known", async () => {
	stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: { codex: { supported: true, usage: codexPayload }, kimi: { supported: true, usage: kimiPayload } },
		},
	});
	render(createElement(SubscriptionUsageBadge, {}));
	await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
});

it("follows the selected model when both subscriptions report usage", async () => {
	stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: { codex: { supported: true, usage: codexPayload }, kimi: { supported: true, usage: kimiPayload } },
		},
	});
	const view = render(
		createElement(SubscriptionUsageBadge, { currentModel: selectsModel("kimi-code-oauth", "kimi-k2") }),
	);
	const kimiPill = await screen.findByRole("button", { name: /Subscription usage · Kimi/u });
	expect(kimiPill.textContent).not.toContain("Codex");

	view.rerender(
		createElement(SubscriptionUsageBadge, { currentModel: selectsModel("codex-oauth", "gpt-5-codex") }),
	);
	const codexPill = await screen.findByRole("button", { name: /Subscription usage · Codex/u });
	expect(codexPill.textContent).not.toContain("Kimi");
});

it("maps every supported route id onto its provider key", () => {
	expect(providerKeyOf("codex-oauth")).toBe("codex");
	expect(providerKeyOf("openai-codex")).toBe("codex");
	expect(providerKeyOf("kimi-code-oauth")).toBe("kimi");
	expect(providerKeyOf("kimi-coding")).toBe("kimi");
	expect(providerKeyOf("claude-code-oauth")).toBe("claude");
	// The bare `anthropic` route is the API-key provider, not the subscription.
	expect(providerKeyOf("anthropic")).toBeUndefined();
	expect(providerKeyOf("grok-build")).toBeUndefined();
	expect(providerKeyOf("deepseek-account")).toBeUndefined();
	expect(providerKeyOf(undefined)).toBeUndefined();
});

/** `ClaudeUsage` projection served by the aggregate (same camelCase shape as Codex). */
const claudePayload = {
	rateLimits: [
		{ id: "session", windows: [{ usedPercent: 12, remainingPercent: 88, windowSeconds: 18_000 }] },
		{ id: "weekly_all", windows: [{ usedPercent: 79, remainingPercent: 21, windowSeconds: 604_800 }] },
		{ id: "weekly_scoped:fable", name: "Fable", windows: [{ usedPercent: 25, remainingPercent: 75, windowSeconds: 604_800 }] },
	],
	fetchedAt: 1_791_113_203_417,
};

it("renders the Claude pill from the aggregate while a Claude subscription model is selected", async () => {
	const requested = stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: {
				codex: { supported: true, usage: codexPayload },
				kimi: { supported: false },
				claude: { supported: true, usage: claudePayload },
			},
		},
	});
	render(createElement(SubscriptionUsageBadge, { currentModel: selectsModel("claude-code-oauth", "claude-opus-5-5") }));
	const pill = await screen.findByRole("button", { name: /Subscription usage · Claude/u });
	// Each number says which window it is; countdowns stay in the panel.
	expect(pill.textContent).toBe("Claude 5h 12% · Wk 79%");
	expect(pill.textContent).not.toContain("Codex");
	expect(requested).toEqual([SUBSCRIPTION_USAGE_PATH]);

	pill.click();
	const panel = await openPanel();
	expect(panel.textContent).toContain("Weekly limit · Fable");
	expect(panel.textContent).toContain("25% used");
});

it("shows no Claude pill when the aggregate reports Claude as unsupported", async () => {
	const requested = stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: { codex: { supported: true, usage: codexPayload }, kimi: { supported: false }, claude: { supported: false } },
		},
	});
	render(createElement(SubscriptionUsageBadge, { currentModel: selectsModel("claude-code-oauth", "claude-opus-5-5") }));
	await waitFor(() => expect(requested).toContain(SUBSCRIPTION_USAGE_PATH));
	// Let the answer and the model selection settle before asserting the absence.
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(screen.queryByRole("button")).toBeNull();
	// The Codex share is not shown in Claude's place.
	expect(document.body.textContent).not.toContain("Codex");
});

async function openPanel(): Promise<HTMLElement> {
	return waitFor(() => {
		const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Subscription usage"]');
		expect(dialog).not.toBeNull();
		return dialog!;
	});
}

const NOW_S = Math.floor(Date.now() / 1000);

function claudeAccount(id: string, active: boolean, session: number, weekly: number, extra?: Record<string, unknown>) {
	return {
		id,
		active,
		usage: {
			rateLimits: [
				{ id: "session", windows: [{ usedPercent: session, windowSeconds: 18_000, resetsAt: NOW_S + 2 * 3600 + 14 * 60 - 30 }] },
				{ id: "weekly_all", windows: [{ usedPercent: weekly, windowSeconds: 604_800, resetsAt: NOW_S + 5 * 86_400 + 17 * 3600 + 30 * 60 }] },
			],
			...(extra === undefined ? {} : { extraUsage: extra }),
			fetchedAt: 1,
		},
	};
}

it("lists every Claude account in the panel while the pill shows the default account", async () => {
	const requested = stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: {
				claude: {
					supported: true,
					usage: claudeAccount("acct-work", true, 12, 79).usage,
					accounts: [
						claudeAccount("acct-work", true, 12, 79, { used: "12.34", limit: "50.00", currency: "USD", usedPercent: 25 }),
						claudeAccount("acct-home", false, 3, 41),
						{ id: "acct-old", active: false, error: "Claude Code sign-in for this account could not be refreshed; authorize it again" },
					],
				},
			},
		},
		[STATUS_PATH]: {
			providers: {
				claude: {
					status: "signed-in",
					activeAccountId: "acct-work",
					accounts: [
						{ id: "acct-work", label: "Work", expires: 1 },
						{ id: "acct-home", label: "Home", expires: 1 },
						{ id: "acct-old", expires: 1 },
					],
				},
			},
		},
	});
	render(createElement(SubscriptionUsageBadge, { currentModel: selectsModel("claude-code-oauth", "claude-opus-5-5") }));
	const pill = await screen.findByRole("button", { name: /Subscription usage · Claude/u });
	expect(pill.textContent).toBe("Claude 5h 12% · Wk 79%");

	pill.click();
	await waitFor(() => expect(requested).toContain(STATUS_PATH));
	const panel = await openPanel();
	await waitFor(() => expect(panel.querySelector('[data-usage-account="acct-work"]')?.textContent).toContain("Work"));
	const work = panel.querySelector<HTMLElement>('[data-usage-account="acct-work"]')!;
	const home = panel.querySelector<HTMLElement>('[data-usage-account="acct-home"]')!;
	const old = panel.querySelector<HTMLElement>('[data-usage-account="acct-old"]')!;

	expect(work.textContent).toContain("Default");
	expect(work.textContent).toContain("5-hour limit");
	expect(work.textContent).toContain("12% used");
	expect(work.textContent).toContain("Resets in 2h 14m");
	expect(work.textContent).toContain("Resets in 5d 17h");
	expect(work.textContent).toContain("Extra usage 12.34 / 50.00 USD");

	expect(home.textContent).toContain("Home");
	expect(home.textContent).not.toContain("Default");
	expect(home.textContent).toContain("3% used");
	expect(home.textContent).toContain("41% used");
	expect(home.textContent).not.toContain("Extra usage");
	expect(
		// The panel measures itself hidden first, so its computed names are empty: match the attribute.
		home.querySelector('[role="progressbar"][aria-label="Claude Home, 5-hour limit: 3% used"]')?.getAttribute("aria-valuenow"),
	).toBe("3");

	// No label saved: a numbered fallback, plus that account's own error.
	expect(old.textContent).toContain("Account 3");
	expect(old.textContent).toContain("could not be refreshed; authorize it again");
	expect(within(old).queryAllByRole("progressbar", { hidden: true })).toHaveLength(0);
});

it("follows the default account in the pill after a switch", async () => {
	stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: {
				claude: {
					supported: true,
					accounts: [claudeAccount("acct-work", false, 12, 79), claudeAccount("acct-home", true, 3, 41)],
				},
			},
		},
	});
	render(createElement(SubscriptionUsageBadge, { currentModel: selectsModel("claude-code-oauth", "claude-opus-5-5") }));
	const pill = await screen.findByRole("button", { name: /Subscription usage · Claude/u });
	expect(pill.textContent).toBe("Claude 5h 3% · Wk 41%");
});
it("positions the open panel itself, since DSH 0.3 primitives ship no anchoring hook", async () => {
	stubFetch({
		[SUBSCRIPTION_USAGE_PATH]: {
			providers: { claude: { supported: true, accounts: [claudeAccount("acct-work", true, 12, 79)] } },
		},
	});
	render(createElement(SubscriptionUsageBadge, { currentModel: selectsModel("claude-code-oauth", "claude-opus-5-5") }));
	const pill = await screen.findByRole("button", { name: /Subscription usage · Claude/u });
	pill.click();
	const panel = await openPanel();
	// Measured and placed: no longer the hidden measuring style.
	await waitFor(() => expect(panel.style.visibility).not.toBe("hidden"));
	expect(panel.style.position).toBe("fixed");
	expect(panel.style.top).toMatch(/px$/u);
	expect(panel.style.left).toMatch(/px$/u);
});

it("imports only primitives the DSH host exports", async () => {
	// The jsdom stub mirrors the host's real exports; a named import missing
	// from it is undefined in the browser and crashes the badge on render.
	const stub: Record<string, unknown> = await import("@deepseek-ai/dsh-client-ui-primitives");
	const { readFile } = await import("node:fs/promises");
	const { join } = await import("node:path");
	// jsdom gives import.meta.url an http scheme, so resolve from the project root.
	const source = await readFile(join(process.cwd(), "src/client/SubscriptionUsageBadge.tsx"), "utf8");
	const named = [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"@deepseek-ai\/dsh-client-ui-primitives"/gu)]
		.flatMap((match) => (match[1] ?? "").split(","))
		.map((name) => name.trim().replace(/^type\s+/u, ""))
		.filter((name) => name.length > 0);
	expect(named.length).toBeGreaterThan(0);
	for (const name of named) expect(Object.keys(stub)).toContain(name);
	expect(Object.keys(stub)).not.toContain("useAnchoredPosition");
});