import { describe, expect, it } from "vitest";
import {
	emptyCapabilitySettings,
	mergeSources,
	parseCapabilities,
	parseCapabilitySettings,
	parseImagineCredential,
	parsePreview,
	parseSettingsTabTarget,
	parseSources,
	safeDisplayPath,
} from "../src/client/parsers.ts";

describe("client parsers", () => {
	it("merges missing CLI sources with default paths", () => {
		const merged = mergeSources([]);
		expect(merged).toHaveLength(4);
		expect(merged.every((entry) => entry.available === false && entry.reason === "missing")).toBe(true);
		expect(merged[0]?.displayPath).toBe("~/.grok/auth.json");
	});

	it("parses sources payloads and keeps available entries", () => {
		const parsed = parseSources({
			sources: [{ kind: "codex", displayPath: "~/.codex/auth.json", available: true, expiresAt: 1_700_000_000 }],
		});
		expect(parsed.find((entry) => entry.kind === "codex")?.available).toBe(true);
		expect(parsed.find((entry) => entry.kind === "grok")?.reason).toBe("missing");
	});

	it("rejects secret-looking display paths", () => {
		expect(safeDisplayPath("sk-abcdefghijklmnopqrstuvwxyz", "grok")).toBe("~/.grok/auth.json");
		expect(safeDisplayPath("~/.grok/auth.json", "grok")).toBe("~/.grok/auth.json");
	});

	it("parses the any-model image flag as default-off", () => {
		expect(parseCapabilitySettings({ codexImagesAnyModel: true })).toEqual(
			expect.objectContaining({ codexImagesAnyModel: true }),
		);
		expect(parseCapabilitySettings({})).toEqual(expect.objectContaining({ codexImagesAnyModel: false }));
	});

	it("parses the Codex quota display as default-on, matching the server schema", () => {
		expect(parseCapabilitySettings({})).toEqual(expect.objectContaining({ codexUsage: true }));
		expect(parseCapabilitySettings({ codexUsage: false })).toEqual(expect.objectContaining({ codexUsage: false }));
		expect(emptyCapabilitySettings().codexUsage).toBe(true);
	});

	it("parses capability snapshots", () => {
		expect(parseCapabilities({ value: { codexUsage: true, searchResults: 7 }, revision: 3, writable: true })).toEqual(
			expect.objectContaining({
				revision: 3,
				writable: true,
				value: expect.objectContaining({ codexUsage: true, searchResults: 7 }),
			}),
		);
	});

	it("opens the default Accounts tab for a stale Gateway or providers tab link", () => {
		expect(parseSettingsTabTarget("gateway")).toBe("accounts");
		expect(parseSettingsTabTarget("providers")).toBe("accounts");
		expect(parseSettingsTabTarget("capabilities")).toBe("capabilities");
		expect(parseSettingsTabTarget("search")).toBe("search");
		expect(parseSettingsTabTarget("accounts")).toBe("accounts");
		expect(parseSettingsTabTarget("usage-dashboard")).toBeUndefined();
		expect(parseSettingsTabTarget(undefined)).toBeUndefined();
	});

	it("parses preview tickets and imagine credential status", () => {
		expect(
			parsePreview({
				previewId: "p1",
				kind: "kimi",
				displayPath: "~/.kimi/credentials/kimi-code.json",
				confirmOverwriteRequired: true,
				action: "overwrite",
				conflict: "different_account",
				warnings: ["note"],
			}),
		).toEqual(
			expect.objectContaining({
				previewId: "p1",
				kind: "kimi",
				confirmOverwriteRequired: true,
				action: "overwrite",
				conflict: "different_account",
				warnings: ["note"],
			}),
		);
		expect(parseImagineCredential({ configured: true, source: "api-key", writable: false })).toEqual({
			configured: true,
			source: "api-key",
			writable: false,
		});
	});
});
