declare module "@deepseek-ai/dsh-client-ui-primitives" {
	import type { ComponentType, RefObject, SVGProps } from "react";

	// Only what DSH 0.3.0-rc.2 really exports; it has no anchoring hook.
	export function useDismissOnOutsidePointer(
		root: RefObject<HTMLElement | null>,
		open: boolean,
		setOpen: (open: boolean) => void,
		portal?: RefObject<HTMLElement | null>,
	): void;

	export const IconDataOutlineRegular: ComponentType<SVGProps<SVGSVGElement>> | undefined;
	export const IconDataOutline16: ComponentType<SVGProps<SVGSVGElement>> | undefined;
}
