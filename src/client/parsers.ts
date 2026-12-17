/** Response parsers and small formatting helpers for the settings UI. */

import { isRecord } from "./api.ts";
import {
	HOUR_MS,
	IMAGINE_SOURCE_KEY,
	SOURCE_COMMIT_ACTIONS,
	SOURCE_CONFLICTS,
	SOURCE_DEFAULT_PATH,
	SOURCE_KINDS,
	SOURCE_PREVIEW_ACTIONS,
	SOURCE_REASONS,
} from "./constants.ts";
import type {
	AccountUsageView,
	CapabilitySettingsView,
	CapabilitySnapshot,
	GrokBuildSettingsInjected,
	ImagineCredentialView,
	ProviderStatus,
	SearchProviderOption,
	SearchProviderView,
	SettingsTabId,
	SourceCommitAction,
	SourceConflict,
	SourceKind,
	SourcePreview,
	SourcePreviewAction,
	SourceReason,
	SourceStatus,
	SubscriptionUsageView,
	UsageExtraView,
	UsageLimitView,
	UsageProviderSlug,
	UsageView,
	UsageWindowView,
} from "./types.ts";

export function optionalString(value: unknown): string | undefined {
	return typeof value === "string" && value.length > 0 && value.length < 500 ? value : undefined;
}

export function optionalFiniteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function optionalBoolean(value: unknown): boolean | undefined {
	return typeof value === "boolean" ? value : undefined;
}

export function optionalPercent(value: unknown): number | undefined {
	const numeric = optionalFiniteNumber(value);
	return numeric !== undefined && numeric >= 0 && numeric <= 100 ? numeric : undefined;
}

export function isSourceKind(value: string): value is SourceKind {
	return (SOURCE_KINDS as readonly string[]).includes(value);
}

export function isSourceReason(value: string): value is SourceReason {
	return (SOURCE_REASONS as readonly string[]).includes(value);
}

export function isSourceConflict(value: string): value is SourceConflict {
	return (SOURCE_CONFLICTS as readonly string[]).includes(value);
}

export function isSourcePreviewAction(value: string): value is SourcePreviewAction {
	return (SOURCE_PREVIEW_ACTIONS as readonly string[]).includes(value);
}

export function isSourceCommitAction(value: string): value is SourceCommitAction {
	return (SOURCE_COMMIT_ACTIONS as readonly string[]).includes(value);
}

export function looksSecret(value: string): boolean {
	return /eyJ[A-Za-z0-9_-]+\.|sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+/u.test(value);
}

export function safeDisplayPath(value: unknown, kind: SourceKind): string {
	const text = optionalString(value);
	if (text === undefined || looksSecret(text) || text.length > 180) return SOURCE_DEFAULT_PATH[kind];
	return text;
}

export function safeWarning(value: unknown): string | undefined {
	const text = optionalString(value);
	if (text === undefined || looksSecret(text)) return undefined;
	return text;
}

export function formatEpoch(value: number | undefined): string | undefined {
	if (value === undefined || !Number.isFinite(value) || value <= 0) return undefined;
	const ms = value > 1e12 ? value : value > 1e9 ? value * 1000 : undefined;
	if (ms === undefined) return undefined;
	const formatted = new Date(ms).toLocaleString();
	return formatted.length > 0 ? formatted : undefined;
}

export function parseSource(value: unknown): SourceStatus | undefined {
	if (!isRecord(value) || typeof value["kind"] !== "string" || !isSourceKind(value["kind"])) return undefined;
	const kind = value["kind"];
	const reasonRaw = optionalString(value["reason"]);
	const expiresAt = optionalFiniteNumber(value["expiresAt"]);
	return {
		kind,
		displayPath: safeDisplayPath(value["displayPath"], kind),
		available: value["available"] === true,
		...(expiresAt === undefined ? {} : { expiresAt }),
		...(reasonRaw !== undefined && isSourceReason(reasonRaw) ? { reason: reasonRaw } : {}),
	};
}

export function mergeSources(discovered: readonly SourceStatus[]): SourceStatus[] {
	return SOURCE_KINDS.map((kind) => {
		const found = discovered.find((entry) => entry.kind === kind);
		return found ?? { kind, displayPath: SOURCE_DEFAULT_PATH[kind], available: false, reason: "missing" };
	});
}

export function parseSources(value: unknown): SourceStatus[] {
	const rows = Array.isArray(value)
		? value
		: isRecord(value) && Array.isArray(value["sources"])
			? value["sources"]
			: [];
	return mergeSources(rows.map(parseSource).filter((entry): entry is SourceStatus => entry !== undefined));
}

export function parsePreview(value: unknown): SourcePreview | undefined {
	if (!isRecord(value)) return undefined;
	const previewId = optionalString(value["previewId"]);
	const kindRaw = optionalString(value["kind"]);
	if (previewId === undefined || kindRaw === undefined || !isSourceKind(kindRaw)) return undefined;
	const conflictRaw = optionalString(value["conflict"]);
	const actionRaw = optionalString(value["action"]);
	const expiresAt = optionalFiniteNumber(value["expiresAt"]);
	const ticketExpiresAt = optionalFiniteNumber(value["ticketExpiresAt"]);
	const warnings = Array.isArray(value["warnings"])
		? value["warnings"].map(safeWarning).filter((entry): entry is string => entry !== undefined)
		: [];
	return {
		previewId,
		kind: kindRaw,
		displayPath: safeDisplayPath(value["displayPath"], kindRaw),
		confirmOverwriteRequired: value["confirmOverwriteRequired"] === true,
		warnings,
		...(expiresAt === undefined ? {} : { expiresAt }),
		...(ticketExpiresAt === undefined ? {} : { ticketExpiresAt }),
		...(conflictRaw !== undefined && isSourceConflict(conflictRaw) ? { conflict: conflictRaw } : {}),
		...(actionRaw !== undefined && isSourcePreviewAction(actionRaw) ? { action: actionRaw } : {}),
	};
}

export function parseCommitAction(value: unknown): SourceCommitAction | undefined {
	if (!isRecord(value)) return undefined;
	const action = optionalString(value["action"]);
	return action !== undefined && isSourceCommitAction(action) ? action : undefined;
}

export function boundedInteger(value: unknown, min: number, max: number, fallback: number): number {
	const numeric = optionalFiniteNumber(value);
	return numeric !== undefined && Number.isInteger(numeric) && numeric >= min && numeric <= max ? numeric : fallback;
}

export function emptyCapabilitySettings(): CapabilitySettingsView {
	return {
		codexSearch: false,
		kimiSearch: false,
		codexImages: false,
		codexImageEdits: false,
		codexImagesAnyModel: false,
		codexFast: false,
		grokImagineImage: false,
		grokImagineVideo: false,
		searchResults: 5,
		imageCount: 1,
		videoArtifactTtlMs: 7 * 24 * HOUR_MS,
	};
}

export function parseCapabilitySettings(value: unknown): CapabilitySettingsView {
	const source = isRecord(value) ? value : {};
	return {
		codexSearch: source["codexSearch"] === true,
		kimiSearch: source["kimiSearch"] === true,
		codexImages: source["codexImages"] === true,
		codexImageEdits: source["codexImageEdits"] === true,
		codexImagesAnyModel: source["codexImagesAnyModel"] === true,
		codexFast: source["codexFast"] === true,
		grokImagineImage: source["grokImagineImage"] === true,
		grokImagineVideo: source["grokImagineVideo"] === true,
		searchResults: boundedInteger(source["searchResults"], 1, 20, 5),
		imageCount: boundedInteger(source["imageCount"], 1, 4, 1),
		videoArtifactTtlMs: boundedInteger(source["videoArtifactTtlMs"], HOUR_MS, 7 * 24 * HOUR_MS, 7 * 24 * HOUR_MS),
	};
}

export function parseCapabilities(value: unknown): CapabilitySnapshot | undefined {
	if (!isRecord(value)) return undefined;
	const nested = isRecord(value["value"]) ? value["value"] : value;
	const revision = optionalFiniteNumber(value["revision"]);
	if (revision === undefined && !isRecord(value["value"]) && value["writable"] === undefined) return undefined;
	return {
		value: parseCapabilitySettings(nested),
		revision: revision ?? 0,
		writable: value["writable"] === true,
	};
}

function parseUsageWindow(value: unknown): UsageWindowView | undefined {
	if (!isRecord(value)) return undefined;
	const usedPercent = optionalPercent(value["usedPercent"] ?? value["used_percent"]);
	const remainingPercent = optionalPercent(value["remainingPercent"] ?? value["remaining_percent"]);
	const windowSeconds = optionalFiniteNumber(value["windowSeconds"] ?? value["limit_window_seconds"]);
	const resetsAt = optionalFiniteNumber(value["resetsAt"] ?? value["reset_at"]);
	if (
		usedPercent === undefined &&
		remainingPercent === undefined &&
		windowSeconds === undefined &&
		resetsAt === undefined
	) {
		return undefined;
	}
	return {
		...(usedPercent === undefined ? {} : { usedPercent }),
		...(remainingPercent === undefined ? {} : { remainingPercent }),
		...(windowSeconds !== undefined && windowSeconds > 0 ? { windowSeconds } : {}),
		...(resetsAt === undefined ? {} : { resetsAt }),
	};
}

function parseUsageLimit(value: unknown, fallbackId: string): UsageLimitView | undefined {
	if (!isRecord(value)) return undefined;
	const id = optionalString(value["id"]) ?? optionalString(value["metered_feature"]) ?? fallbackId;
	const name = optionalString(value["name"]) ?? optionalString(value["limit_name"]);
	const nested = isRecord(value["rate_limit"]) ? value["rate_limit"] : value;
	const windows = Array.isArray(value["windows"])
		? value["windows"].map(parseUsageWindow).filter((entry): entry is UsageWindowView => entry !== undefined)
		: [
				parseUsageWindow(nested["primary_window"]),
				parseUsageWindow(nested["secondary_window"]),
				parseUsageWindow(nested),
			].filter((entry): entry is UsageWindowView => entry !== undefined);
	if (windows.length === 0 && name === undefined && optionalString(value["id"]) === undefined) return undefined;
	return { id, windows, ...(name === undefined ? {} : { name }) };
}

export function parseUsage(value: unknown): UsageView | undefined {
	if (!isRecord(value)) return undefined;
	const payload = isRecord(value["usage"]) ? value["usage"] : value;
	const rateLimits: UsageLimitView[] = [];
	const seen = new Set<string>();
	const add = (limit: UsageLimitView | undefined): void => {
		if (limit === undefined || seen.has(limit.id)) return;
		seen.add(limit.id);
		rateLimits.push(limit);
	};
	if (Array.isArray(payload["rateLimits"])) {
		payload["rateLimits"].forEach((entry, index) => add(parseUsageLimit(entry, `limit-${String(index)}`)));
	} else {
		add(parseUsageLimit(payload["rate_limit"], "codex"));
		if (Array.isArray(payload["additional_rate_limits"])) {
			payload["additional_rate_limits"].forEach((entry, index) =>
				add(parseUsageLimit(entry, `extra-${String(index)}`)),
			);
		}
		add(parseUsageLimit(payload["code_review_rate_limit"], "code_review"));
	}
	const credits = isRecord(payload["credits"]) ? payload["credits"] : undefined;
	const spend = isRecord(payload["individualLimit"])
		? payload["individualLimit"]
		: isRecord(payload["spend_control"])
			? isRecord(payload["spend_control"]["individual_limit"])
				? payload["spend_control"]["individual_limit"]
				: payload["spend_control"]
			: undefined;
	const resetRaw = isRecord(payload["resetCredits"])
		? payload["resetCredits"]["availableCount"]
		: isRecord(payload["rate_limit_reset_credits"])
			? payload["rate_limit_reset_credits"]["available_count"]
			: undefined;
	const resetCredits = optionalFiniteNumber(resetRaw);
	const fetchedAt = optionalFiniteNumber(payload["fetchedAt"]);
	const spendControlReached =
		optionalBoolean(payload["spendControlReached"]) ??
		(isRecord(payload["spend_control"]) ? optionalBoolean(payload["spend_control"]["reached"]) : undefined);
	const creditsBalance = credits === undefined ? undefined : optionalString(credits["balance"]);
	const individualLimit = spend === undefined ? undefined : optionalString(spend["limit"]);
	const individualUsed = spend === undefined ? undefined : optionalString(spend["used"]);
	const individualRemaining = spend === undefined ? undefined : optionalString(spend["remaining"]);
	const individualRemainingPercent =
		spend === undefined ? undefined : optionalPercent(spend["remainingPercent"] ?? spend["remaining_percent"]);
	const individualResetsAt =
		spend === undefined ? undefined : optionalFiniteNumber(spend["resetsAt"] ?? spend["reset_at"]);
	const extraUsage = parseExtraUsage(payload["extraUsage"]);
	return {
		rateLimits,
		...(extraUsage === undefined ? {} : { extraUsage }),
		...(credits !== undefined && typeof credits["unlimited"] === "boolean"
			? { creditsUnlimited: credits["unlimited"] }
			: {}),
		...(creditsBalance === undefined ? {} : { creditsBalance }),
		...(individualLimit === undefined ? {} : { individualLimit }),
		...(individualUsed === undefined ? {} : { individualUsed }),
		...(individualRemaining === undefined ? {} : { individualRemaining }),
		...(individualRemainingPercent === undefined ? {} : { individualRemainingPercent }),
		...(individualResetsAt === undefined ? {} : { individualResetsAt }),
		...(spendControlReached === undefined ? {} : { spendControlReached }),
		...(resetCredits !== undefined && resetCredits >= 0 && Number.isSafeInteger(resetCredits) ? { resetCredits } : {}),
		...(fetchedAt === undefined ? {} : { fetchedAt }),
	};
}

const DECIMAL_AMOUNT = /^\d{1,12}(?:\.\d{1,4})?$/u;

/** Claude extra usage (`{ used, limit?, currency, usedPercent? }`); anything malformed is dropped. */
function parseExtraUsage(value: unknown): UsageExtraView | undefined {
	if (!isRecord(value)) return undefined;
	const used = optionalString(value["used"]);
	const currency = optionalString(value["currency"]);
	if (used === undefined || !DECIMAL_AMOUNT.test(used) || currency === undefined || !/^[A-Z]{3}$/u.test(currency)) {
		return undefined;
	}
	const limit = optionalString(value["limit"]);
	const usedPercent = optionalPercent(value["usedPercent"]);
	return {
		used,
		currency,
		...(limit === undefined || !DECIMAL_AMOUNT.test(limit) ? {} : { limit }),
		...(usedPercent === undefined ? {} : { usedPercent }),
	};
}

const USAGE_PROVIDERS: readonly UsageProviderSlug[] = ["codex", "kimi", "claude"];

function parseProviderProjection(slug: UsageProviderSlug, value: unknown): UsageView | undefined {
	if (!isRecord(value)) return undefined;
	return slug === "kimi" ? parseKimiUsageView(value) : parseUsage(value);
}

/**
 * Admit `GET /oauth/usage`: per provider, the active account's quota plus every
 * stored account's quota or error. A share without `accounts` (older server)
 * yields an empty account list rather than guessing which account it belongs to.
 */
export function parseSubscriptionUsage(value: unknown): SubscriptionUsageView {
	const providers = isRecord(value) && isRecord(value["providers"]) ? value["providers"] : {};
	const result: SubscriptionUsageView = {};
	for (const slug of USAGE_PROVIDERS) {
		const share = providers[slug];
		if (!isRecord(share)) continue;
		const accounts: AccountUsageView[] = [];
		if (Array.isArray(share["accounts"])) {
			for (const entry of share["accounts"]) {
				if (!isRecord(entry)) continue;
				const id = optionalString(entry["id"]);
				if (id === undefined) continue;
				const usage = parseProviderProjection(slug, entry["usage"]);
				const error = optionalString(entry["error"]);
				accounts.push({
					id,
					active: entry["active"] === true,
					...(usage === undefined ? {} : { usage }),
					...(error === undefined || looksSecret(error) ? {} : { error }),
				});
			}
		}
		const usage = parseProviderProjection(slug, share["usage"]);
		result[slug] = { supported: share["supported"] === true, ...(usage === undefined ? {} : { usage }), accounts };
	}
	return result;
}

export function parseKimiUsageView(value: unknown): UsageView | undefined {
	if (!isRecord(value)) return undefined;
	const payload = isRecord(value["usage"]) ? value["usage"] : value;
	const rateLimits: UsageLimitView[] = [];
	const rawLimits = Array.isArray(payload["limits"]) ? payload["limits"] : [];
	const rawSummary = isRecord(payload["summary"]) ? payload["summary"] : undefined;
	const allRows = [...rawLimits, ...(rawSummary ? [rawSummary] : [])];
	for (let i = 0; i < allRows.length; i++) {
		const row = allRows[i];
		if (!isRecord(row)) continue;
		const name = typeof row["name"] === "string" ? row["name"] : undefined;
		const remainingPercent = optionalPercent(row["remainingPercent"]);
		const usedPercent = remainingPercent !== undefined ? 100 - remainingPercent : undefined;
		const windowObj = isRecord(row["window"]) ? row["window"] : undefined;
		const duration = typeof windowObj?.["duration"] === "number" ? windowObj["duration"] : undefined;
		const unit = typeof windowObj?.["unit"] === "string" ? windowObj["unit"] : undefined;
		let windowSeconds: number | undefined;
		if (duration && unit) {
			const mult = unit === "minute" ? 60 : unit === "hour" ? 3600 : unit === "day" ? 86400 : 604800;
			windowSeconds = duration * mult;
		}
		const resetStr = typeof row["resetAt"] === "string" ? row["resetAt"] : undefined;
		const resetsAt = resetStr ? Math.round(Date.parse(resetStr) / 1000) : undefined;
		rateLimits.push({
			id: `kimi-${String(i)}`,
			...(name !== undefined ? { name } : {}),
			windows: [
				{
					...(usedPercent !== undefined ? { usedPercent } : {}),
					...(remainingPercent !== undefined ? { remainingPercent } : {}),
					...(windowSeconds !== undefined ? { windowSeconds } : {}),
					...(resetsAt !== undefined && !Number.isNaN(resetsAt) ? { resetsAt } : {}),
				},
			],
		});
	}
	const extra = isRecord(payload["extraUsage"]) ? payload["extraUsage"] : undefined;
	const balanceCents = typeof extra?.["balanceCents"] === "number" ? extra["balanceCents"] : undefined;
	const currency = typeof extra?.["currency"] === "string" ? extra["currency"] : "CNY";
	const creditsBalance = balanceCents !== undefined ? `${(balanceCents / 100).toFixed(2)} ${currency}` : undefined;
	const fetchedAt = optionalFiniteNumber(payload["fetchedAt"]);
	if (rateLimits.length === 0 && creditsBalance === undefined) return undefined;
	return {
		rateLimits,
		...(creditsBalance !== undefined ? { creditsBalance } : {}),
		...(fetchedAt !== undefined ? { fetchedAt } : {}),
	};
}

export function usageHasVisibleFields(usage: UsageView): boolean {
	return (
		usage.rateLimits.some((limit) => limit.windows.length > 0 || limit.name !== undefined) ||
		usage.creditsUnlimited !== undefined ||
		usage.creditsBalance !== undefined ||
		usage.individualLimit !== undefined ||
		usage.individualUsed !== undefined ||
		usage.individualRemaining !== undefined ||
		usage.individualRemainingPercent !== undefined ||
		usage.spendControlReached === true ||
		usage.resetCredits !== undefined
	);
}

/** Admit the search-provider projection; an unreadable payload reads as read-only. */
export function parseSearchProvider(value: unknown): SearchProviderView {
	if (!isRecord(value)) return { writable: false, current: "", candidates: [] };
	const candidates: SearchProviderOption[] = [];
	if (Array.isArray(value["candidates"])) {
		for (const entry of value["candidates"]) {
			if (!isRecord(entry)) continue;
			const id = optionalString(entry["id"]);
			if (id === undefined) continue;
			candidates.push({
				id,
				builtIn: entry["builtIn"] === true,
				available: entry["available"] === true,
			});
		}
	}
	const reason = optionalString(value["unavailableReason"]);
	return {
		writable: value["writable"] === true,
		current: optionalString(value["current"]) ?? "",
		candidates,
		...(reason === undefined ? {} : { unavailableReason: reason }),
	};
}

/**
 * Settings tab named by a `usage-stats:open-settings` request. The renamed "providers"
 * tab and the Gateway tab removed in 0.9.0 are stale names that open the default
 * Accounts tab; any other tab is not ours, so the request is ignored.
 */
export function parseSettingsTabTarget(value: unknown): SettingsTabId | undefined {
	if (value === "providers" || value === "gateway") return "accounts";
	return value === "accounts" || value === "capabilities" || value === "search" ? value : undefined;
}

export function parseImagineCredential(value: unknown): ImagineCredentialView | undefined {
	if (!isRecord(value)) return undefined;
	const configured = optionalBoolean(value["configured"]);
	if (configured === undefined && value["source"] === undefined && value["writable"] === undefined) return undefined;
	const source = optionalString(value["source"]);
	const writable = optionalBoolean(value["writable"]);
	return {
		configured: configured === true,
		...(source === undefined || looksSecret(source) ? {} : { source }),
		...(writable === undefined ? {} : { writable }),
	};
}

export function imagineSourceLabel(source: string | undefined, t: GrokBuildSettingsInjected["t"]): string {
	if (source === undefined) return t("imagineSourceUnknown");
	const mapped = IMAGINE_SOURCE_KEY[source] ?? IMAGINE_SOURCE_KEY[source.toLowerCase()];
	if (mapped !== undefined) return t(mapped);
	if (source.length <= 40 && /^[a-z0-9._-]+$/iu.test(source) && !looksSecret(source)) return source;
	return t("imagineSourceUnknown");
}

export function modelFields(status: ProviderStatus): { available: string[]; selected: string[] } {
	if (status.status !== "signed-in") return { available: [], selected: [] };
	return {
		available: "available" in status ? status.available : [],
		selected: "selected" in status ? status.selected : [],
	};
}
