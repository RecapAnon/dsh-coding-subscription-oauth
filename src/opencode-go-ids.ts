/**
 * Plugin-owned OpenCode Go identifiers.
 *
 * Isolated from the pi-ai builtin provider id `opencode-go` so DSH-native Go
 * and this plugin's connect → apply → chat path do not share settings or
 * session-header hooks.
 */

export const OPENCODE_GO_PROVIDER_ID = "coding-opencode-go" as const;
/** Historical plugin takeover target / pi-ai builtin id. */
export const OPENCODE_GO_LEGACY_PROVIDER_ID = "opencode-go" as const;
