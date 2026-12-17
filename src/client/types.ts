/** Shared client types for the Coding OAuth settings UI. */

import type { GrokBuildSettingsKey } from "./locales.ts";

export type ProviderSlug = "grok" | "codex" | "kimi" | "claude";
export type LoginMethod = "pkce" | "device" | "browser";
export type CatalogSource = "live" | "cache" | "fallback";
export type SourceKind = ProviderSlug;
export type SourceReason = "missing" | "unsafe" | "invalid" | "too_large";
export type SourceConflict =
	| "none"
	| "same_credential"
	| "same_account"
	| "different_account"
	| "unknown_account"
	| "unreadable_destination"
	| "unsafe_destination";
export type SourcePreviewAction = "import" | "reuse" | "overwrite" | "blocked";
export type SourceCommitAction = "imported" | "unchanged" | "overwritten";
export type CapabilityFlagKey =
	| "codexSearch"
	| "kimiSearch"
	| "codexImages"
	| "codexImageEdits"
	| "codexImagesAnyModel"
	| "codexFast"
	| "grokImagineImage"
	| "grokImagineVideo";
export type CapabilityLimitKey = "searchResults" | "imageCount" | "videoArtifactTtlMs";
export type CapabilitySettingKey = CapabilityFlagKey | CapabilityLimitKey;
export type SettingsTabId = "accounts" | "capabilities" | "search" | "about";

/** One selectable DSH web search provider. */
export interface SearchProviderOption {
	/** Provider id written into the profile's `web.searchProvider`, or "" for auto. */
	id: string;
	/** Whether DSH ships this provider rather than the plugin registering it. */
	builtIn: boolean;
	/** Cheap local usability check reported by the web seam. */
	available: boolean;
}

/** Effective search-provider pin plus its candidates. */
export interface SearchProviderView {
	writable: boolean;
	/** Effective id; "" means DSH auto-selects the only usable provider. */
	current: string;
	candidates: SearchProviderOption[];
	unavailableReason?: string;
}

export type GrokStatus =
	| { status: "signed-out"; grokImportAvailable: boolean }
	| { status: "signing-in"; method: "pkce" | "device"; url?: string; userCode?: string; grokImportAvailable: boolean }
	| {
			status: "signed-in";
			models: string[];
			available: string[];
			selected: string[];
			catalogSource: CatalogSource;
			catalogError?: string;
			grokImportAvailable: boolean;
			accounts: readonly AccountSummary[];
			activeAccountId: string;
	  }
	| { status: "error"; message: string; grokImportAvailable: boolean };

export type SubscriptionStatus = {
	provider: Exclude<ProviderSlug, "grok">;
	route: string;
	displayName: string;
	loginMethods: readonly ("browser" | "device")[];
	recommendedLoginMethod: "browser" | "device";
	models: string[];
	available: string[];
	selected: string[];
} & (
	| { status: "signed-out" }
	| { status: "signing-in"; method: "browser" | "device"; url?: string; userCode?: string }
	| { status: "signed-in"; expiresAt?: number; accounts: readonly AccountSummary[]; activeAccountId: string }
	| { status: "error"; message: string }
);

/** Token-free account row from AuthDocument v2 status. */
export interface AccountSummary {
	id: string;
	label?: string;
	expires: number;
	accountId?: string;
}

export type ProviderStatus = (GrokStatus | SubscriptionStatus) & { operationError?: string };

export interface CodingOAuthStatus {
	accessMode: "loopback" | "ssh-tunnel" | "trusted-https-proxy" | "denied";
	uiOwner: "standalone" | "hub";
	compatibility: {
		coreAbi: string;
		dshVersion: string | null;
		status: "healthy" | "degraded" | "incompatible";
		diagnostics: readonly unknown[];
	};
	providers: {
		grok: GrokStatus;
		codex: SubscriptionStatus;
		kimi: SubscriptionStatus;
		claude: SubscriptionStatus;
	};
	antigravity: { installed: boolean; route: "agy"; management: "cli" };
	opencodeGo: {
		active: boolean;
		lastCall: "no-call" | "success" | "failure" | "missing-session";
		pending?: boolean;
		streamStatus?: string;
		configurationConflict?: boolean;
		updatedAt: number | null;
	};
}

export interface LoginChallenge {
	method: LoginMethod;
	url: string;
	userCode?: string;
}

export interface ProviderCardDefinition {
	slug: ProviderSlug;
	route: string;
	titleKey: GrokBuildSettingsKey;
	descriptionKey: GrokBuildSettingsKey;
	methods: readonly LoginMethod[];
	recommended: LoginMethod;
	/** Preferred method when the Settings UI is opened on a remote / non-loopback host. */
	remoteRecommended?: LoginMethod;
}

export interface SourceStatus {
	kind: SourceKind;
	displayPath: string;
	available: boolean;
	expiresAt?: number;
	reason?: SourceReason;
}

export interface SourcePreview {
	previewId: string;
	kind: SourceKind;
	displayPath: string;
	expiresAt?: number;
	ticketExpiresAt?: number;
	conflict?: SourceConflict;
	action?: SourcePreviewAction;
	warnings: string[];
	confirmOverwriteRequired: boolean;
}

export interface CapabilityFlags {
	codexSearch: boolean;
	kimiSearch: boolean;
	codexImages: boolean;
	codexImageEdits: boolean;
	codexImagesAnyModel: boolean;
	codexFast: boolean;
	grokImagineImage: boolean;
	grokImagineVideo: boolean;
}

export interface CapabilitySettingsView extends CapabilityFlags {
	searchResults: number;
	imageCount: number;
	videoArtifactTtlMs: number;
}

export interface CapabilitySnapshot {
	value: CapabilitySettingsView;
	revision: number;
	writable: boolean;
}

export interface UsageWindowView {
	usedPercent?: number;
	remainingPercent?: number;
	windowSeconds?: number;
	resetsAt?: number;
}

export interface UsageLimitView {
	id: string;
	name?: string;
	windows: UsageWindowView[];
}

/** Paid usage beyond the plan limits (Claude extra usage), only while it is turned on. */
export interface UsageExtraView {
	/** Decimal amount spent this period, e.g. `"12.34"`. */
	used: string;
	limit?: string;
	currency: string;
	usedPercent?: number;
}

export interface UsageView {
	rateLimits: UsageLimitView[];
	extraUsage?: UsageExtraView;
	creditsUnlimited?: boolean;
	creditsBalance?: string;
	individualLimit?: string;
	individualUsed?: string;
	individualRemaining?: string;
	individualRemainingPercent?: number;
	individualResetsAt?: number;
	spendControlReached?: boolean;
	resetCredits?: number;
	fetchedAt?: number;
}

/** Subscriptions that report quota. */
export type UsageProviderSlug = "codex" | "kimi" | "claude";

/** One stored account's quota, or why it is missing. */
export interface AccountUsageView {
	id: string;
	active: boolean;
	usage?: UsageView;
	error?: string;
}

/** One provider's share of `GET /oauth/usage`. */
export interface ProviderUsageView {
	supported: boolean;
	/** Active account's quota. */
	usage?: UsageView;
	/** Every stored account, active and inactive, in stored order. */
	accounts: AccountUsageView[];
}

export type SubscriptionUsageView = Partial<Record<UsageProviderSlug, ProviderUsageView>>;

/** What a provider card needs to draw quota on its account rows. */
export interface ProviderQuotaState {
	provider: ProviderUsageView | undefined;
	loading: boolean;
	/** The aggregate request failed; per-account failures live on each account. */
	error: string | undefined;
}

export interface ImagineCredentialView {
	configured: boolean;
	source?: string;
	writable?: boolean;
}

export interface PluginRequestError extends Error {
	status: number;
	code?: string;
}

export interface GrokBuildSettingsInjected {
	t: (key: GrokBuildSettingsKey, params?: Record<string, unknown>) => string;
}

export type GrokBuildSettingsProps = Partial<GrokBuildSettingsInjected> & {
	close?: (() => void) | undefined;
	initialTab?: SettingsTabId;
};
