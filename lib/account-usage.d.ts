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
/** Token seam every usage reader accepts. */
export interface AccountTokenSource {
    resolve(): Promise<{
        accessToken: string;
    } | undefined>;
    invalidate(): Promise<void>;
}
export interface AccountUsageReader {
    read(options?: {
        force?: boolean;
        signal?: AbortSignal;
    }): Promise<unknown>;
    clear(): void;
}
/** What the plugin needs from an `OAuthProviderSession`. */
export interface AccountUsageSession {
    accountIds(): Promise<readonly {
        id: string;
        active: boolean;
    }[]>;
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
export declare function createProviderAccountsUsage(options: {
    readonly session: AccountUsageSession;
    readonly displayName: string;
    readonly createReader: (auth: AccountTokenSource) => AccountUsageReader;
}): ProviderAccountsUsage;
//# sourceMappingURL=account-usage.d.ts.map