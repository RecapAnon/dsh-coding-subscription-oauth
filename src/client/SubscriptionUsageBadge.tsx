import * as primitives from "@deepseek-ai/dsh-client-ui-primitives";
import { useDismissOnOutsidePointer } from "@deepseek-ai/dsh-client-ui-primitives";
import { type ComponentType, type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isRecord, jsonRequest } from "./api.ts";
import { CODEX_USAGE_PATH, KIMI_USAGE_PATH, STATUS_PATH, SUBSCRIPTION_USAGE_PATH } from "./constants.ts";
import { hostIcon } from "./host-icons.ts";
import type { GrokBuildSettingsKey } from "./locales.ts";
import { en } from "./locales.ts";
import { parseKimiUsageView, parseSubscriptionUsage, parseUsage } from "./parsers.ts";
import type { ProviderUsageView, UsageProviderSlug, UsageView } from "./types.ts";
import { useUsageBadgeMode } from "./usage-badge-preferences.ts";
import {
	compactUsageSummary,
	resetText,
	type UsageWindowRow,
	usageNotes,
	usageWindowLabel,
	usageWindowRows,
	usedPercentText,
} from "./usage-display.ts";
import { useAnchoredPanelPosition } from "./useAnchoredPanel.ts";

export type IconComponent = ComponentType<{ style?: CSSProperties }>;

const UsageBadgeIcon = hostIcon(primitives, "DataOutline") as unknown as IconComponent;

const USAGE_POLL_INTERVAL_MS = 60_000;
const MODEL_POLL_INTERVAL_MS = 3000;
const PANEL_GAP = 8;
const PANEL_MARGIN = 12;

export interface ModelDirectoriesLike {
	directoryFor(sessionId: string): {
		load(): Promise<{ current: { provider: string; model: string } | null }>;
	};
}

export interface SubscriptionUsageBadgeInjected {
	currentModel: () => Promise<{ provider: string; model: string } | undefined>;
}

export interface SubscriptionUsageBadgeProps {
	readonly currentModel?: SubscriptionUsageBadgeInjected["currentModel"];
	readonly t?: (key: GrokBuildSettingsKey, params?: Record<string, unknown>) => string;
}

/** One stored account in the panel. */
export interface AccountUsageDisplay {
	key: string;
	/** Account id, used to look up its label; absent for an older server's single answer. */
	id?: string | undefined;
	isDefault: boolean;
	usage?: UsageView | undefined;
	windows: UsageWindowRow[];
	error?: string | undefined;
}

export interface ProviderUsageDisplay {
	provider: UsageProviderKey;
	name: string;
	accounts: AccountUsageDisplay[];
}

export type UsageProviderKey = UsageProviderSlug;

const PROVIDER_NAMES: Record<UsageProviderKey, string> = { codex: "Codex", kimi: "Kimi", claude: "Claude" };

/**
 * Map an LLM route or provider id onto the badge's provider key. The model
 * selector's group ids are the plugin's own routes, so this is the bridge
 * between "which model is selected" and "which subscription it spends"; an
 * unknown value is a model outside every supported subscription. Claude maps
 * from this plugin's route only: the bare `anthropic` provider id is also the
 * Anthropic API-key route, which does not spend the subscription.
 */
export function providerKeyOf(provider: string | undefined): UsageProviderKey | undefined {
	if (!provider) return undefined;
	if (provider === "codex" || provider === "codex-oauth" || provider === "openai-codex") return "codex";
	if (provider === "kimi" || provider === "kimi-code-oauth" || provider === "kimi-coding") return "kimi";
	if (provider === "claude" || provider === "claude-code-oauth") return "claude";
	return undefined;
}

/** Same warning (75%) and critical (90%) points as the account-card bars and Claude's own meter. */
export function usageBarColor(percent: number): string {
	if (percent >= 90) return "var(--dsw-alias-state-error-primary)";
	if (percent >= 75) return "var(--dsw-alias-state-warn-label)";
	return "var(--dsw-alias-state-success-primary)";
}

type ModelSelection = { provider: string; model: string };

export function createCurrentModelReader(
	models: () => ModelDirectoriesLike | undefined,
	sessionId: string,
): SubscriptionUsageBadgeInjected["currentModel"] {
	return async () => {
		const directories = models();
		if (directories === undefined) return undefined;
		const { current } = await directories.directoryFor(sessionId).load();
		return current ?? undefined;
	};
}

function fallbackTranslate(key: GrokBuildSettingsKey, params?: Record<string, unknown>): string {
	const template = en[key] ?? "";
	return template.replace(/\{(\w+)\}/gu, (_, name: string) => String(params?.[name] ?? ""));
}

type Translate = (key: GrokBuildSettingsKey, params?: Record<string, unknown>) => string;

function statsScopeOf(seat: HTMLElement): HTMLElement | null {
	let node: HTMLElement | null = seat.parentElement;
	for (let depth = 0; node !== null && depth < 4; depth++) {
		if (node.querySelector("[data-composer-stats]") !== null) return node;
		node = node.parentElement;
	}
	return seat.parentElement;
}

/**
 * Every stored account of one provider. The aggregate route lists them all; a
 * share without `accounts` (older server) or a per-provider fallback answer
 * becomes one default account.
 */
function accountsOf(share: ProviderUsageView | undefined, fallback: UsageView | undefined): AccountUsageDisplay[] {
	if (share !== undefined && share.accounts.length > 0) {
		return share.accounts.map((entry) => ({
			key: entry.id,
			id: entry.id,
			isDefault: entry.active,
			usage: entry.usage,
			windows: usageWindowRows(entry.usage),
			error: entry.error,
		}));
	}
	const usage = share?.usage ?? fallback;
	return usage === undefined ? [] : [{ key: "default", isDefault: true, usage, windows: usageWindowRows(usage) }];
}

/** Account labels from the status route: `providers[slug].accounts[].label`. */
function parseAccountLabels(value: unknown): Map<string, string> {
	const labels = new Map<string, string>();
	const providers = isRecord(value) && isRecord(value["providers"]) ? value["providers"] : {};
	for (const slug of Object.keys(PROVIDER_NAMES)) {
		const provider = providers[slug];
		if (!isRecord(provider) || !Array.isArray(provider["accounts"])) continue;
		for (const account of provider["accounts"]) {
			if (!isRecord(account) || typeof account["id"] !== "string") continue;
			const label = account["label"];
			if (typeof label === "string" && label.length > 0) labels.set(`${slug}:${account["id"]}`, label);
		}
	}
	return labels;
}

export function SubscriptionUsageBadge({ currentModel, t }: SubscriptionUsageBadgeProps) {
	const translate: Translate = t ?? fallbackTranslate;
	const [displays, setDisplays] = useState<ProviderUsageDisplay[]>([]);
	const [labels, setLabels] = useState<Map<string, string>>(() => new Map());
	const [selection, setSelection] = useState<ModelSelection | undefined>(undefined);
	const displayMode = useUsageBadgeMode();
	const [open, setOpen] = useState(false);
	const [hover, setHover] = useState(false);
	const inflightRef = useRef(false);
	const mountedRef = useRef(true);
	const rootRef = useRef<HTMLSpanElement | null>(null);
	const panelRef = useRef<HTMLDivElement | null>(null);
	const seatRef = useRef<HTMLSpanElement | null>(null);
	/** Last selection already in state; guards against duplicate reader answers. */
	const selectedRef = useRef<ModelSelection | undefined>(undefined);

	const refresh = useCallback(async (): Promise<void> => {
		if (inflightRef.current) return;
		inflightRef.current = true;
		try {
			const raw = await jsonRequest<unknown>(SUBSCRIPTION_USAGE_PATH).catch(() => undefined);
			if (!mountedRef.current) return;
			const shares = parseSubscriptionUsage(raw);

			// When the aggregate answers for a provider it is authoritative (a
			// `supported: false` share means the server had no usable quota). The
			// per-provider routes stay a fallback for older plugin builds whose
			// aggregate omits Codex or Kimi; every build that knows Claude quota
			// also answers it in the aggregate.
			const codexFallback =
				shares.codex === undefined
					? parseUsage(await jsonRequest<unknown>(CODEX_USAGE_PATH).catch(() => undefined))
					: undefined;
			const kimiFallback =
				shares.kimi === undefined
					? parseKimiUsageView(await jsonRequest<unknown>(KIMI_USAGE_PATH).catch(() => undefined))
					: undefined;
			if (!mountedRef.current) return;

			const next: ProviderUsageDisplay[] = [];
			for (const [provider, fallback] of [
				["codex", codexFallback],
				["kimi", kimiFallback],
				["claude", undefined],
			] as const) {
				const accounts = accountsOf(shares[provider], fallback);
				if (accounts.some((account) => account.windows.length > 0)) {
					next.push({ provider, name: PROVIDER_NAMES[provider], accounts });
				}
			}
			setDisplays(next);
		} catch {
			// Failed poll must not crash badge
		} finally {
			inflightRef.current = false;
		}
	}, []);

	/** Account names are only needed in the open panel, so they load with it. */
	const refreshLabels = useCallback(async (): Promise<void> => {
		const status = await jsonRequest<unknown>(STATUS_PATH).catch(() => undefined);
		if (mountedRef.current && status !== undefined) setLabels(parseAccountLabels(status));
	}, []);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	useEffect(() => {
		if (displayMode === "hidden") return;
		void refresh();
		const timer = setInterval(() => {
			void refresh();
		}, USAGE_POLL_INTERVAL_MS);
		return () => clearInterval(timer);
	}, [refresh, displayMode]);

	useEffect(() => {
		if (currentModel === undefined) return;
		let cancelled = false;
		let inflight = false;
		const reload = (): void => {
			if (inflight) return;
			inflight = true;
			void currentModel()
				.then(
					(model) => {
						if (cancelled) return;
						// The reader answers with a fresh object on every poll, and a
						// repeated selection is not a state change.
						const seen = selectedRef.current;
						if (seen?.provider === model?.provider && seen?.model === model?.model) return;
						selectedRef.current = model;
						setSelection(model);
					},
					() => {},
				)
				.finally(() => {
					inflight = false;
				});
		};
		reload();
		const timer = setInterval(reload, MODEL_POLL_INTERVAL_MS);
		return () => {
			cancelled = true;
			clearInterval(timer);
		};
	}, [currentModel]);

	// DSH 0.3 primitives have no anchoring hook; calling the missing export crashed
	// the badge on its first render, which retired it from the composer dock.
	const pos = useAnchoredPanelPosition({ open, anchorRef: rootRef, panelRef, gap: PANEL_GAP, margin: PANEL_MARGIN });
	useDismissOnOutsidePointer(rootRef, open, setOpen, panelRef);

	useEffect(() => {
		if (!open) return;
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key === "Escape") setOpen(false);
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [open]);

	const [statsRow, setStatsRow] = useState<HTMLElement | null>(null);
	useEffect(() => {
		const seat = seatRef.current;
		if (seat === null) return;
		const scope = statsScopeOf(seat);
		if (scope === null) return;
		const find = (): HTMLElement | null => scope.querySelector<HTMLElement>("[data-composer-stats]");
		setStatsRow(find());
		const observer = new MutationObserver(() => {
			setStatsRow(find());
		});
		observer.observe(scope, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		if (displayMode === "hidden") setOpen(false);
	}, [displayMode]);

	const seat = <span ref={seatRef} style={styles.seat} aria-hidden />;
	if (displayMode === "hidden" || displays.length === 0) return seat;

	// Only the subscription behind the selected model: an unresolved selection,
	// a model outside every supported subscription, or a provider that reports
	// no usage each render nothing rather than some other provider's quota.
	const targetKey = providerKeyOf(selection?.provider);
	if (targetKey === undefined) return seat;
	const activeDisplay = displays.find((disp) => disp.provider === targetKey);
	if (activeDisplay === undefined) return seat;

	// The pill names each number for the default account ("Claude 5h 12% · Wk 79%");
	// reset countdowns live in the panel.
	const defaultAccount = activeDisplay.accounts.find((account) => account.isDefault);
	const summary = compactUsageSummary(defaultAccount?.usage, translate);
	const label = summary === undefined ? activeDisplay.name : `${activeDisplay.name} ${summary}`;
	const title = translate("usageBadgeTitle");

	const toggle = (): void => {
		const next = !open;
		setOpen(next);
		if (next) {
			void refresh();
			void refreshLabels();
		}
	};

	const accountName = (provider: UsageProviderKey, account: AccountUsageDisplay, index: number): string =>
		(account.id === undefined ? undefined : labels.get(`${provider}:${account.id}`)) ??
		translate("usageAccountFallback", { index: index + 1 });

	const orderedDisplays = [activeDisplay, ...displays.filter((disp) => disp !== activeDisplay)];
	const now = Date.now();

	const pill = (
		<span ref={rootRef} style={styles.anchor}>
			<button
				type="button"
				style={{ ...styles.pill, ...(hover || open ? styles.pillActive : {}) }}
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-label={`${title} · ${label}`}
				title={title}
				onMouseEnter={() => setHover(true)}
				onMouseLeave={() => setHover(false)}
				onClick={toggle}
			>
				<UsageBadgeIcon />
				<span style={styles.label}>{label}</span>
			</button>
			{open &&
				createPortal(
					<div ref={panelRef} role="dialog" aria-label={title} style={{ ...styles.panel, ...(pos ?? MEASURE_STYLE) }}>
						<div style={styles.title}>
							<span style={styles.titleLabel}>
								<UsageBadgeIcon />
								{title}
							</span>
						</div>
						<div style={styles.titleRule} aria-hidden />
						{orderedDisplays.map((disp, index) => (
							<section key={disp.provider} style={index === 0 ? undefined : styles.section}>
								<div style={styles.providerRow}>
									<span style={styles.providerName}>
										{disp.name}
										{disp === activeDisplay ? (
											<span style={styles.currentTag}>{translate("usageBadgeCurrent")}</span>
										) : null}
									</span>
								</div>
								{disp.accounts.map((account, accountIndex) => {
									const name = accountName(disp.provider, account, accountIndex);
									const notes = account.usage === undefined ? [] : usageNotes(account.usage, translate);
									return (
										<div key={account.key} style={styles.accountBlock} data-usage-account={account.id ?? account.key}>
											<div style={styles.accountRow}>
												<span style={styles.accountName}>{name}</span>
												{account.isDefault ? <span style={styles.currentTag}>{translate("accountActive")}</span> : null}
											</div>
											<dl style={styles.details}>
												{account.windows.map((row) => {
													const window = usageWindowLabel(row, translate);
													const reset = resetText(row.resetsAt, translate, now);
													return (
														<div key={row.key} style={styles.windowItem}>
															<dt style={styles.dt}>{window}</dt>
															<dd style={styles.dd}>{usedPercentText(row, translate)}</dd>
															<div
																style={styles.bar}
																role="progressbar"
																aria-label={translate("usageProgressLabel", {
																	account: `${disp.name} ${name}`,
																	window,
																	value: row.usedPercent,
																})}
																aria-valuenow={row.usedPercent}
																aria-valuemin={0}
																aria-valuemax={100}
															>
																<div
																	style={{
																		...styles.barFill,
																		width: `${String(row.usedPercent)}%`,
																		background: usageBarColor(row.usedPercent),
																	}}
																/>
															</div>
															{reset === undefined ? null : (
																<span style={styles.reset} title={reset.title}>
																	{reset.text}
																</span>
															)}
														</div>
													);
												})}
											</dl>
											{notes.map((note) => (
												<div key={note} style={styles.note}>
													{note}
												</div>
											))}
											{account.error === undefined ? null : <div style={styles.error}>{account.error}</div>}
										</div>
									);
								})}
							</section>
						))}
					</div>,
					document.body,
				)}
		</span>
	);

	return (
		<>
			{seat}
			{statsRow?.isConnected ? createPortal(pill, statsRow) : pill}
		</>
	);
}

const MEASURE_STYLE: CSSProperties = { visibility: "hidden", left: 0, top: 0 };

/**
 * Inline style map that also accepts CSS custom properties: the panel rebinds
 * `--dsw-elevation-stroke-color`, which React's `CSSProperties` does not name.
 */
type StyleMap = Record<string, CSSProperties & Record<`--${string}`, string>>;

const styles: StyleMap = {
	seat: { display: "none" },
	anchor: { minWidth: 0, maxWidth: "100%", display: "inline-flex" },
	pill: {
		boxSizing: "border-box",
		maxWidth: "100%",
		color: "var(--dsw-alias-label-tertiary)",
		font: "inherit",
		fontSize: "var(--dsh-content-font-size-secondary, 13px)",
		fontVariantNumeric: "tabular-nums",
		lineHeight: "20px",
		whiteSpace: "nowrap",
		background: "transparent",
		border: "none",
		borderRadius: 24,
		alignItems: "center",
		gap: 6,
		padding: "1px 8px",
		display: "inline-flex",
		cursor: "pointer",
	},
	pillActive: {
		background: "var(--dsw-alias-interactive-bg-hover)",
		color: "var(--dsw-alias-label-secondary)",
	},
	label: { textOverflow: "ellipsis", minWidth: 0, overflow: "hidden" },
	// The DSH stat-dialog skin (ui-chat stat-dialog.module.css): menu surface,
	// `--dsw-menu-backdrop-filter` transparency/blur, and the elevation-prominent
	// stroke triple. Without the backdrop filter the semi-transparent menu fill
	// lets the composer (model selector, submit button) read through the panel.
	panel: {
		position: "fixed",
		zIndex: 1100,
		boxSizing: "border-box",
		background: "var(--dsw-specific-menu)",
		backdropFilter: "var(--dsw-menu-backdrop-filter)",
		// Rebound stroke color: the elevation shadow substitutes it at this element.
		"--dsw-elevation-stroke-color": "var(--dsw-alias-border-l1)",
		width: "max-content",
		minWidth: "min(300px, 100vw - 24px)",
		maxWidth: "min(440px, 100vw - 24px)",
		maxHeight: "min(560px, 100dvh - 24px)",
		overflowY: "auto",
		overscrollBehavior: "contain",
		boxShadow: "var(--dsw-elevation-prominent)",
		color: "var(--dsw-alias-label-secondary)",
		cursor: "default",
		border: 0,
		borderRadius: "var(--dsw-radius-lg, 16px)",
		padding: 16,
		fontSize: 12,
		lineHeight: "18px",
	},
	title: {
		color: "var(--dsw-alias-label-primary)",
		display: "flex",
		justifyContent: "space-between",
		gap: 16,
		marginBottom: 8,
		fontWeight: 500,
	},
	titleLabel: { alignItems: "center", gap: 6, minWidth: 0, display: "inline-flex" },
	titleRule: { borderTop: "0.5px solid var(--dsw-alias-border-l2)", marginBottom: 10 },
	// One rule per provider section, identical to the title rule under a heading.
	section: { marginTop: 12, paddingTop: 10, borderTop: "0.5px solid var(--dsw-alias-border-l2)" },
	providerRow: {
		display: "flex",
		justifyContent: "space-between",
		alignItems: "baseline",
		gap: 16,
		marginBottom: 6,
	},
	providerName: {
		color: "var(--dsw-alias-label-primary)",
		fontWeight: 500,
		display: "inline-flex",
		alignItems: "center",
		gap: 6,
	},
	currentTag: {
		fontSize: 10,
		lineHeight: "14px",
		fontWeight: 400,
		padding: "0 5px",
		borderRadius: "var(--dsw-radius-sm, 8px)",
		color: "var(--dsw-alias-label-secondary)",
		background: "var(--dsw-alias-interactive-bg-hover)",
	},
	accountBlock: { marginTop: 8 },
	accountRow: { display: "flex", alignItems: "center", gap: 6, marginBottom: 6 },
	accountName: { color: "var(--dsw-alias-label-secondary)", minWidth: 0, overflowWrap: "anywhere" },
	details: { margin: 0, padding: 0 },
	windowItem: {
		color: "var(--dsw-alias-label-tertiary)",
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) max-content",
		gap: "4px 16px",
		marginBottom: 8,
	},
	dt: { minWidth: 0, margin: 0, overflowWrap: "anywhere" },
	dd: {
		minWidth: 0,
		margin: 0,
		color: "var(--dsw-alias-label-secondary)",
		fontVariantNumeric: "tabular-nums",
		textAlign: "right",
	},
	reset: { gridColumn: "1 / -1", color: "var(--dsw-alias-label-tertiary)", fontSize: 11 },
	note: { marginTop: 2, fontSize: 11, color: "var(--dsw-alias-label-tertiary)" },
	error: { marginTop: 2, fontSize: 11, color: "var(--dsw-alias-state-error-primary)" },
	bar: {
		gridColumn: "1 / -1",
		height: 4,
		borderRadius: 2,
		overflow: "hidden",
		background: "var(--dsw-alias-border-l2)",
		marginBottom: 2,
	},
	barFill: { height: "100%", borderRadius: 2 },
};
