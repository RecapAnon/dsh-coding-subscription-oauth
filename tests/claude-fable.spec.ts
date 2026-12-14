import { normalizeContext } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CLAUDE_CODE_OAUTH_PROVIDER } from "../src/oauth-providers.ts";

afterEach(() => vi.unstubAllGlobals());

type Payload = Record<string, unknown> & { messages?: readonly Record<string, unknown>[] };

function captureRequest(): { fetchFixture: ReturnType<typeof vi.fn>; payload: () => Payload | undefined } {
	let payload: Payload | undefined;
	const fetchFixture = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
		const request = input instanceof Request ? input : new Request(input, init);
		payload = (await request.json()) as Payload;
		return new Response(JSON.stringify({ error: { message: "fixture stop" } }), {
			status: 401,
			headers: { "content-type": "application/json" },
		});
	});
	vi.stubGlobal("fetch", fetchFixture);
	return { fetchFixture, payload: () => payload };
}

/**
 * Claude Fable 5.2 : adaptive thinking toujours actif, cinq efforts, et
 * temperature / top_p / top_k a omettre (400 sinon). Comme Fable 5.1 et
 * Opus 5.5, le modele est en « effort gere » (`supportsMidConvoEffort`) :
 * pi-ai 1.x envoie `output_config.effort: "low"` fixe au niveau de la requete
 * (les organisations peuvent plafonner l'effort) et porte l'effort demande dans
 * un message `system` par tour, ce que le guide de migration recommande. Voir
 * https://platform.claude.com/docs/en/models/fable-5-2/migration-guide
 */
describe("Claude Fable 5.2", () => {
	it("exposes the reviewed model and preserves selection filtering", () => {
		const provider = CLAUDE_CODE_OAUTH_PROVIDER.requestProvider(["claude-fable-5-2"]);
		expect(provider.getModels()).toHaveLength(1);
		expect(provider.getModels()[0]).toMatchObject({
			id: "claude-fable-5-2",
			provider: "anthropic",
			api: "anthropic-messages",
			input: ["text", "image"],
			contextWindow: 1_000_000,
			maxTokens: 128_000,
			cost: { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
			compat: { forceAdaptiveThinking: true, supportsTemperature: false, supportsMidConvoEffort: true },
			thinkingLevelMap: {
				off: null,
				minimal: null,
				low: "low",
				medium: "medium",
				high: "high",
				xhigh: "xhigh",
				max: "max",
			},
		});
	});

	it.each(["low", "medium", "high", "xhigh", "max"] as const)(
		"sends adaptive thinking and carries the %s effort as a per-message system entry",
		async (reasoning) => {
			const { fetchFixture, payload } = captureRequest();
			const provider = CLAUDE_CODE_OAUTH_PROVIDER.requestProvider(["claude-fable-5-2"]);
			const result = await provider
				.streamSimple(provider.getModels()[0]!, normalizeContext({ messages: [] }), {
					apiKey: "sk-ant-oat01-fixture",
					reasoning,
					temperature: 0.2,
				})
				.result();
			expect(result.stopReason).toBe("error");
			expect(fetchFixture).toHaveBeenCalled();
			const body = payload();
			expect(body).toMatchObject({
				model: "claude-fable-5-2",
				thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
				output_config: { effort: "low" },
			});
			// L'effort demande voyage dans le dernier message system du tour.
			expect(body?.messages?.at(-1)).toEqual({ role: "system", content: [], output_config: { effort: reasoning } });
			expect(body?.["thinking"]).not.toHaveProperty("budget_tokens");
			expect(body).not.toHaveProperty("temperature");
			expect(body).not.toHaveProperty("top_p");
			expect(body).not.toHaveProperty("top_k");
		},
	);

	it("never disables thinking and falls back to the documented high default without an effort", async () => {
		const { payload } = captureRequest();
		const provider = CLAUDE_CODE_OAUTH_PROVIDER.requestProvider(["claude-fable-5-2"]);
		await provider
			.streamSimple(provider.getModels()[0]!, normalizeContext({ messages: [] }), {
				apiKey: "sk-ant-oat01-fixture",
				temperature: 0.2,
			})
			.result();
		const body = payload();
		expect(body?.["model"]).toBe("claude-fable-5-2");
		// Ni `thinking: {type: "disabled"}` ni budget_tokens : le modele les refuse.
		expect(body?.["thinking"]).toMatchObject({ type: "adaptive" });
		expect(body?.["thinking"]).not.toHaveProperty("budget_tokens");
		expect(body?.["output_config"]).toEqual({ effort: "low" });
		expect(body?.messages?.at(-1)).toEqual({ role: "system", content: [], output_config: { effort: "high" } });
		expect(body).not.toHaveProperty("temperature");
	});
});
