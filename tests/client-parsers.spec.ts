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
	parseSubscriptionUsage,
	parseUsage,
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

	it("ignores the retired codexUsage switch", () => {
		expect(parseCapabilitySettings({ codexUsage: false })).not.toHaveProperty("codexUsage");
		expect(emptyCapabilitySettings()).not.toHaveProperty("codexUsage");
	});

	it("reads Claude extra usage only when it is well formed", () => {
		const base = { rateLimits: [] };
		expect(
			parseUsage({ ...base, extraUsage: { used: "12.34", limit: "50.00", currency: "USD", usedPercent: 25 } }),
		).toEqual(
			expect.objectContaining({ extraUsage: { used: "12.34", limit: "50.00", currency: "USD", usedPercent: 25 } }),
		);
		expect(parseUsage({ ...base, extraUsage: { used: "3.10", currency: "EUR" } })?.extraUsage).toEqual({
			used: "3.10",
			currency: "EUR",
		});
		expect(parseUsage(base)).not.toHaveProperty("extraUsage");
		expect(parseUsage({ ...base, extraUsage: { used: "lots", currency: "USD" } })).not.toHaveProperty("extraUsage");
		expect(parseUsage({ ...base, extraUsage: { used: "1.00", currency: "dollars" } })).not.toHaveProperty("extraUsage");
	});

	it("parses every account of every provider from the aggregate usage answer", () => {
		const parsed = parseSubscriptionUsage({
			providers: {
				codex: {
					supported: true,
					usage: { rateLimits: [{ id: "codex", windows: [{ usedPercent: 8, windowSeconds: 18_000 }] }] },
					accounts: [
						{
							id: "codex-a",
							active: true,
							usage: { rateLimits: [{ id: "codex", windows: [{ usedPercent: 8, windowSeconds: 18_000 }] }] },
						},
					],
				},
				kimi: {
					supported: true,
					accounts: [
						{
							id: "kimi-a",
							active: false,
							usage: {
								summary: null,
								limits: [
									{ used: 4, limit: 100, remaining: 96, remainingPercent: 96, window: { duration: 5, unit: "hour" } },
								],
								extraUsage: null,
								fetchedAt: 1,
							},
						},
					],
				},
				claude: {
					supported: false,
					accounts: [
						{ id: "claude-a", active: true, error: "Claude Code sign-in needs to be renewed" },
						{ id: "claude-b", active: false, error: "leaked Bearer abc.def" },
						{ active: true, usage: {} },
					],
				},
				grok: { supported: true, accounts: [] },
			},
		});
		expect(Object.keys(parsed).sort()).toEqual(["claude", "codex", "kimi"]);
		expect(parsed.codex?.accounts[0]).toMatchObject({ id: "codex-a", active: true });
		expect(parsed.codex?.usage?.rateLimits[0]?.windows[0]?.usedPercent).toBe(8);
		// Kimi accounts are read with the Kimi projection parser.
		expect(parsed.kimi?.accounts[0]?.usage?.rateLimits[0]?.windows[0]).toMatchObject({
			usedPercent: 4,
			windowSeconds: 18_000,
		});
		expect(parsed.claude).toEqual({
			supported: false,
			accounts: [
				{ id: "claude-a", active: true, error: "Claude Code sign-in needs to be renewed" },
				// A secret-looking message is not shown, and a row without an id is skipped.
				{ id: "claude-b", active: false },
			],
		});
		expect(parseSubscriptionUsage(undefined)).toEqual({});
	});

	it("parses capability snapshots", () => {
		expect(parseCapabilities({ value: { codexSearch: true, searchResults: 7 }, revision: 3, writable: true })).toEqual(
			expect.objectContaining({
				revision: 3,
				writable: true,
				value: expect.objectContaining({ codexSearch: true, searchResults: 7 }),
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
