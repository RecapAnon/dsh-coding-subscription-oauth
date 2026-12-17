/**
 * Quota wording shared by the account cards and the status-bar pill, so both
 * name every number the same way ("5-hour limit", "Weekly limit · Fable",
 * "12% used", "Resets in 2h 14m").
 */

import type { GrokBuildSettingsKey } from "./locales.ts";
import type { UsageExtraView, UsageView } from "./types.ts";

export type Translate = (key: GrokBuildSettingsKey, params?: Record<string, unknown>) => string;

export type UsageWindowKind = "session" | "weekly" | "other";

/** One quota window, ready to label. */
export interface UsageWindowRow {
	readonly key: string;
	readonly kind: UsageWindowKind;
	/** Model or feature a meter is scoped to; absent for the plan-wide meter. */
	readonly scope?: string;
	/** Whole percent used, 0–100. */
	readonly usedPercent: number;
	/** Reset time in epoch seconds. */
	readonly resetsAt?: number;
}

const SESSION_MAX_SECONDS = 5 * 60 * 60;
const WEEKLY_MIN_SECONDS = 7 * 24 * 60 * 60;

export function usageWindowKind(windowSeconds: number | undefined): UsageWindowKind {
	if (windowSeconds !== undefined && windowSeconds > 0 && windowSeconds <= SESSION_MAX_SECONDS) return "session";
	if (windowSeconds !== undefined && windowSeconds >= WEEKLY_MIN_SECONDS) return "weekly";
	return "other";
}

/** Locale key of a window's full label. */
export function usageWindowLabelKey(windowSeconds: number | undefined): GrokBuildSettingsKey {
	const kind = usageWindowKind(windowSeconds);
	return kind === "session" ? "usageLimitSession" : kind === "weekly" ? "usageLimitWeekly" : "usageRateLimit";
}

/**
 * Flatten a quota projection into labelled windows. The Codex projection names
 * its plan-wide limit "Codex", which only repeats the provider, so that name is
 * not shown as a scope.
 */
export function usageWindowRows(usage: UsageView | undefined): UsageWindowRow[] {
	if (usage === undefined) return [];
	const rows: UsageWindowRow[] = [];
	for (const limit of usage.rateLimits) {
		const scope = limit.id === "codex" ? undefined : limit.name;
		limit.windows.forEach((window, index) => {
			const used =
				window.usedPercent ?? (window.remainingPercent === undefined ? undefined : 100 - window.remainingPercent);
			if (used === undefined) return;
			rows.push({
				key: `${limit.id}-${String(index)}`,
				kind: usageWindowKind(window.windowSeconds),
				...(scope === undefined ? {} : { scope }),
				usedPercent: Math.round(Math.max(0, Math.min(100, used))),
				...(window.resetsAt === undefined ? {} : { resetsAt: window.resetsAt }),
			});
		});
	}
	return rows;
}

export function usageWindowLabel(row: UsageWindowRow, t: Translate): string {
	const base =
		row.kind === "session"
			? t("usageLimitSession")
			: row.kind === "weekly"
				? t("usageLimitWeekly")
				: t("usageRateLimit");
	return row.scope === undefined ? base : `${base} · ${row.scope}`;
}

function shortLabel(row: UsageWindowRow, t: Translate): string {
	if (row.kind === "session") return t("usageShortSession");
	if (row.kind === "weekly") return row.scope === undefined ? t("usageShortWeekly") : row.scope;
	return row.scope ?? t("usageShortOther");
}

/**
 * Short form naming each number, e.g. "5h 12% · Wk 79%": the plan-wide 5-hour
 * and weekly windows when present, otherwise the first two windows.
 */
export function compactUsageSummary(usage: UsageView | undefined, t: Translate): string | undefined {
	const rows = usageWindowRows(usage);
	if (rows.length === 0) return undefined;
	const planWide = rows.filter((row) => row.scope === undefined);
	const session = planWide.find((row) => row.kind === "session");
	const weekly = planWide.find((row) => row.kind === "weekly");
	const picked = session !== undefined || weekly !== undefined ? [session, weekly] : rows.slice(0, 2);
	return picked
		.filter((row): row is UsageWindowRow => row !== undefined)
		.map((row) => `${shortLabel(row, t)} ${String(row.usedPercent)}%`)
		.join(" · ");
}

export function usedPercentText(row: UsageWindowRow, t: Translate): string {
	return t("usagePercentUsed", { value: row.usedPercent });
}

/** "2h 14m", "5d 17h", or "3m" until `resetsAt` (epoch seconds). */
export function formatTimeUntil(resetsAt: number, t: Translate, now = Date.now()): string {
	const minutes = Math.max(1, Math.ceil((resetsAt * 1000 - now) / 60_000));
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);
	if (days > 0) return t("usageDurationDays", { days, hours: hours % 24 });
	if (hours > 0) return t("usageDurationHours", { hours, minutes: minutes % 60 });
	return t("usageDurationMinutes", { minutes });
}

/** Relative reset line plus the absolute local time for a tooltip. */
export function resetText(
	resetsAt: number | undefined,
	t: Translate,
	now = Date.now(),
): { text: string; title: string } | undefined {
	if (resetsAt === undefined || !Number.isFinite(resetsAt) || resetsAt <= 0) return undefined;
	return {
		text: t("usageResetsIn", { time: formatTimeUntil(resetsAt, t, now) }),
		title: new Date(resetsAt * 1000).toLocaleString(),
	};
}

/**
 * One-line facts beside the windows: Claude extra usage, Codex credits and
 * spend control, the Kimi booster balance. Each appears only when reported.
 */
export function usageNotes(usage: UsageView, t: Translate): string[] {
	return [
		extraUsageText(usage.extraUsage, t),
		usage.creditsUnlimited === true ? t("usageCreditsUnlimited") : undefined,
		usage.creditsBalance === undefined ? undefined : t("usageBalance", { value: usage.creditsBalance }),
		usage.spendControlReached === true ? t("usageSpendControlReached") : undefined,
		usage.resetCredits === undefined ? undefined : t("usageResetCredits", { value: usage.resetCredits }),
	].filter((note): note is string => note !== undefined);
}

export function extraUsageText(extra: UsageExtraView | undefined, t: Translate): string | undefined {
	if (extra === undefined) return undefined;
	return extra.limit === undefined
		? t("usageExtraNoLimit", { used: extra.used, currency: extra.currency })
		: t("usageExtra", { used: extra.used, limit: extra.limit, currency: extra.currency });
}
