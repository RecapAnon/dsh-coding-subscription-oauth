import { mkdtemp, readFile, rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { Context } from "@deepseek-ai/cordis";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderUsageShare } from "../src/account-usage.ts";
import {
	CLAUDE_USAGE_PATH,
	CODING_OAUTH_ACCOUNTS_REMOVE_PATH,
	CODING_OAUTH_ACCOUNTS_RENAME_PATH,
	CODING_OAUTH_ACCOUNTS_SET_ACTIVE_PATH,
	CODING_OAUTH_LOGIN_PATH,
	CODING_OAUTH_STATUS_PATH,
	CODING_OAUTH_SUBSCRIPTION_USAGE_PATH,
	GROK_BUILD_AUTH_IMPORT_PATH,
	GROK_BUILD_AUTH_LOGIN_CODE_PATH,
	GROK_BUILD_AUTH_LOGIN_PATH,
	GROK_BUILD_AUTH_STATUS_PATH,
	type GrokBuildWebAuth,
	registerCodingOAuthRoutes,
	registerGrokBuildAuthRoutes,
	type SubscriptionUsageSources,
} from "../src/auth-routes.ts";
import { OAUTH_PROVIDER_DEFINITIONS } from "../src/oauth-providers.ts";
import { OAuthProviderSession } from "../src/oauth-session.ts";
import { GrokBuildSession } from "../src/session.ts";
import { GrokBuildCredentialStore, OAuthCredentialFileStore } from "../src/store.ts";
import {
	createOwnerRequestPolicy,
	OWNER_CSRF_HEADER,
	OWNER_PROOF_HEADER,
	type OwnerRequestPolicy,
} from "../src/web-origin.ts";

interface RegisteredRoute {
	path: string;
	handler(request: IncomingMessage, response: ServerResponse): void | Promise<void>;
}

class TestResponse {
	status = 0;
	body = "";

	writeHead(status: number): this {
		this.status = status;
		return this;
	}

	end(value?: string): this {
		this.body += value ?? "";
		return this;
	}
}

function request(
	body: string,
	headers: IncomingMessage["headers"] = {},
	method = "POST",
	remoteAddress = "127.0.0.1",
): IncomingMessage {
	const stream = Readable.from([body]) as unknown as IncomingMessage;
	Object.defineProperties(stream, {
		method: { value: method, configurable: true },
		headers: { value: { host: "127.0.0.1:3080", ...headers }, configurable: true },
		socket: { value: { remoteAddress }, configurable: true },
	});
	return stream;
}

const temporaryDirectories: string[] = [];

afterEach(async () => {
	for (const directory of temporaryDirectories.splice(0)) await rm(directory, { recursive: true, force: true });
});

async function loginHandler(): Promise<RegisteredRoute["handler"]> {
	const directory = await mkdtemp(join(tmpdir(), "dsh-coding-oauth-routes-"));
	temporaryDirectories.push(directory);
	const routes = new Map<string, RegisteredRoute["handler"]>();
	const cleanups: Array<() => void | Promise<void>> = [];
	const context = {
		webServer: {
			register(route: RegisteredRoute) {
				routes.set(route.path, route.handler);
				return () => routes.delete(route.path);
			},
		},
		llm: { listProviders: () => [] },
		effect(setup: () => void | (() => void | Promise<void>)) {
			const cleanup = setup();
			if (typeof cleanup === "function") cleanups.push(cleanup);
		},
	} as unknown as Context;
	registerCodingOAuthRoutes(
		context,
		new GrokBuildSession(new GrokBuildCredentialStore(join(directory, "auth.json"))),
		[],
	);
	const handler = routes.get(CODING_OAUTH_LOGIN_PATH);
	if (handler === undefined) throw new Error("login route was not registered");
	return handler;
}

async function codingStatusHandler(
	listProviders: () => readonly { id: string }[],
	ownerRequestPolicy?: OwnerRequestPolicy,
): Promise<RegisteredRoute["handler"]> {
	const directory = await mkdtemp(join(tmpdir(), "dsh-coding-oauth-status-"));
	temporaryDirectories.push(directory);
	const routes = new Map<string, RegisteredRoute["handler"]>();
	const context = {
		webServer: {
			register(route: RegisteredRoute) {
				routes.set(route.path, route.handler);
				return () => routes.delete(route.path);
			},
		},
		llm: { listProviders },
		effect(setup: () => void | (() => void | Promise<void>)) {
			setup();
		},
	} as unknown as Context;
	const subscriptions = OAUTH_PROVIDER_DEFINITIONS.map(
		(definition) =>
			new OAuthProviderSession(
				definition,
				undefined,
				new OAuthCredentialFileStore(
					definition.nativeProviderId,
					join(directory, definition.authFilename),
					definition.route,
				),
				join(directory, definition.modelsCacheFilename),
			),
	);
	registerCodingOAuthRoutes(
		context,
		new GrokBuildSession(new GrokBuildCredentialStore(join(directory, "grok-auth.json"))),
		subscriptions,
		ownerRequestPolicy,
	);
	const handler = routes.get(CODING_OAUTH_STATUS_PATH);
	if (handler === undefined) throw new Error("status route was not registered");
	return handler;
}

describe("Coding OAuth HTTP body guards", () => {
	it("returns 400 for malformed JSON instead of a generic route failure", async () => {
		const handler = await loginHandler();
		const response = new TestResponse();
		await handler(request("{not-json"), response as unknown as ServerResponse);
		expect(response.status).toBe(400);
		expect(JSON.parse(response.body)).toEqual({ error: "request body must contain valid JSON" });
	});

	it("returns 413 before parsing an oversized declared body", async () => {
		const handler = await loginHandler();
		const response = new TestResponse();
		await handler(request("", { "content-length": String(64 * 1024 + 1) }), response as unknown as ServerResponse);
		expect(response.status).toBe(413);
		expect(JSON.parse(response.body)).toEqual({ error: "request body is too large" });
	});

	it("keeps loopback and cross-site request protections ahead of body parsing", async () => {
		const handler = await loginHandler();
		const response = new TestResponse();
		await handler(request("{}", { "sec-fetch-site": "cross-site" }), response as unknown as ServerResponse);
		expect(response.status).toBe(403);
	});
});

describe("Coding OAuth Antigravity status", () => {
	for (const [label, providers, installed] of [
		["installed", [{ id: "agy" }], true],
		["absent", [{ id: "codex-oauth" }], false],
	] as const) {
		it(`reports Antigravity as ${label}`, async () => {
			const handler = await codingStatusHandler(() => providers);
			const response = new TestResponse();
			await handler(request("", {}, "GET"), response as unknown as ServerResponse);
			expect(response.status).toBe(200);
			expect(JSON.parse(response.body).accessMode).toBe("loopback");
			expect(JSON.parse(response.body).antigravity).toEqual({
				installed,
				route: "agy",
				management: "cli",
			});
			expect(JSON.parse(response.body).opencodeGo).toEqual({ active: false, lastCall: "no-call", updatedAt: null });
		});
	}

	it("contains adapter-list failures and keeps the account cards usable", async () => {
		const handler = await codingStatusHandler(() => {
			throw new Error("unrelated adapter registry failure");
		});
		const response = new TestResponse();
		await handler(request("", {}, "GET"), response as unknown as ServerResponse);
		expect(response.status).toBe(200);
		expect(JSON.parse(response.body).antigravity).toEqual({
			installed: false,
			route: "agy",
			management: "cli",
		});
		expect(JSON.parse(response.body).opencodeGo).toEqual({ active: false, lastCall: "no-call", updatedAt: null });
	});

	it("returns trusted-https-proxy accessMode only after the full owner proof succeeds", async () => {
		const handler = await codingStatusHandler(
			() => [],
			createOwnerRequestPolicy({
				trustedProxy: {
					peers: ["10.0.0.8"],
					origins: ["https://dsh.example.test"],
					ownerProof: "owner-proof-secret",
					csrfToken: "csrf-proof-secret",
				},
			}),
		);
		const response = new TestResponse();
		await handler(
			request(
				"",
				{
					host: "dsh.example.test",
					origin: "https://dsh.example.test",
					"sec-fetch-site": "same-origin",
					[OWNER_PROOF_HEADER]: "owner-proof-secret",
					[OWNER_CSRF_HEADER]: "csrf-proof-secret",
				},
				"GET",
				"10.0.0.8",
			),
			response as unknown as ServerResponse,
		);
		expect(response.status).toBe(200);
		expect(JSON.parse(response.body).accessMode).toBe("trusted-https-proxy");
	});
});

function createAuthRouteContext(failOnPath?: string): {
	routes: Map<string, RegisteredRoute["handler"]>;
	cleanups: Array<() => void | Promise<void>>;
	context: Context;
} {
	const routes = new Map<string, RegisteredRoute["handler"]>();
	const cleanups: Array<() => void | Promise<void>> = [];
	const context = {
		webServer: {
			register(route: RegisteredRoute) {
				if (failOnPath !== undefined && route.path === failOnPath) {
					throw new Error(`webserver: duplicate exact route "${route.path}"`);
				}
				routes.set(route.path, route.handler);
				return () => {
					routes.delete(route.path);
				};
			},
		},
		llm: { listProviders: () => [] },
		effect(setup: () => void | (() => void | Promise<void>)) {
			const cleanup = setup();
			if (typeof cleanup === "function") cleanups.push(cleanup);
		},
	} as unknown as Context;
	return { routes, cleanups, context };
}

function unusedSession(): GrokBuildSession {
	return {} as GrokBuildSession;
}

describe("OAuth route registrar atomic setup", () => {
	it("retires the legacy direct Grok import so Pull confirmation cannot be bypassed", async () => {
		const { routes, context } = createAuthRouteContext();
		registerGrokBuildAuthRoutes(context, unusedSession());
		const handler = routes.get(GROK_BUILD_AUTH_IMPORT_PATH);
		if (handler === undefined) throw new Error("legacy import route was not registered");
		const response = new TestResponse();
		await handler(request(""), response as unknown as ServerResponse);
		expect(response.status).toBe(410);
		expect(JSON.parse(response.body)).toEqual({
			error: "legacy import retired; use OAuth Pull preview and confirmation",
		});
	});

	it("rolls back earlier Grok routes when a later register throws", () => {
		const { routes, context } = createAuthRouteContext(GROK_BUILD_AUTH_LOGIN_CODE_PATH);
		expect(() => registerGrokBuildAuthRoutes(context, unusedSession())).toThrow(
			`webserver: duplicate exact route "${GROK_BUILD_AUTH_LOGIN_CODE_PATH}"`,
		);
		expect(routes.size).toBe(0);
		expect(routes.has(GROK_BUILD_AUTH_STATUS_PATH)).toBe(false);
		expect(routes.has(GROK_BUILD_AUTH_LOGIN_PATH)).toBe(false);
	});

	it("does not let the Grok group own or dispose an injected existingAuth", async () => {
		const { routes, cleanups, context } = createAuthRouteContext();
		let disposeCalls = 0;
		const existingAuth = {
			dispose: async () => {
				disposeCalls += 1;
			},
		} as unknown as GrokBuildWebAuth;
		registerGrokBuildAuthRoutes(context, unusedSession(), existingAuth);
		expect(routes.has(GROK_BUILD_AUTH_STATUS_PATH)).toBe(true);
		for (const cleanup of cleanups) await cleanup();
		expect(routes.size).toBe(0);
		expect(disposeCalls).toBe(0);
	});

	it("does not dispose existingAuth when Grok setup rolls back", () => {
		const { routes, context } = createAuthRouteContext(GROK_BUILD_AUTH_LOGIN_CODE_PATH);
		let disposeCalls = 0;
		const existingAuth = {
			dispose: async () => {
				disposeCalls += 1;
			},
		} as unknown as GrokBuildWebAuth;
		expect(() => registerGrokBuildAuthRoutes(context, unusedSession(), existingAuth)).toThrow(
			`webserver: duplicate exact route "${GROK_BUILD_AUTH_LOGIN_CODE_PATH}"`,
		);
		expect(routes.size).toBe(0);
		expect(disposeCalls).toBe(0);
	});

	it("rolls back earlier Coding routes when a later register throws", () => {
		const { routes, context } = createAuthRouteContext(CODING_OAUTH_LOGIN_PATH);
		expect(() => registerCodingOAuthRoutes(context, unusedSession(), [])).toThrow(
			`webserver: duplicate exact route "${CODING_OAUTH_LOGIN_PATH}"`,
		);
		expect(routes.has(CODING_OAUTH_STATUS_PATH)).toBe(false);
		expect(routes.has(CODING_OAUTH_LOGIN_PATH)).toBe(false);
		expect(routes.has(GROK_BUILD_AUTH_STATUS_PATH)).toBe(true);
	});

	it("registers multi-account set-active and remove routes", () => {
		const { routes, context } = createAuthRouteContext();
		registerCodingOAuthRoutes(context, unusedSession(), []);
		expect(routes.has(CODING_OAUTH_ACCOUNTS_SET_ACTIVE_PATH)).toBe(true);
		expect(routes.has(CODING_OAUTH_ACCOUNTS_REMOVE_PATH)).toBe(true);
	});
});

describe("Coding OAuth account rename route", () => {
	const secretAccess = "sk-ant-oat01-renameaccesssecretvalue";
	const secretRefresh = "renamerefreshsecretvalue0123456789";

	async function renameFixture(ownerRequestPolicy?: OwnerRequestPolicy): Promise<{
		rename: RegisteredRoute["handler"];
		status: RegisteredRoute["handler"];
		claude: OAuthCredentialFileStore;
		grok: GrokBuildCredentialStore;
		claudePath: string;
	}> {
		const directory = await mkdtemp(join(tmpdir(), "dsh-coding-oauth-rename-"));
		temporaryDirectories.push(directory);
		const { routes, context } = createAuthRouteContext();
		const stores = new Map<string, OAuthCredentialFileStore>();
		const subscriptions = OAUTH_PROVIDER_DEFINITIONS.map((definition) => {
			const store = new OAuthCredentialFileStore(
				definition.nativeProviderId,
				join(directory, definition.authFilename),
				definition.route,
			);
			stores.set(definition.slug, store);
			return new OAuthProviderSession(definition, undefined, store, join(directory, definition.modelsCacheFilename));
		});
		const grok = new GrokBuildCredentialStore(join(directory, "grok-auth.json"));
		registerCodingOAuthRoutes(context, new GrokBuildSession(grok), subscriptions, ownerRequestPolicy);
		const claude = stores.get("claude");
		const rename = routes.get(CODING_OAUTH_ACCOUNTS_RENAME_PATH);
		const status = routes.get(CODING_OAUTH_STATUS_PATH);
		if (claude === undefined || rename === undefined || status === undefined) throw new Error("fixture incomplete");
		const credential = {
			type: "oauth" as const,
			access: secretAccess,
			refresh: secretRefresh,
			expires: Date.now() + 3_600_000,
		};
		await claude.upsertAccount({ id: "acct-0000000000000001", credential, makeActive: true });
		await claude.upsertAccount({ id: "acct-0000000000000002", credential });
		await grok.upsertAccount({ id: "grok-user", credential, makeActive: true });
		return {
			rename,
			status,
			claude,
			grok,
			claudePath: join(directory, OAUTH_PROVIDER_DEFINITIONS.find((d) => d.slug === "claude")!.authFilename),
		};
	}

	async function call(
		handler: RegisteredRoute["handler"],
		body: unknown,
		headers: IncomingMessage["headers"] = {},
		method = "POST",
	): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
		const response = new TestResponse();
		await handler(
			request(typeof body === "string" ? body : JSON.stringify(body), headers, method),
			response as unknown as ServerResponse,
		);
		return { status: response.status, json: JSON.parse(response.body) as Record<string, unknown>, text: response.body };
	}

	it("registers the rename route next to set-active and remove", () => {
		const { routes, context } = createAuthRouteContext();
		registerCodingOAuthRoutes(context, unusedSession(), []);
		expect(routes.has(CODING_OAUTH_ACCOUNTS_RENAME_PATH)).toBe(true);
	});

	it("renames a Claude account, returns the token-free summary and keeps the default", async () => {
		const { rename, status, claude } = await renameFixture();
		const result = await call(rename, { provider: "claude", accountId: "acct-0000000000000002", label: "  Personal " });
		expect(result.status).toBe(200);
		expect(result.json.account).toEqual({
			id: "acct-0000000000000002",
			label: "Personal",
			expires: expect.any(Number),
		});
		const providers = result.json.providers as Record<string, { accounts: unknown[]; activeAccountId: string }>;
		expect(providers.claude?.activeAccountId).toBe("acct-0000000000000001");
		expect(providers.claude?.accounts).toContainEqual(expect.objectContaining({ label: "Personal" }));
		expect(await claude.getActiveAccountId()).toBe("acct-0000000000000001");
		const statusResult = await call(status, "", {}, "GET");
		for (const text of [result.text, statusResult.text]) {
			expect(text).not.toContain(secretAccess);
			expect(text).not.toContain(secretRefresh);
			expect(text).not.toMatch(/"access"|"refresh"|sk-ant-oat/u);
		}
	});

	it("renames a Grok account through the same route", async () => {
		const { rename, grok } = await renameFixture();
		const result = await call(rename, { provider: "grok", accountId: "grok-user", label: "Team" });
		expect(result.status).toBe(200);
		expect(await grok.listAccounts()).toEqual([expect.objectContaining({ id: "grok-user", label: "Team" })]);
	});

	it("clears the label when the trimmed label is empty", async () => {
		const { rename, claude } = await renameFixture();
		await call(rename, { provider: "claude", accountId: "acct-0000000000000002", label: "Personal" });
		const result = await call(rename, { provider: "claude", accountId: "acct-0000000000000002", label: "  " });
		expect(result.status).toBe(200);
		expect(result.json.account).toEqual({ id: "acct-0000000000000002", expires: expect.any(Number) });
		expect((await claude.listAccounts()).some((account) => account.label !== undefined)).toBe(false);
	});

	for (const [name, body, pattern] of [
		["too long", { provider: "claude", accountId: "acct-0000000000000002", label: "x".repeat(65) }, /at most 64/u],
		["control characters", { provider: "claude", accountId: "acct-0000000000000002", label: "a\u0007b" }, /control/u],
		[
			"a bidi override (U+202E)",
			{ provider: "claude", accountId: "acct-0000000000000002", label: "a\u202Eb" },
			/invisible/u,
		],
		[
			"a zero-width space (U+200B)",
			{ provider: "claude", accountId: "acct-0000000000000002", label: "a\u200Bb" },
			/invisible/u,
		],
		[
			"a line separator (U+2028)",
			{ provider: "claude", accountId: "acct-0000000000000002", label: "a\u2028b" },
			/invisible/u,
		],
		[
			"a paragraph separator (U+2029)",
			{ provider: "claude", accountId: "acct-0000000000000002", label: "a\u2029b" },
			/invisible/u,
		],
		[
			"65 emoji",
			{ provider: "claude", accountId: "acct-0000000000000002", label: "\u{1F600}".repeat(65) },
			/at most 64/u,
		],
		[
			"non-string label",
			{ provider: "claude", accountId: "acct-0000000000000002", label: 7 },
			/label must be a string/u,
		],
		["missing label", { provider: "claude", accountId: "acct-0000000000000002" }, /label must be a string/u],
		["missing accountId", { provider: "claude", label: "Work" }, /accountId/u],
		[
			"unknown provider",
			{ provider: "provider-a", accountId: "acct-0000000000000002", label: "Work" },
			/provider must be/u,
		],
		["array body", [], /request body must be an object/u],
	] as const) {
		it(`rejects ${name} with 400 and leaves the file unchanged`, async () => {
			const { rename, claudePath } = await renameFixture();
			const before = await readFile(claudePath, "utf8");
			const result = await call(rename, body);
			expect(result.status).toBe(400);
			expect(String(result.json.error)).toMatch(pattern);
			expect(await readFile(claudePath, "utf8")).toBe(before);
		});
	}

	it("returns 404 for an unknown account and for an account of another provider", async () => {
		const { rename, claudePath } = await renameFixture();
		const before = await readFile(claudePath);
		const unknown = await call(rename, { provider: "claude", accountId: "acct-ffffffffffffffff", label: "Work" });
		expect(unknown.status).toBe(404);
		expect((await readFile(claudePath)).equals(before)).toBe(true);
		const wrongProvider = await call(rename, { provider: "codex", accountId: "acct-0000000000000002", label: "Work" });
		expect(wrongProvider.status).toBe(404);
		expect(wrongProvider.text).not.toContain(secretAccess);
		expect((await readFile(claudePath)).equals(before)).toBe(true);
	});

	for (const [name, label] of [
		["a ZWJ emoji sequence", "\u{1F469}\u200D\u{1F4BB}"],
		["a ZWNJ Persian word", "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645"],
	] as const) {
		it(`accepts ${name} and stores it unchanged`, async () => {
			const { rename, claude } = await renameFixture();
			const result = await call(rename, { provider: "claude", accountId: "acct-0000000000000002", label });
			expect(result.status).toBe(200);
			expect(result.json.account).toEqual({ id: "acct-0000000000000002", label, expires: expect.any(Number) });
			expect(await claude.listAccounts()).toContainEqual(expect.objectContaining({ label }));
		});
	}

	it("accepts 64 emoji end to end, counting code points rather than UTF-16 units", async () => {
		const { rename, claude } = await renameFixture();
		const label = "\u{1F600}".repeat(64);
		expect(label.length).toBe(128);
		const result = await call(rename, { provider: "claude", accountId: "acct-0000000000000002", label });
		expect(result.status).toBe(200);
		expect(result.json.account).toEqual({ id: "acct-0000000000000002", label, expires: expect.any(Number) });
		expect(await claude.listAccounts()).toContainEqual(expect.objectContaining({ label }));
	});

	it("rejects malformed JSON, oversized bodies and non-POST methods", async () => {
		const { rename } = await renameFixture();
		expect((await call(rename, "{not-json")).status).toBe(400);
		const oversized = await call(rename, "", { "content-length": String(64 * 1024 + 1) });
		expect(oversized.status).toBe(413);
		expect(oversized.json).toEqual({ error: "request body is too large" });
		const streamed = await call(rename, {
			provider: "claude",
			accountId: "acct-0000000000000002",
			label: "x".repeat(64 * 1024),
		});
		expect(streamed.status).toBe(413);
		expect((await call(rename, "", {}, "GET")).status).toBe(405);
	});

	it("enforces the owner request policy before reading the body", async () => {
		const { rename, claude } = await renameFixture();
		const crossSite = await call(
			rename,
			{ provider: "claude", accountId: "acct-0000000000000002", label: "Evil" },
			{ "sec-fetch-site": "cross-site" },
		);
		expect(crossSite.status).toBe(403);
		const foreignOrigin = await call(
			rename,
			{ provider: "claude", accountId: "acct-0000000000000002", label: "Evil" },
			{ origin: "https://example.com" },
		);
		expect(foreignOrigin.status).toBe(403);
		const proxied = await renameFixture(
			createOwnerRequestPolicy({
				trustedProxy: {
					peers: ["10.0.0.8"],
					origins: ["https://dsh.example.test"],
					ownerProof: "owner-proof-secret",
					csrfToken: "csrf-proof-secret",
				},
			}),
		);
		const response = new TestResponse();
		await proxied.rename(
			request(
				JSON.stringify({ provider: "claude", accountId: "acct-0000000000000002", label: "Evil" }),
				{ host: "dsh.example.test", origin: "https://dsh.example.test", "sec-fetch-site": "same-origin" },
				"POST",
				"10.0.0.8",
			),
			response as unknown as ServerResponse,
		);
		expect(response.status).toBe(403);
		expect((await claude.listAccounts()).some((account) => account.label === "Evil")).toBe(false);
		expect((await proxied.claude.listAccounts()).some((account) => account.label === "Evil")).toBe(false);
	});
});

describe("Coding OAuth subscription usage routes", () => {
	const claudeUsage = {
		rateLimits: [{ id: "session", windows: [{ usedPercent: 12, remainingPercent: 88, windowSeconds: 18_000 }] }],
		fetchedAt: 1,
	};

	/** Quota source double: one active and one inactive account unless told otherwise. */
	function source(share: Partial<ProviderUsageShare> & { active?: () => Promise<unknown> } = {}) {
		const accounts = share.accounts ?? [
			{ id: "acct-0000000000000001", active: true, usage: claudeUsage },
			{
				id: "acct-0000000000000002",
				active: false,
				error: "Claude Code sign-in for this account could not be refreshed",
			},
		];
		return {
			readAll: vi.fn(
				async (): Promise<ProviderUsageShare> => ({
					supported: share.supported ?? true,
					...(share.usage === undefined ? { usage: claudeUsage } : { usage: share.usage }),
					accounts,
				}),
			),
			readActive: vi.fn(share.active ?? (async () => claudeUsage)),
		};
	}

	function usageRoutes(usage: SubscriptionUsageSources): Map<string, RegisteredRoute["handler"]> {
		const { routes, context } = createAuthRouteContext();
		registerCodingOAuthRoutes(context, unusedSession(), [], undefined, undefined, undefined, usage);
		return routes;
	}

	async function get(
		handler: RegisteredRoute["handler"] | undefined,
		headers: IncomingMessage["headers"] = {},
	): Promise<{ status: number; json: Record<string, unknown> }> {
		if (handler === undefined) throw new Error("route was not registered");
		const response = new TestResponse();
		await handler(request("", headers, "GET"), response as unknown as ServerResponse);
		return { status: response.status, json: JSON.parse(response.body) as Record<string, unknown> };
	}

	it("answers every account of every subscription in the aggregate", async () => {
		const claude = source();
		const routes = usageRoutes({
			codex: { readAll: () => Promise.reject(new Error("store unreadable")), readActive: vi.fn() },
			claude,
		});
		const result = await get(routes.get(CODING_OAUTH_SUBSCRIPTION_USAGE_PATH));
		expect(result.status).toBe(200);
		expect(result.json).toEqual({
			providers: {
				codex: { supported: false, accounts: [] },
				kimi: { supported: false, accounts: [] },
				claude: {
					supported: true,
					usage: claudeUsage,
					accounts: [
						{ id: "acct-0000000000000001", active: true, usage: claudeUsage },
						{
							id: "acct-0000000000000002",
							active: false,
							error: "Claude Code sign-in for this account could not be refreshed",
						},
					],
				},
			},
		});
		expect(claude.readActive).not.toHaveBeenCalled();
	});

	it("serves the active Claude account on its own route and passes reader errors through", async () => {
		const ok = await get(usageRoutes({ claude: source() }).get(CLAUDE_USAGE_PATH));
		expect(ok).toEqual({ status: 200, json: claudeUsage });

		const failed = await get(
			usageRoutes({
				claude: source({ active: () => Promise.reject(new Error("Claude Code sign-in needs to be renewed")) }),
			}).get(CLAUDE_USAGE_PATH),
		);
		expect(failed.status).toBe(500);
		expect(failed.json).toEqual({ error: "Claude Code sign-in needs to be renewed" });

		const disabled = await get(usageRoutes({}).get(CLAUDE_USAGE_PATH));
		expect(disabled).toEqual({ status: 404, json: { error: "disabled" } });
	});

	it("refuses quota to a foreign origin without reading it", async () => {
		const claude = source();
		const routes = usageRoutes({ claude });
		for (const path of [CLAUDE_USAGE_PATH, CODING_OAUTH_SUBSCRIPTION_USAGE_PATH]) {
			const result = await get(routes.get(path), { origin: "https://example.com" });
			expect(result.status).toBe(403);
		}
		expect(claude.readAll).not.toHaveBeenCalled();
		expect(claude.readActive).not.toHaveBeenCalled();
	});
});
