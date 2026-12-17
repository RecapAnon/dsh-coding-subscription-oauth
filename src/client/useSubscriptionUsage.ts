/** Quota of every stored Codex, Kimi Code and Claude Code account for the Accounts tab. */

import { useEffect, useRef, useState } from "react";
import { jsonRequest } from "./api.ts";
import { SUBSCRIPTION_USAGE_PATH } from "./constants.ts";
import { parseSubscriptionUsage } from "./parsers.ts";
import type { CodingOAuthStatus, ProviderQuotaState, SubscriptionUsageView, UsageProviderSlug } from "./types.ts";

export const USAGE_PROVIDER_SLUGS: readonly UsageProviderSlug[] = ["codex", "kimi", "claude"];

export interface SubscriptionUsageState {
	readonly data: SubscriptionUsageView | undefined;
	readonly loading: boolean;
	/** The aggregate request failed; per-account failures are inside `data`. */
	readonly error: string | undefined;
}

const IDLE: SubscriptionUsageState = Object.freeze({ data: undefined, loading: false, error: undefined });

/**
 * Identity of the stored accounts behind the quota: every signed-in provider's
 * account ids and its active account. Adding, removing or switching an account
 * changes it; renaming one does not.
 */
export function subscriptionUsageKey(status: CodingOAuthStatus | undefined): string {
	return USAGE_PROVIDER_SLUGS.map((slug) => {
		const provider = status?.providers[slug];
		if (provider?.status !== "signed-in") return `${slug}:`;
		return `${slug}:${provider.activeAccountId}:${provider.accounts.map((account) => account.id).join(",")}`;
	}).join("|");
}

/** True when at least one quota-reporting subscription is signed in. */
export function anyUsageProviderSignedIn(status: CodingOAuthStatus | undefined): boolean {
	return USAGE_PROVIDER_SLUGS.some((slug) => status?.providers[slug].status === "signed-in");
}

/**
 * Load `GET /oauth/usage` (one request for every account of every provider)
 * while `enabled`, and again whenever `accountsKey` changes. The previous
 * answer stays on screen while reloading, since it is keyed by account id and
 * still describes those accounts; an answer that arrives after a newer request
 * started, or after loading was disabled, is dropped.
 */
export function useSubscriptionUsage(
	enabled: boolean,
	accountsKey: string,
	unavailableMessage: string,
): SubscriptionUsageState {
	const [state, setState] = useState<SubscriptionUsageState>(IDLE);
	const generation = useRef(0);
	const messageRef = useRef(unavailableMessage);
	messageRef.current = unavailableMessage;

	// biome-ignore lint/correctness/useExhaustiveDependencies: accountsKey is the reload trigger; the server answers for the current accounts.
	useEffect(() => {
		generation.current += 1;
		const current = generation.current;
		if (!enabled) {
			setState(IDLE);
			return;
		}
		setState((previous) => ({ data: previous.data, loading: true, error: undefined }));
		void jsonRequest<unknown>(SUBSCRIPTION_USAGE_PATH).then(
			(value) => {
				if (generation.current !== current) return;
				setState({ data: parseSubscriptionUsage(value), loading: false, error: undefined });
			},
			(error: unknown) => {
				if (generation.current !== current) return;
				setState({
					data: undefined,
					loading: false,
					error: error instanceof Error ? error.message : messageRef.current,
				});
			},
		);
		return () => {
			generation.current += 1;
		};
	}, [enabled, accountsKey]);

	return state;
}

/** One provider card's slice of the aggregate state. */
export function providerQuota(state: SubscriptionUsageState, slug: UsageProviderSlug): ProviderQuotaState {
	return { provider: state.data?.[slug], loading: state.loading, error: state.error };
}
