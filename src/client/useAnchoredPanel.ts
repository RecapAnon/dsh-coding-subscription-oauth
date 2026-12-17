/**
 * Fixed-position placement for a panel portaled to `document.body` and
 * anchored to a trigger. DSH 0.3 primitives do not ship an anchoring hook
 * (only `useDismissOnOutsidePointer`), so the plugin keeps its own.
 */

import { type CSSProperties, type RefObject, useCallback, useLayoutEffect, useState } from "react";

export interface AnchoredPanelOptions {
	readonly open: boolean;
	readonly anchorRef: RefObject<HTMLElement | null>;
	readonly panelRef: RefObject<HTMLElement | null>;
	/** Space between the trigger and the panel. */
	readonly gap: number;
	/** Minimum distance kept from every viewport edge. */
	readonly margin: number;
}

/**
 * Place the panel above the trigger (below when there is no room above),
 * aligned to the trigger's left edge and kept inside the viewport. Returns
 * null until the open panel has been measured, so the caller can render it
 * hidden for that first frame.
 */
export function useAnchoredPanelPosition({
	open,
	anchorRef,
	panelRef,
	gap,
	margin,
}: AnchoredPanelOptions): CSSProperties | null {
	const [position, setPosition] = useState<CSSProperties | null>(null);

	const measure = useCallback(() => {
		const anchor = anchorRef.current;
		const panel = panelRef.current;
		if (anchor === null || panel === null) return;
		const rect = anchor.getBoundingClientRect();
		const width = panel.offsetWidth;
		const height = panel.offsetHeight;
		const viewportWidth = window.innerWidth;
		const viewportHeight = window.innerHeight;
		const above = rect.top - gap - height;
		const top =
			above >= margin ? above : Math.min(rect.bottom + gap, Math.max(margin, viewportHeight - margin - height));
		const left = Math.max(margin, Math.min(rect.left, viewportWidth - margin - width));
		setPosition((previous) =>
			previous !== null && previous.top === top && previous.left === left ? previous : { top, left },
		);
	}, [anchorRef, panelRef, gap, margin]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: the panel mounts in the same commit that sets `open`, so `open` already re-runs this effect for a new panel element.
	useLayoutEffect(() => {
		if (!open) {
			setPosition(null);
			return;
		}
		measure();
		window.addEventListener("resize", measure);
		// Capture scrolls of any ancestor, not only the window.
		window.addEventListener("scroll", measure, true);
		// The panel grows when a refresh adds accounts or windows.
		const panel = panelRef.current;
		const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
		if (panel !== null) observer?.observe(panel);
		return () => {
			window.removeEventListener("resize", measure);
			window.removeEventListener("scroll", measure, true);
			observer?.disconnect();
		};
	}, [open, measure]);

	return position;
}
