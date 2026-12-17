import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OAuthCredential, Provider } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AccountTokenSource, createProviderAccountsUsage } from "../src/account-usage.ts";
import { CLAUDE_CODE_OAUTH_PROVIDER, type OAuthProviderDefinition } from "../src/oauth-providers.ts";
import { OAuthProviderSession } from "../src/oauth-session.ts";
import { OAuthCredentialFileStore } from "../src/store.ts";

const ACTIVE = "acct-0000000000000001";
const OTHER = "acct-0000000000000002";

describe("createProviderAccountsUsage", () => {
	function fixture(
		accounts = [
			{ id: ACTIVE, active: true },
			{ id: OTHER, active: false },
		],
	) {
		const ids = [...accounts];
		const session = {
			accountIds: vi.fn(async () => ids),
			resolveAccountAccessToken: vi.fn(async (id: string) => `token-${id}`),
			invalidateAccountAccessToken: vi.fn(async () => {}),
		};
		const readers: { auth: AccountTokenSource; clear: ReturnType<typeof vi.fn> }[] = [];
		const usage = createProviderAccountsUsage({
			session,
			displayName: "Claude Code",
			createReader: (auth) => {
				const reader = {
					auth,
					read: vi.fn(async () => ({ token: (await auth.resolve())?.accessToken })),
					clear: vi.fn(),
				};
				readers.push(reader);
				return reader;
			},
		});
		return { ids, session, readers, usage };
	}

	it("reads every account with its own token and keeps the active one as `usage`", async () => {
		const { usage, session } = fixture();
		await expect(usage.readAll()).resolves.toEqual({
			supported: true,
			usage: { token: `token-${ACTIVE}` },
			accounts: [
				{ id: ACTIVE, active: true, usage: { token: `token-${ACTIVE}` } },
				{ id: OTHER, active: false, usage: { token: `token-${OTHER}` } },
			],
		});
		expect(session.resolveAccountAccessToken).toHaveBeenCalledWith(OTHER);
	});

	it("reports a failing account on its own row without failing the others", async () => {
		const { usage, session } = fixture();
		session.resolveAccountAccessToken.mockImplementation(async (id: string) => {
			if (id === OTHER) throw new Error("OAuth refresh failed for anthropic: invalid_grant sk-ant-oat01-secret");
			return `token-${id}`;
		});
		const share = await usage.readAll();
		expect(share.accounts[0]).toEqual({ id: ACTIVE, active: true, usage: { token: `token-${ACTIVE}` } });
		expect(share.accounts[1]).toEqual({
			id: OTHER,
			active: false,
			error: "Claude Code sign-in for this account could not be refreshed; authorize it again",
		});
	});

	it("is unsupported without usable accounts and omits `usage` when the active account fails", async () => {
		const empty = fixture([]);
		await expect(empty.usage.readAll()).resolves.toEqual({ supported: false, accounts: [] });

		const { usage, session } = fixture();
		session.resolveAccountAccessToken.mockImplementation(async (id: string) => {
			if (id === ACTIVE) throw new Error("refresh failed");
			return `token-${id}`;
		});
		const share = await usage.readAll();
		expect(share.supported).toBe(true);
		expect(share).not.toHaveProperty("usage");
	});

	it("reads only the active account for the per-provider route", async () => {
		const { usage, session } = fixture();
		await expect(usage.readActive()).resolves.toEqual({ token: `token-${ACTIVE}` });
		expect(session.resolveAccountAccessToken).not.toHaveBeenCalledWith(OTHER);
		await expect(fixture([{ id: OTHER, active: false }]).usage.readActive()).rejects.toThrow(
			"Claude Code subscription is not connected",
		);
	});

	it("invalidates the token of the account whose read was rejected", async () => {
		const { usage, readers, session } = fixture();
		await usage.readAll();
		await readers[1]!.auth.invalidate();
		expect(session.invalidateAccountAccessToken).toHaveBeenCalledWith(OTHER);
	});

	it("reuses one reader per account, forgets removed accounts, and clears every reader", async () => {
		const { usage, readers, ids } = fixture();
		await usage.readAll();
		await usage.readAll();
		expect(readers).toHaveLength(2);
		usage.clear();
		for (const reader of readers) expect(reader.clear).toHaveBeenCalledTimes(1);

		ids.splice(1, 1);
		await usage.readAll();
		ids.push({ id: OTHER, active: false });
		await usage.readAll();
		// The removed account came back with a fresh reader, not its old cache.
		expect(readers).toHaveLength(3);
	});
});

describe("OAuthProviderSession per-account tokens", () => {
	const directories: string[] = [];
	afterEach(async () => {
		for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true });
	});

	function credential(access: string, expires: number): OAuthCredential {
		return { type: "oauth", access, refresh: `refresh-${access}`, expires };
	}

	async function sessionFixture() {
		const directory = await mkdtemp(join(tmpdir(), "dsh-coding-oauth-account-usage-"));
		directories.push(directory);
		const refresh = vi.fn(async (current: OAuthCredential) =>
			credential(`fresh-${current.access}`, Date.now() + 3_600_000),
		);
		const definition: OAuthProviderDefinition = {
			...CLAUDE_CODE_OAUTH_PROVIDER,
			providerFactory: () => {
				const base = CLAUDE_CODE_OAUTH_PROVIDER.providerFactory();
				const provider = Object.create(Object.getPrototypeOf(base)) as Provider;
				Object.assign(provider, base, {
					auth: {
						oauth: {
							name: "test OAuth",
							login: async () => {
								throw new Error("no login in tests");
							},
							refresh,
							toAuth: async (current: OAuthCredential) => ({ apiKey: current.access }),
						},
					},
				});
				return provider;
			},
		};
		const store = new OAuthCredentialFileStore(
			definition.nativeProviderId,
			join(directory, definition.authFilename),
			definition.route,
		);
		await store.upsertAccount({
			id: ACTIVE,
			credential: credential("active", Date.now() + 3_600_000),
			makeActive: true,
		});
		await store.upsertAccount({ id: OTHER, credential: credential("other", Date.now() - 1_000) });
		const session = new OAuthProviderSession(
			definition,
			undefined,
			store,
			join(directory, definition.modelsCacheFilename),
		);
		return { session, store, refresh };
	}

	it("lists every stored account with the active flag", async () => {
		const { session } = await sessionFixture();
		await expect(session.accountIds()).resolves.toEqual([
			{ id: ACTIVE, active: true },
			{ id: OTHER, active: false },
		]);
	});

	it("refreshes an expired inactive account and writes back to that account only", async () => {
		const { session, store, refresh } = await sessionFixture();
		await expect(session.resolveAccountAccessToken(OTHER)).resolves.toBe("fresh-other");
		expect(refresh).toHaveBeenCalledTimes(1);
		expect((await store.readAccount(OTHER))?.access).toBe("fresh-other");
		expect(await store.getActiveAccountId()).toBe(ACTIVE);
		expect((await store.readAccount(ACTIVE))?.access).toBe("active");

		// Still valid: no second refresh.
		await expect(session.resolveAccountAccessToken(OTHER)).resolves.toBe("fresh-other");
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it("uses a still-valid token without refreshing", async () => {
		const { session, refresh } = await sessionFixture();
		await expect(session.resolveAccountAccessToken(ACTIVE)).resolves.toBe("active");
		expect(refresh).not.toHaveBeenCalled();
	});

	it("backdates only the rejected account so its next read refreshes", async () => {
		const { session, store, refresh } = await sessionFixture();
		await session.invalidateAccountAccessToken(ACTIVE);
		expect((await store.readAccount(ACTIVE))!.expires).toBeLessThan(Date.now());
		expect((await store.readAccount(OTHER))!.access).toBe("other");
		await expect(session.resolveAccountAccessToken(ACTIVE)).resolves.toBe("fresh-active");
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(await store.getActiveAccountId()).toBe(ACTIVE);
	});
});
