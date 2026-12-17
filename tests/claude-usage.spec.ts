import { describe, expect, it, vi } from "vitest";
import {
	CLAUDE_OAUTH_BETA,
	CLAUDE_USAGE_URL,
	claudeAuthFromSession,
	createClaudeUsageReader,
	normalizeClaudeUsage,
} from "../src/claude-usage.ts";
import { parseUsage } from "../src/client/parsers.ts";

/** Trimmed shape of a live `GET /api/oauth/usage` answer (Dec 2026): both the meter list and the older window objects. */
const livePayload = {
	five_hour: { utilization: 12, utilization_precise: 11.1, resets_at: "2026-12-17T23:50:00+00:00" },
	seven_day: { utilization: 79, utilization_precise: 78.1, resets_at: "2026-12-19T16:00:00+00:00" },
	seven_day_opus: null,
	seven_day_sonnet: null,
	extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null },
	limits: [
		{
			kind: "session",
			group: "session",
			percent: 12,
			severity: "normal",
			resets_at: "2026-12-17T23:50:00+00:00",
			scope: null,
			is_active: false,
			percent_precise: 11.1,
		},
		{
			kind: "weekly_all",
			group: "weekly",
			percent: 79,
			severity: "warning",
			resets_at: "2026-12-19T16:00:00+00:00",
			scope: null,
			is_active: true,
			percent_precise: 78.1,
		},
		{
			kind: "weekly_scoped",
			group: "weekly",
			percent: 25,
			severity: "normal",
			resets_at: "2026-12-19T16:00:00+00:00",
			scope: { model: { id: null, display_name: "Fable" }, surface: null },
			is_active: false,
			percent_precise: 24.6,
			scope_key: "fable",
		},
	],
	spend: { used: { amount_minor: 0, currency: "USD", exponent: 2 }, enabled: false },
};

const SESSION_RESET = Date.parse("2026-12-17T23:50:00+00:00") / 1000;
const WEEKLY_RESET = Date.parse("2026-12-19T16:00:00+00:00") / 1000;

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function auth(token = "test-claude-token") {
	return {
		resolve: vi.fn(async () => ({ accessToken: token })),
		invalidate: vi.fn(async () => {}),
	};
}

describe("normalizeClaudeUsage", () => {
	it("projects the meter list into session, weekly, and per-model weekly windows", () => {
		expect(normalizeClaudeUsage(livePayload, 1_000)).toEqual({
			rateLimits: [
				{
					id: "session",
					windows: [{ usedPercent: 12, remainingPercent: 88, windowSeconds: 18_000, resetsAt: SESSION_RESET }],
				},
				{
					id: "weekly_all",
					windows: [{ usedPercent: 79, remainingPercent: 21, windowSeconds: 604_800, resetsAt: WEEKLY_RESET }],
				},
				{
					id: "weekly_scoped:fable",
					name: "Fable",
					windows: [{ usedPercent: 25, remainingPercent: 75, windowSeconds: 604_800, resetsAt: WEEKLY_RESET }],
				},
			],
			fetchedAt: 1_000,
		});
	});

	it("falls back to the per-window objects when the meter list is absent", () => {
		const { limits: _limits, ...legacy } = livePayload;
		const usage = normalizeClaudeUsage({ ...legacy, seven_day_opus: { utilization: 40, resets_at: null } }, 1_000);
		expect(usage.rateLimits).toEqual([
			{
				id: "five_hour",
				windows: [{ usedPercent: 12, remainingPercent: 88, windowSeconds: 18_000, resetsAt: SESSION_RESET }],
			},
			{
				id: "seven_day",
				windows: [{ usedPercent: 79, remainingPercent: 21, windowSeconds: 604_800, resetsAt: WEEKLY_RESET }],
			},
			{
				id: "seven_day_opus",
				name: "Opus",
				windows: [{ usedPercent: 40, remainingPercent: 60, windowSeconds: 604_800 }],
			},
		]);
	});

	it("falls back when the meter list has no usable rows", () => {
		const usage = normalizeClaudeUsage({ ...livePayload, limits: [{ kind: "session" }, null, "x"] });
		expect(usage.rateLimits.map((limit) => limit.id)).toEqual(["five_hour", "seven_day"]);
	});

	it("skips unknown or broken rows, clamps percents, and keeps the first duplicate", () => {
		const usage = normalizeClaudeUsage({
			limits: [
				{ kind: "session", group: "session", percent: 140, resets_at: "not a date" },
				{ kind: "session", group: "session", percent: 1 },
				{ kind: "weekly_all", group: "weekly", percent: -5 },
				{ kind: "mystery", percent_precise: 33.3 },
				{ kind: "", percent: 10 },
				{ kind: "weekly_all", group: "weekly", percent: "50" },
			],
		});
		expect(usage.rateLimits).toEqual([
			{ id: "session", windows: [{ usedPercent: 100, remainingPercent: 0, windowSeconds: 18_000 }] },
			{ id: "weekly_all", windows: [{ usedPercent: 0, remainingPercent: 100, windowSeconds: 604_800 }] },
			{ id: "mystery", windows: [{ usedPercent: 33.3, remainingPercent: 66.7 }] },
		]);
	});

	it("reports extra usage spending only while it is turned on", () => {
		expect(normalizeClaudeUsage(livePayload)).not.toHaveProperty("extraUsage");
		const spending = {
			...livePayload,
			spend: {
				used: { amount_minor: 1234, currency: "USD", exponent: 2 },
				limit: { amount_minor: 5000, currency: "USD", exponent: 2 },
				percent: 24.68,
				enabled: true,
			},
		};
		expect(normalizeClaudeUsage(spending).extraUsage).toEqual({
			used: "12.34",
			limit: "50.00",
			currency: "USD",
			usedPercent: 24.68,
		});
		const uncapped = { ...spending, spend: { ...spending.spend, limit: null, percent: null } };
		expect(normalizeClaudeUsage(uncapped).extraUsage).toEqual({ used: "12.34", currency: "USD" });
		const broken = {
			...spending,
			spend: { ...spending.spend, used: { amount_minor: "12", currency: "USD", exponent: 2 } },
		};
		expect(normalizeClaudeUsage(broken)).not.toHaveProperty("extraUsage");
		const mixed = {
			...spending,
			spend: { ...spending.spend, limit: { amount_minor: 5000, currency: "EUR", exponent: 2 } },
		};
		expect(normalizeClaudeUsage(mixed).extraUsage).not.toHaveProperty("limit");
	});

	it("returns no windows for an answer without quota instead of inventing numbers", () => {
		expect(normalizeClaudeUsage({ five_hour: null, seven_day: null }).rateLimits).toEqual([]);
	});

	it("rejects a non-object answer", () => {
		expect(() => normalizeClaudeUsage([])).toThrow("malformed usage response");
		expect(() => normalizeClaudeUsage(null)).toThrow("malformed usage response");
	});

	it("is read by the client parser without loss", () => {
		const usage = normalizeClaudeUsage(livePayload, 1_000);
		const view = parseUsage(JSON.parse(JSON.stringify(usage)));
		expect(view?.rateLimits).toEqual(usage.rateLimits);
		expect(view?.fetchedAt).toBe(1_000);
	});
});

describe("createClaudeUsageReader", () => {
	it("sends the subscription token with the OAuth beta header and caches within the TTL", async () => {
		let clock = 1_000;
		const credentials = auth();
		const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => jsonResponse(livePayload));
		const reader = createClaudeUsageReader({
			auth: credentials,
			fetchImpl: fetchImpl as unknown as typeof fetch,
			now: () => clock,
			ttlMs: 60_000,
		});

		const first = await reader.read();
		expect(fetchImpl).toHaveBeenCalledTimes(1);
		const [url, init] = fetchImpl.mock.calls[0]!;
		expect(url).toBe(CLAUDE_USAGE_URL);
		expect(init?.method).toBe("GET");
		expect(init?.headers).toMatchObject({
			Authorization: "Bearer test-claude-token",
			"anthropic-beta": CLAUDE_OAUTH_BETA,
		});
		expect(first.rateLimits).toHaveLength(3);

		await reader.read();
		expect(fetchImpl).toHaveBeenCalledTimes(1);

		clock += 60_001;
		await reader.read();
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});

	it("shares one request between concurrent reads", async () => {
		let release: (() => void) | undefined;
		const fetchImpl = vi.fn(
			() =>
				new Promise<Response>((resolve) => {
					release = () => resolve(jsonResponse(livePayload));
				}),
		);
		const reader = createClaudeUsageReader({ auth: auth(), fetchImpl: fetchImpl as unknown as typeof fetch });
		const pending = [reader.read(), reader.read()];
		await vi.waitFor(() => expect(release).toBeDefined());
		release!();
		const [a, b] = await Promise.all(pending);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
		expect(a).toEqual(b);
	});

	it("re-reads after clear(), which the plugin calls on every account change", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(livePayload));
		const reader = createClaudeUsageReader({ auth: auth(), fetchImpl: fetchImpl as unknown as typeof fetch });
		await reader.read();
		reader.clear();
		await reader.read();
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});

	it("invalidates a rejected token and retries once with the refreshed one", async () => {
		let token = "stale-token";
		const credentials = {
			resolve: vi.fn(async () => ({ accessToken: token })),
			invalidate: vi.fn(async () => {
				token = "fresh-token";
			}),
		};
		const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) =>
			(init?.headers as Record<string, string> | undefined)?.Authorization === "Bearer stale-token"
				? jsonResponse({ error: "unauthorized" }, 401)
				: jsonResponse(livePayload),
		);
		const reader = createClaudeUsageReader({ auth: credentials, fetchImpl: fetchImpl as unknown as typeof fetch });
		const usage = await reader.read();
		expect(credentials.invalidate).toHaveBeenCalledTimes(1);
		expect(fetchImpl).toHaveBeenCalledTimes(2);
		expect(usage.rateLimits).toHaveLength(3);
	});

	it.each([
		[401, "sign-in needs to be renewed"],
		[403, "did not share quota"],
		[429, "try again in a minute"],
		[500, "HTTP 500"],
	])("turns HTTP %i into a readable error without the token or vendor body", async (status, message) => {
		const fetchImpl = vi.fn(async () => jsonResponse({ error: { message: "vendor-secret-detail" } }, status));
		const reader = createClaudeUsageReader({
			auth: auth("sk-ant-oat01-secret"),
			fetchImpl: fetchImpl as unknown as typeof fetch,
		});
		const error = await reader.read().then(
			() => undefined,
			(caught: unknown) => caught as Error,
		);
		expect(error?.message).toContain(message);
		expect(error?.message).not.toContain("sk-ant-oat01-secret");
		expect(error?.message).not.toContain("vendor-secret-detail");
	});

	it("does not cache a failure", async () => {
		const fetchImpl = vi
			.fn()
			.mockResolvedValueOnce(jsonResponse({}, 500))
			.mockResolvedValueOnce(jsonResponse(livePayload));
		const reader = createClaudeUsageReader({ auth: auth(), fetchImpl: fetchImpl as unknown as typeof fetch });
		await expect(reader.read()).rejects.toThrow("HTTP 500");
		await expect(reader.read()).resolves.toMatchObject({ rateLimits: expect.any(Array) });
	});

	it("reports a signed-out subscription without calling Anthropic", async () => {
		const fetchImpl = vi.fn();
		const reader = createClaudeUsageReader({
			auth: { resolve: async () => undefined, invalidate: async () => {} },
			fetchImpl: fetchImpl as unknown as typeof fetch,
		});
		await expect(reader.read()).rejects.toThrow("not connected");
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it("rejects a non-JSON body as malformed", async () => {
		const fetchImpl = vi.fn(async () => new Response("<html>", { status: 200 }));
		const reader = createClaudeUsageReader({ auth: auth(), fetchImpl: fetchImpl as unknown as typeof fetch });
		await expect(reader.read()).rejects.toThrow("malformed usage response");
	});
});

describe("claudeAuthFromSession", () => {
	it("treats a missing or empty token as signed out", async () => {
		const session = { resolveAccessToken: vi.fn(async () => ""), invalidateAccessToken: vi.fn(async () => {}) };
		await expect(claudeAuthFromSession(session).resolve()).resolves.toBeUndefined();
		session.resolveAccessToken.mockResolvedValueOnce("token");
		await expect(claudeAuthFromSession(session).resolve()).resolves.toEqual({ accessToken: "token" });
		await claudeAuthFromSession(session).invalidate();
		expect(session.invalidateAccessToken).toHaveBeenCalledTimes(1);
	});
});
