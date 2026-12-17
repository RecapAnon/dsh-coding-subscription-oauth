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

export const CLAUDE_USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
/** Beta flag Anthropic requires on every subscription-OAuth request. */
export const CLAUDE_OAUTH_BETA = "oauth-2025-04-20";
export const DEFAULT_CLAUDE_USAGE_TTL_MS = 60_000;
export const DEFAULT_CLAUDE_USAGE_TIMEOUT_MS = 15_000;

const SESSION_WINDOW_SECONDS = 5 * 60 * 60;
const WEEKLY_WINDOW_SECONDS = 7 * 24 * 60 * 60;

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
	resolve(): Promise<{ accessToken: string } | undefined>;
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
	read(options?: { force?: boolean; signal?: AbortSignal }): Promise<ClaudeUsage>;
	clear(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
	return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function percent(value: unknown): number | undefined {
	if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
	return Math.max(0, Math.min(100, value));
}

/** ISO timestamp (or epoch seconds) to epoch seconds. */
function resetSeconds(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
	const text = nonEmptyString(value);
	if (text === undefined) return undefined;
	const millis = Date.parse(text);
	return Number.isFinite(millis) && millis > 0 ? Math.round(millis / 1000) : undefined;
}

function windowOf(used: number, windowSeconds: number | undefined, resetsAt: number | undefined): ClaudeUsageWindow {
	return {
		usedPercent: used,
		remainingPercent: 100 - used,
		...(windowSeconds === undefined ? {} : { windowSeconds }),
		...(resetsAt === undefined ? {} : { resetsAt }),
	};
}

function windowSecondsOfGroup(group: string | undefined, kind: string): number | undefined {
	const key = group ?? kind;
	if (key === "session" || key.startsWith("session")) return SESSION_WINDOW_SECONDS;
	if (key === "weekly" || key.startsWith("weekly")) return WEEKLY_WINDOW_SECONDS;
	return undefined;
}

/** Display name of a scoped meter: the model first, then the surface. */
function scopeName(scope: unknown): string | undefined {
	if (!isRecord(scope)) return undefined;
	for (const key of ["model", "surface"]) {
		const part = scope[key];
		const name = isRecord(part)
			? (nonEmptyString(part["display_name"]) ?? nonEmptyString(part["name"]))
			: nonEmptyString(part);
		if (name !== undefined) return name;
	}
	return undefined;
}

function limitsRows(value: unknown): ClaudeRateLimit[] {
	if (!Array.isArray(value)) return [];
	const rows: ClaudeRateLimit[] = [];
	const seen = new Set<string>();
	for (const entry of value) {
		if (!isRecord(entry)) continue;
		const kind = nonEmptyString(entry["kind"]);
		const used = percent(entry["percent"]) ?? percent(entry["percent_precise"]);
		if (kind === undefined || used === undefined) continue;
		const scopeKey = nonEmptyString(entry["scope_key"]);
		const name = scopeName(entry["scope"]);
		const id = scopeKey === undefined ? kind : `${kind}:${scopeKey}`;
		if (seen.has(id)) continue;
		seen.add(id);
		rows.push({
			id,
			...(name === undefined ? {} : { name }),
			windows: [
				windowOf(used, windowSecondsOfGroup(nonEmptyString(entry["group"]), kind), resetSeconds(entry["resets_at"])),
			],
		});
	}
	return rows;
}

/** Older per-window objects, in display order, with the model a weekly meter is scoped to. */
const LEGACY_WINDOWS: readonly { key: string; seconds: number; name?: string }[] = [
	{ key: "five_hour", seconds: SESSION_WINDOW_SECONDS },
	{ key: "seven_day", seconds: WEEKLY_WINDOW_SECONDS },
	{ key: "seven_day_opus", seconds: WEEKLY_WINDOW_SECONDS, name: "Opus" },
	{ key: "seven_day_sonnet", seconds: WEEKLY_WINDOW_SECONDS, name: "Sonnet" },
];

function legacyRows(payload: Record<string, unknown>): ClaudeRateLimit[] {
	const rows: ClaudeRateLimit[] = [];
	for (const { key, seconds, name } of LEGACY_WINDOWS) {
		const entry = payload[key];
		if (!isRecord(entry)) continue;
		const used = percent(entry["utilization"]);
		if (used === undefined) continue;
		rows.push({
			id: key,
			...(name === undefined ? {} : { name }),
			windows: [windowOf(used, seconds, resetSeconds(entry["resets_at"]))],
		});
	}
	return rows;
}

/** Reduce the opaque usage document to the secret-free quota projection. */
export function normalizeClaudeUsage(payload: unknown, fetchedAt = Date.now()): ClaudeUsage {
	if (!isRecord(payload)) throw new Error("Claude returned a malformed usage response");
	const fromLimits = limitsRows(payload["limits"]);
	const extraUsage = spendOf(payload["spend"]);
	return {
		rateLimits: fromLimits.length > 0 ? fromLimits : legacyRows(payload),
		...(extraUsage === undefined ? {} : { extraUsage }),
		fetchedAt,
	};
}

/** `{ amount_minor, currency, exponent }` to a decimal string, or undefined when malformed. */
function moneyOf(value: unknown): { amount: string; currency: string } | undefined {
	if (!isRecord(value)) return undefined;
	const minor = value["amount_minor"];
	const exponent = value["exponent"];
	const currency = nonEmptyString(value["currency"]);
	if (typeof minor !== "number" || !Number.isSafeInteger(minor) || minor < 0) return undefined;
	if (typeof exponent !== "number" || !Number.isInteger(exponent) || exponent < 0 || exponent > 4) return undefined;
	if (currency === undefined || !/^[A-Z]{3}$/u.test(currency)) return undefined;
	return { amount: (minor / 10 ** exponent).toFixed(exponent), currency };
}

/** Extra usage spending, only while the account has it switched on. */
function spendOf(value: unknown): ClaudeExtraUsage | undefined {
	if (!isRecord(value) || value["enabled"] !== true) return undefined;
	const used = moneyOf(value["used"]);
	if (used === undefined) return undefined;
	const limit = moneyOf(value["limit"]);
	const usedPercent = percent(value["percent"]);
	return {
		used: used.amount,
		...(limit === undefined || limit.currency !== used.currency ? {} : { limit: limit.amount }),
		currency: used.currency,
		...(usedPercent === undefined ? {} : { usedPercent }),
	};
}

export function claudeAuthFromSession(session: {
	resolveAccessToken(): Promise<string | undefined>;
	invalidateAccessToken(): Promise<void>;
}): ClaudeAuthSession {
	return {
		resolve: async () => {
			const accessToken = await session.resolveAccessToken();
			return accessToken === undefined || accessToken.length === 0 ? undefined : { accessToken };
		},
		invalidate: () => session.invalidateAccessToken(),
	};
}

function copyUsage(usage: ClaudeUsage): ClaudeUsage {
	return { ...usage, rateLimits: [...usage.rateLimits] };
}

/** Cached, concurrency-deduplicated Claude Code usage reader. Failures never invent quota numbers. */
export function createClaudeUsageReader(options: ClaudeUsageReaderOptions): ClaudeUsageReader {
	const auth = options.auth;
	const fetchImpl = options.fetchImpl ?? globalThis.fetch;
	const now = options.now ?? Date.now;
	const url = options.url ?? CLAUDE_USAGE_URL;
	const ttlMs = options.ttlMs ?? DEFAULT_CLAUDE_USAGE_TTL_MS;
	const timeoutMs = options.timeoutMs ?? DEFAULT_CLAUDE_USAGE_TIMEOUT_MS;

	let cached: ClaudeUsage | undefined;
	let inFlight: Promise<ClaudeUsage> | undefined;
	let epoch = 0;

	const fetchUsage = async (signal?: AbortSignal, retryOnAuth = true): Promise<ClaudeUsage> => {
		signal?.throwIfAborted();
		const resolution = await auth.resolve();
		if (!resolution?.accessToken) throw new Error("Claude Code subscription is not connected");

		const timeoutSignal = AbortSignal.timeout(timeoutMs);
		const response = await fetchImpl(url, {
			method: "GET",
			headers: {
				Authorization: `Bearer ${resolution.accessToken}`,
				"anthropic-beta": CLAUDE_OAUTH_BETA,
				Accept: "application/json",
			},
			redirect: "error",
			signal: signal === undefined ? timeoutSignal : AbortSignal.any([signal, timeoutSignal]),
		});

		if (response.status === 401 && retryOnAuth) {
			await auth.invalidate();
			return fetchUsage(signal, false);
		}
		if (!response.ok) {
			if (response.status === 401) throw new Error("Claude Code sign-in needs to be renewed");
			if (response.status === 403) throw new Error("Claude did not share quota for this account");
			if (response.status === 429) throw new Error("Claude is limiting quota checks; try again in a minute");
			throw new Error(`Could not read Claude Code subscription usage (HTTP ${String(response.status)})`);
		}
		let payload: unknown;
		try {
			payload = await response.json();
		} catch {
			throw new Error("Claude returned a malformed usage response");
		}
		return normalizeClaudeUsage(payload, now());
	};

	return {
		read({ force = false, signal } = {}) {
			if (!force && cached !== undefined && now() - cached.fetchedAt < ttlMs) {
				return Promise.resolve(copyUsage(cached));
			}
			if (!force && inFlight !== undefined) return inFlight;
			if (force) epoch += 1;
			const started = epoch;
			const current = fetchUsage(signal)
				.then((value) => {
					if (started === epoch) cached = value;
					return value;
				})
				.finally(() => {
					if (inFlight === current) inFlight = undefined;
				});
			inFlight = current;
			return current;
		},
		clear() {
			epoch += 1;
			cached = undefined;
			inFlight = undefined;
		},
	};
}
