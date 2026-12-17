/**
 * Quota for every stored account of one subscription, not only the active one.
 *
 * Each account gets its own cached reader (the Codex, Kimi, or Claude reader)
 * whose token comes from that account's credential. Expiring tokens are
 * refreshed through the provider's own OAuth refresh under the credential file
 * lock and written back to that account only, so reading quota never changes
 * which account is active.
 *
 * @module dsh-coding-subscription-oauth/account-usage
 */

import { safeMessage } from "./redact.ts";

/** Token seam every usage reader accepts. */
export interface AccountTokenSource {
	resolve(): Promise<{ accessToken: string } | undefined>;
	invalidate(): Promise<void>;
}

export interface AccountUsageReader {
	read(options?: { force?: boolean; signal?: AbortSignal }): Promise<unknown>;
	clear(): void;
}

/** What the plugin needs from an `OAuthProviderSession`. */
export interface AccountUsageSession {
	accountIds(): Promise<readonly { id: string; active: boolean }[]>;
	resolveAccountAccessToken(accountId: string): Promise<string | undefined>;
	invalidateAccountAccessToken(accountId: string): Promise<void>;
}

/** One account's quota or the reason it is missing. Never carries a token. */
export interface AccountUsageEntry {
	readonly id: string;
	readonly active: boolean;
	readonly usage?: unknown;
	readonly error?: string;
}

/**
 * One provider's share of `GET /oauth/usage`. `usage` stays the active
 * account's quota for older clients; `accounts` lists every stored account.
 */
export interface ProviderUsageShare {
	readonly supported: boolean;
	readonly usage?: unknown;
	readonly accounts: readonly AccountUsageEntry[];
}

export interface ProviderAccountsUsage {
	/** Quota of every stored account; a failing account reports its error instead. */
	readAll(): Promise<ProviderUsageShare>;
	/** Quota of the active account; rejects when none is signed in or reading fails. */
	readActive(): Promise<unknown>;
	/** Drop every cached answer (sign-in, switch, removal, import). */
	clear(): void;
}

export function createProviderAccountsUsage(options: {
	readonly session: AccountUsageSession;
	readonly displayName: string;
	readonly createReader: (auth: AccountTokenSource) => AccountUsageReader;
}): ProviderAccountsUsage {
	const { session, displayName, createReader } = options;
	const readers = new Map<string, AccountUsageReader>();

	const readerFor = (accountId: string): AccountUsageReader => {
		let reader = readers.get(accountId);
		if (reader === undefined) {
			reader = createReader({
				resolve: async () => {
					let accessToken: string | undefined;
					try {
						accessToken = await session.resolveAccountAccessToken(accountId);
					} catch {
						// The refresh error names the provider's endpoint, not an action.
						throw new Error(`${displayName} sign-in for this account could not be refreshed; authorize it again`);
					}
					return accessToken === undefined || accessToken.length === 0 ? undefined : { accessToken };
				},
				invalidate: () => session.invalidateAccountAccessToken(accountId),
			});
			readers.set(accountId, reader);
		}
		return reader;
	};

	/** Forget readers of accounts that were removed. */
	const prune = (ids: readonly { id: string }[]): void => {
		const live = new Set(ids.map((entry) => entry.id));
		for (const id of readers.keys()) if (!live.has(id)) readers.delete(id);
	};

	return {
		async readAll() {
			const ids = await session.accountIds();
			prune(ids);
			const accounts = await Promise.all(
				ids.map(async ({ id, active }): Promise<AccountUsageEntry> => {
					try {
						return { id, active, usage: await readerFor(id).read() };
					} catch (error: unknown) {
						return { id, active, error: safeMessage(error) };
					}
				}),
			);
			const active = accounts.find((entry) => entry.active && entry.usage !== undefined);
			return {
				supported: accounts.some((entry) => entry.usage !== undefined),
				...(active === undefined ? {} : { usage: active.usage }),
				accounts,
			};
		},
		async readActive() {
			const ids = await session.accountIds();
			prune(ids);
			const active = ids.find((entry) => entry.active);
			if (active === undefined) throw new Error(`${displayName} subscription is not connected`);
			return readerFor(active.id).read();
		},
		clear() {
			for (const reader of readers.values()) reader.clear();
		},
	};
}
