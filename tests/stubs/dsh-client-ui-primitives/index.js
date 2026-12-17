/**
 * jsdom stub for the host's browser primitive kit.
 *
 * `@deepseek-ai/dsh-client-ui-primitives` is supplied by the DSH web shell at
 * runtime (it is a PLATFORM_MODULE of `@deepseek-ai/dsh-client-web`), so it is
 * not a dependency of this package. jsdom tests alias it here to keep the
 * badge's component tests runnable without pulling the whole UI kit in.
 *
 * Only members the DSH host really exports belong here (checked against
 * `@deepseek-ai/dsh-client-ui-primitives` 0.3.0-rc.2). A stub member the host
 * lacks hides a crash: the badge once called `useAnchoredPosition`, which the
 * host does not ship, so it threw on its first render in the real composer
 * while every jsdom test passed.
 */

/** Test stand-in: jsdom tests never assert outside-pointer dismissal. */
export const useDismissOnOutsidePointer = () => undefined;

/** Test stand-in: the host glyph renders nothing. */
export const IconDataOutlineRegular = () => null;
