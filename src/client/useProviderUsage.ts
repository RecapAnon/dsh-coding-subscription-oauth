/** Quota loading for one subscription's account card (Codex, Kimi, Claude). */

import { useEffect, useRef, useState } from "react";
import { jsonRequest } from "./api.ts";
import type { UsageView } from "./types.ts";

/** Subscriptions whose account card can show quota. */
export type UsageProviderSlug = "codex" | "kimi" | "claude";

export interface ProviderUsageState {
	/** Whether the card shows its quota section at all. */
	readonly show: boolean;
	readonly usage: UsageView | undefined;
	readonly error: string | undefined;
	readonly loading: boolean;
}

export const HIDDEN_PROVIDER_USAGE: ProviderUsageState = Object.freeze({
	show: false,
	usage: undefined,
	error: undefined,
	loading: false,
});

/**
 * Load one provider's quota while `enabled`, and again whenever the active
 * account changes: the server re-reads quota for the new active account, so a
 * card that kept the old answer would show the previous account's numbers. A
 * response that arrives after a newer request started (or after the card was
 * disabled) is dropped instead of overwriting the newer state.
 */
export function useProviderUsage(
	path: string,
	parse: (value: unknown) => UsageView | undefined,
	enabled: boolean,
	activeAccountId: string | undefined,
	unavailableMessage: string,
): ProviderUsageState {
	const [state, setState] = useState<ProviderUsageState>(HIDDEN_PROVIDER_USAGE);
	const generation = useRef(0);
	const parseRef = useRef(parse);
	parseRef.current = parse;
	const messageRef = useRef(unavailableMessage);
	messageRef.current = unavailableMessage;

	// biome-ignore lint/correctness/useExhaustiveDependencies: activeAccountId is the reload trigger; the server answers for the new active account.
	useEffect(() => {
		generation.current += 1;
		const current = generation.current;
		if (!enabled) {
			setState(HIDDEN_PROVIDER_USAGE);
			return;
		}
		// A different account's numbers must not stay on screen while loading.
		setState({ show: true, usage: undefined, error: undefined, loading: true });
		void jsonRequest<unknown>(path).then(
			(value) => {
				if (generation.current !== current) return;
				setState({ show: true, usage: parseRef.current(value), error: undefined, loading: false });
			},
			(error: unknown) => {
				if (generation.current !== current) return;
				setState({
					show: true,
					usage: undefined,
					error: error instanceof Error ? error.message : messageRef.current,
					loading: false,
				});
			},
		);
		return () => {
			generation.current += 1;
		};
	}, [path, enabled, activeAccountId]);

	return state;
}
