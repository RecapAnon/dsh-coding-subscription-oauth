/**
 * Package-owned invariant companion for `dsh-coding-subscription-oauth`.
 * @module dsh-coding-subscription-oauth/invariant
 */

import type { Context } from "@deepseek-ai/cordis";

const PACKAGE_NAME = "dsh-coding-subscription-oauth";

// DSH 0.2 shipped the invariants registry as @deepseek-ai/dsh-invariants.
// DSH 0.3 removed the registry and its package, so keep this legacy companion
// self-contained instead of making the new host a dependency requirement.
type InvariantInstaller = (ctx: Context, fail: (message: string) => never) => void | Promise<void>;

interface InvariantHost extends Context {
	readonly invariants: {
		register(packageName: string, installer: InvariantInstaller): () => void;
	};
}

export const name = "grok-build-invariant";
export const inject = ["invariants"];

const install: InvariantInstaller = () => {};

export const apply = (ctx: Context): Promise<() => void> =>
	Promise.resolve((ctx as InvariantHost).invariants.register(PACKAGE_NAME, install));
