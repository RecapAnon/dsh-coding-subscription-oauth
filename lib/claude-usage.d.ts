/**
 * Claude Code subscription quota reader (`GET https://api.anthropic.com/api/oauth/usage`).
 *
 * This is the endpoint Claude Code's own `/usage` view reads with the
 * subscription OAuth token. It is not part of Anthropic's public API, so the
 * parser accepts the two shapes seen so far and skips anything it does not
 * recognise instead of inventing numbers:
 *
 * - `limits[]`: one row per meter (`kind`, `group`, `percent`, `resets_at`,
 *   optional per-model `scope`), the source the Claude apps render.
 * - `five_hour` / `seven_day` / `seven_day_<model>`: older per-window objects
 *   with `utilization` and `resets_at`, used when `limits[]` is absent.
 *
 * The result has the same camelCase `rateLimits[].windows[]` shape as the
 * Codex projection, so the existing client parser and quota views render it.
 * No token, account identifier, or raw vendor body leaves this module.
 *
 * Cache semantics match the Kimi and Codex readers:
 * - A successful `read()` is kept until `ttlMs` elapses.
 * - Concurrent non-force `read()` calls share one in-flight GET.
 * - `read({ force: true })` starts a new GET whose result wins.
 * - `clear()` drops the cache and detaches any in-flight GET.
 * - A 401 invalidates the stored token and retries once with a fresh one.
 *
 * @module dsh-coding-subscription-oauth/claude-usage
 */
export declare const CLAUDE_USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
/** Beta flag Anthropic requires on every subscription-OAuth request. */
export declare const CLAUDE_OAUTH_BETA = "oauth-2025-04-20";
export declare const DEFAULT_CLAUDE_USAGE_TTL_MS = 60000;
export declare const DEFAULT_CLAUDE_USAGE_TIMEOUT_MS = 15000;
export interface ClaudeUsageWindow {
    readonly usedPercent: number;
    readonly remainingPercent: number;
    readonly windowSeconds?: number;
    /** Reset time in epoch seconds, like the Codex projection. */
    readonly resetsAt?: number;
}
export interface ClaudeRateLimit {
    readonly id: string;
    /** Only set for a meter scoped to one model or surface (e.g. a weekly per-model limit). */
    readonly name?: string;
    readonly windows: readonly ClaudeUsageWindow[];
}
export interface ClaudeUsage {
    readonly rateLimits: readonly ClaudeRateLimit[];
    /** Paid extra usage beyond the plan limits; only present while it is turned on. */
    readonly extraUsage?: ClaudeExtraUsage;
    readonly fetchedAt: number;
}
export interface ClaudeExtraUsage {
    /** Decimal amount spent this period, e.g. `"12.34"`. */
    readonly used: string;
    /** Decimal spending cap, when one is set. */
    readonly limit?: string;
    readonly currency: string;
    readonly usedPercent?: number;
}
export interface ClaudeAuthSession {
    resolve(): Promise<{
        accessToken: string;
    } | undefined>;
    invalidate(): Promise<void>;
}
export interface ClaudeUsageReaderOptions {
    readonly auth: ClaudeAuthSession;
    readonly fetchImpl?: typeof fetch | undefined;
    readonly now?: (() => number) | undefined;
    readonly url?: string | undefined;
    readonly ttlMs?: number | undefined;
    readonly timeoutMs?: number | undefined;
}
export interface ClaudeUsageReader {
    read(options?: {
        force?: boolean;
        signal?: AbortSignal;
    }): Promise<ClaudeUsage>;
    clear(): void;
}
/** Reduce the opaque usage document to the secret-free quota projection. */
export declare function normalizeClaudeUsage(payload: unknown, fetchedAt?: number): ClaudeUsage;
export declare function claudeAuthFromSession(session: {
    resolveAccessToken(): Promise<string | undefined>;
    invalidateAccessToken(): Promise<void>;
}): ClaudeAuthSession;
/** Cached, concurrency-deduplicated Claude Code usage reader. Failures never invent quota numbers. */
export declare function createClaudeUsageReader(options: ClaudeUsageReaderOptions): ClaudeUsageReader;
//# sourceMappingURL=claude-usage.d.ts.map