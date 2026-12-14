/** Stable compatibility contracts for standalone and future co-installation. */

import type { DshHostCapability, OwnerAccessMode } from "dsh-coding-oauth-core";

export interface DshCompatibilityDiagnostic {
	readonly id: string;
	readonly component: "host" | "client" | "owner-request" | "runtime";
	readonly level: "info" | "warning" | "error";
	readonly message: string;
	readonly expected?: string;
	readonly actual?: string;
}

export interface CodingOAuthParticipantDiagnosticSource {
	readonly participantId: "coding-subscription-oauth";
	diagnostics(): readonly DshCompatibilityDiagnostic[];
}

export interface DshCompatibility {
	readonly coreAbi: string;
	readonly dshVersion: string | null;
	readonly status: "healthy" | "degraded" | "incompatible";
	readonly uiOwner: "hub" | "standalone" | null;
	readonly accessMode: OwnerAccessMode;
	readonly capabilities: Readonly<Record<string, DshHostCapability>>;
	readonly diagnostics: readonly string[];
}

export const DSH_EXACT_BOM = Object.freeze({
	"@deepseek-ai/cordis": "4.2.0",
	"@deepseek-ai/dsh-atomic-write": "0.3.0-rc.2",
	"@deepseek-ai/dsh-attachment": "0.3.0-rc.2",
	"@deepseek-ai/dsh-client-locale": "0.3.0-rc.2",
	"@deepseek-ai/dsh-client-ui-settings": "0.3.0-rc.2",
	"@deepseek-ai/dsh-client-ui-slots": "0.3.0-rc.2",
	"@deepseek-ai/dsh-client-web": "0.3.0-rc.2",
	"@deepseek-ai/dsh-credentials": "0.3.0-rc.2",
	"@deepseek-ai/dsh-home-paths": "0.3.0-rc.2",
	"@deepseek-ai/dsh-host-webserver": "0.3.0-rc.2",
	"@deepseek-ai/dsh-llm": "0.3.0-rc.2",
	"@deepseek-ai/dsh-llm-pi-ai": "0.3.0-rc.2",
	"@deepseek-ai/dsh-tools": "0.3.0-rc.2",
	"@deepseek-ai/schemastery": "3.20.0",
	"@earendil-works/pi-ai": "1.10.0",
	react: "19.3.1",
	"react-dom": "19.3.1",
} as const);

export function incompatibleDiagnostics(
	diagnostics: readonly DshCompatibilityDiagnostic[],
): DshCompatibilityDiagnostic[] {
	return diagnostics.filter((diagnostic) => diagnostic.level === "error");
}
