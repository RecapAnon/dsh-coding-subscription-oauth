import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createCodingOAuthGatewayController, startCodingOAuthGateway } from "../src/gateway.ts";
import { gatewayKeysEqual, generateGatewayApiKey, loadOrCreateGatewayApiKey } from "../src/gateway-auth.ts";
import {
	assistantReplay,
	createSessionGatewayBackend,
	type GatewayBackend,
	GatewayRequestError,
	gatewayErrorEnvelope,
} from "../src/gateway-backend.ts";
import { randomGatewayPort, resolveGatewayConfig } from "../src/gateway-config.ts";
import { closeGateway, createGatewayHttpServer, listenGateway } from "../src/gateway-http.ts";
import type { GatewayCompletionRequest, GatewayStreamPart } from "../src/gateway-protocol.ts";

const servers: Array<{ close(): Promise<void> }> = [];

afterEach(async () => {
	await Promise.all(servers.splice(0).map((server) => server.close()));
});

function mockBackend(): GatewayBackend {
	const models = [
		{ id: "grok-4.6", owned_by: "grok-build" },
		{ id: "gpt-5.3-codex", owned_by: "codex-oauth" },
		{ id: "kimi-k2.5", owned_by: "kimi-code-oauth" },
		{ id: "claude-opus-4-6", owned_by: "claude-code-oauth" },
	];
	const usage = { input: 35, output: 7, cacheRead: 5, cacheWrite: 2, reasoning: 3, totalTokens: 49 };
	async function* stream(request: GatewayCompletionRequest): AsyncIterable<GatewayStreamPart> {
		const known = models.some((model) => model.id === request.model);
		if (!known) throw new GatewayRequestError(404, "model_not_found", "missing");
		if (request.tools !== undefined && request.tools.length > 0) {
			yield { type: "tool_call", index: 0, id: "call_1", name: request.tools[0]!.name, arguments: '{"q":"hi"}' };
			yield { type: "done", finish: "tool_calls", usage };
			return;
		}
		yield { type: "text", text: "hello" };
		yield { type: "text", text: " world" };
		yield { type: "done", finish: "stop", usage };
	}
	return {
		async listModels() {
			return models;
		},
		stream,
		async *streamText(modelId, messages) {
			for await (const part of stream({ model: modelId, messages })) {
				if (part.type === "text") yield part.text;
			}
		},
	};
}

let nextPort = 19_100;

async function listen(backend: GatewayBackend = mockBackend()): Promise<number> {
	const port = nextPort++;
	const config = resolveGatewayConfig({ enabled: true, bind: "127.0.0.1", port, apiKey: "test-key" });
	const server = createGatewayHttpServer({ config, apiKey: "test-key", backend });
	await listenGateway(server, config);
	servers.push({ close: () => closeGateway(server) });
	return port;
}

async function request(
	port: number,
	path: string,
	init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; text: string; headers: Headers }> {
	const response = await fetch(`http://127.0.0.1:${String(port)}${path}`, {
		method: init.method ?? "GET",
		headers: { connection: "close", ...(init.headers ?? {}) },
		...(init.body === undefined ? {} : { body: init.body }),
	});
	return { status: response.status, text: await response.text(), headers: response.headers };
}

describe("resolveGatewayConfig", () => {
	it("defaults to disabled loopback", () => {
		expect(resolveGatewayConfig()).toEqual({
			enabled: false,
			bind: "127.0.0.1",
			port: 18080,
			rateLimit: 0,
			opencodeGo: { enabled: false },
		});
	});

	it("rejects an out-of-range port", () => {
		expect(() => resolveGatewayConfig({ port: 80 })).toThrow(/1024/);
	});

	it("picks a random high port that is not reserved", () => {
		const picked = new Set<number>();
		for (let index = 0; index < 8; index += 1) {
			const port = randomGatewayPort(18_080);
			expect(port).toBeGreaterThanOrEqual(18_100);
			expect(port).toBeLessThanOrEqual(18_999);
			expect(port).not.toBe(18_080);
			picked.add(port);
		}
		expect(picked.size).toBeGreaterThan(0);
	});
});

describe("gateway API key file", () => {
	it("creates an owner-only key file and compares in constant time", async () => {
		const dir = await mkdtemp(join(tmpdir(), "dsh-gateway-key-"));
		const path = join(dir, ".coding-oauth-gateway.json");
		const created = await loadOrCreateGatewayApiKey(path);
		expect(created.length).toBeGreaterThan(20);
		expect(await loadOrCreateGatewayApiKey(path)).toBe(created);
		expect(gatewayKeysEqual(created, created)).toBe(true);
		expect(gatewayKeysEqual(created, generateGatewayApiKey())).toBe(false);
		const document = JSON.parse(await readFile(path, "utf8")) as { apiKey: string };
		expect(document.apiKey).toBe(created);
	});
});

describe("assistant replay placeholders", () => {
	it("adds empty reasoning_content when an assistant message carries tool calls", () => {
		const replayed = assistantReplay({
			role: "assistant",
			content: "",
			tool_calls: [{ id: "call_1", name: "search", arguments: "{}" }],
		});
		expect(replayed.role).toBe("assistant");
		if (replayed.role !== "assistant") return;
		expect(replayed.content.some((part) => part.type === "thinking" && part.thinking === "")).toBe(true);
		expect(replayed.content.some((part) => part.type === "toolCall")).toBe(true);
	});
});

describe("session gateway backend", () => {
	function backendWithEvents(events: readonly Record<string, unknown>[]): GatewayBackend {
		const model = { id: "kimi-k2.5" };
		const subscription = {
			definition: { route: "kimi-code-oauth" },
			status: async () => ({ authenticated: true }),
			visibleModels: () => [model],
			models: {
				streamSimple: async function* () {
					for (const event of events) yield event;
				},
			},
		};
		const grok = { models: { getAuth: async () => undefined }, visibleModels: () => [] };
		return createSessionGatewayBackend(grok as never, [subscription] as never);
	}

	async function captureProviderError(events: readonly Record<string, unknown>[]): Promise<unknown> {
		const backend = backendWithEvents(events);
		try {
			for await (const part of backend.stream({
				model: "kimi-k2.5",
				messages: [{ role: "user", content: "hi" }],
			})) {
				void part;
			}
		} catch (error) {
			return error;
		}
		throw new Error("Expected the provider stream to fail");
	}

	it.each([{ reason: "error" }, { reason: "aborted" }])(
		"surfaces the current nested provider error for reason $reason",
		async ({ reason }) => {
			const error = await captureProviderError([
				{ type: "error", reason, error: { errorMessage: "specific provider failure" } },
			]);
			expect(error).toBeInstanceOf(GatewayRequestError);
			expect(error).toMatchObject({
				status: 502,
				code: "upstream_error",
				message: "specific provider failure",
			});
		},
	);

	it("surfaces the legacy top-level provider error", async () => {
		const error = await captureProviderError([
			{ type: "error", reason: "error", errorMessage: "legacy provider failure" },
		]);
		expect(error).toBeInstanceOf(GatewayRequestError);
		expect(error).toMatchObject({ status: 502, code: "upstream_error", message: "legacy provider failure" });
	});

	it("uses the generic message when neither error shape has provider detail", async () => {
		const error = await captureProviderError([{ type: "error", reason: "aborted", error: {} }]);
		expect(error).toBeInstanceOf(GatewayRequestError);
		expect(error).toMatchObject({ status: 502, code: "upstream_error", message: "upstream stream error" });
	});

	it("prefers nested provider detail and redacts it in the gateway envelope", async () => {
		const error = await captureProviderError([
			{
				type: "error",
				reason: "error",
				error: { errorMessage: "provider rejected Bearer provider-secret" },
				errorMessage: "legacy fallback",
			},
		]);
		expect(error).toBeInstanceOf(GatewayRequestError);
		const envelope = gatewayErrorEnvelope(error);
		expect(envelope).toEqual({
			status: 502,
			body: {
				error: {
					message: "provider rejected Bearer [redacted]",
					type: "invalid_request_error",
					code: "upstream_error",
				},
			},
		});
		expect(JSON.stringify(envelope)).not.toContain("provider-secret");
		expect(JSON.stringify(envelope)).not.toContain("legacy fallback");
	});

	it("forwards usage from the provider's terminal message", async () => {
		const usage = { input: 35, output: 7, cacheRead: 5, cacheWrite: 2, reasoning: 3, totalTokens: 49 };
		const model = { id: "kimi-k2.5" };
		const subscription = {
			definition: { route: "kimi-code-oauth" },
			status: async () => ({ authenticated: true }),
			visibleModels: () => [model],
			models: {
				streamSimple: async function* () {
					yield { type: "text_delta", delta: "hello" };
					yield { type: "done", reason: "stop", message: { usage } };
				},
			},
		};
		const grok = { models: { getAuth: async () => undefined }, visibleModels: () => [] };
		const backend = createSessionGatewayBackend(grok as never, [subscription] as never);
		const parts: GatewayStreamPart[] = [];
		for await (const part of backend.stream({ model: "kimi-k2.5", messages: [{ role: "user", content: "hi" }] })) {
			parts.push(part);
		}
		expect(parts).toEqual([
			{ type: "text", text: "hello" },
			{ type: "done", finish: "stop", usage },
		]);
	});
});

describe("gateway HTTP", () => {
	it("serves healthz without a bearer token", async () => {
		const port = await listen();
		const response = await request(port, "/healthz");
		expect(response.status).toBe(200);
		expect(JSON.parse(response.text)).toMatchObject({ ok: true, bind: "127.0.0.1", port });
	});

	it("rejects models and chat without a bearer token", async () => {
		const port = await listen();
		expect((await request(port, "/v1/models")).status).toBe(401);
		expect(
			(
				await request(port, "/v1/chat/completions", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ model: "grok-4.6", messages: [{ role: "user", content: "hi" }] }),
				})
			).status,
		).toBe(401);
	});

	it.each([
		{ label: "omitted", stream: undefined },
		{ label: "false", stream: false },
	])("returns aggregated chat JSON with provider usage when stream is $label", async ({ stream }) => {
		const port = await listen();
		const chat = await request(port, "/v1/chat/completions", {
			method: "POST",
			headers: { authorization: "Bearer test-key", "content-type": "application/json" },
			body: JSON.stringify({
				model: "kimi-k2.5",
				messages: [{ role: "user", content: "hi" }],
				...(stream === undefined ? {} : { stream }),
			}),
		});
		expect(chat.status).toBe(200);
		expect(chat.headers.get("content-type")).toMatch(/application\/json/);
		expect(JSON.parse(chat.text)).toMatchObject({
			object: "chat.completion",
			choices: [
				{
					index: 0,
					message: { role: "assistant", content: "hello world" },
					finish_reason: "stop",
				},
			],
			usage: {
				prompt_tokens: 42,
				completion_tokens: 7,
				total_tokens: 49,
				prompt_tokens_details: { cached_tokens: 5, cache_write_tokens: 2 },
				completion_tokens_details: { reasoning_tokens: 3 },
			},
		});
	});

	it("lists all signed-in providers and streams chat completions", async () => {
		const port = await listen();
		const auth = { authorization: "Bearer test-key" };
		const models = await request(port, "/v1/models", { headers: auth });
		expect(models.status).toBe(200);
		expect(JSON.parse(models.text).data.map((item: { id: string }) => item.id)).toEqual([
			"grok-4.6",
			"gpt-5.3-codex",
			"kimi-k2.5",
			"claude-opus-4-6",
		]);
		const chat = await request(port, "/v1/chat/completions", {
			method: "POST",
			headers: { ...auth, "content-type": "application/json" },
			body: JSON.stringify({ model: "kimi-k2.5", messages: [{ role: "user", content: "hi" }], stream: true }),
		});
		expect(chat.status).toBe(200);
		expect(chat.headers.get("content-type")).toMatch(/text\/event-stream/);
		expect(chat.text).toContain("hello");
		expect(chat.text).toContain(" world");
		expect(chat.text).toContain("data: [DONE]");
		expect(chat.text).not.toContain('"tool_calls":[]');
	});

	it("streams tool_calls with an index and never an empty array", async () => {
		const port = await listen();
		const chat = await request(port, "/v1/chat/completions", {
			method: "POST",
			headers: { authorization: "Bearer test-key", "content-type": "application/json" },
			body: JSON.stringify({
				model: "grok-4.6",
				messages: [{ role: "user", content: "hi" }],
				tools: [{ type: "function", function: { name: "search", parameters: { type: "object" } } }],
				stream: true,
			}),
		});
		expect(chat.status).toBe(200);
		expect(chat.text).toContain('"index":0');
		expect(chat.text).toContain("search");
		expect(chat.text).not.toContain('"tool_calls":[]');
	});

	it("serves OpenAI Responses and Anthropic Messages", async () => {
		const port = await listen();
		const auth = { authorization: "Bearer test-key", "content-type": "application/json" };
		const responses = await request(port, "/v1/responses", {
			method: "POST",
			headers: auth,
			body: JSON.stringify({ model: "gpt-5.3-codex", input: "hi" }),
		});
		expect(responses.status).toBe(200);
		expect(responses.text).toContain("response.output_text.delta");
		const messages = await request(port, "/v1/messages", {
			method: "POST",
			headers: auth,
			body: JSON.stringify({
				model: "claude-opus-4-6",
				max_tokens: 128,
				stream: true,
				messages: [{ role: "user", content: "hi" }],
			}),
		});
		expect(messages.status).toBe(200);
		expect(messages.text).toContain("content_block_delta");
		expect(messages.text).toContain("message_stop");
	});
});

describe("startCodingOAuthGateway", () => {
	it("is a no-op when disabled", async () => {
		expect(await startCodingOAuthGateway({ config: { enabled: false }, backend: mockBackend() })).toBeUndefined();
	});

	it("starts and stops an enabled loopback server", async () => {
		const dir = await mkdtemp(join(tmpdir(), "dsh-gateway-start-"));
		const started = await startCodingOAuthGateway({
			config: { enabled: true, bind: "127.0.0.1", port: 19_160, apiKey: "loop-key" },
			backend: mockBackend(),
			dshHome: dir,
		});
		expect(started).toBeDefined();
		servers.push(started!);
		const health = await request(19_160, "/healthz");
		expect(health.status).toBe(200);
	});

	it("toggles and rotates through the controller", async () => {
		const dir = await mkdtemp(join(tmpdir(), "dsh-gateway-ctl-"));
		const controller = createCodingOAuthGatewayController({
			config: { enabled: false, bind: "127.0.0.1", port: 19_161, apiKey: "first-key-value-aaaa" },
			backend: mockBackend(),
			dshHome: dir,
		});
		servers.push({ close: () => controller.stop() });
		expect((await controller.status()).running).toBe(false);
		expect((await controller.status()).models).toEqual(["grok-4.6", "gpt-5.3-codex", "kimi-k2.5", "claude-opus-4-6"]);
		const enabled = await controller.setEnabled(true);
		expect(enabled.running).toBe(true);
		expect(enabled.keyConfigured).toBe(true);
		expect(enabled.keyHint).toContain("aaaa");
		const rotated = await controller.rotateKey();
		expect(rotated.apiKey).not.toBe("first-key-value-aaaa");
		expect(rotated.keyHint.startsWith("****")).toBe(true);
		await controller.setEnabled(false);
		expect((await controller.status()).running).toBe(false);
	});

	it("reveals the current key without rotating it", async () => {
		const dir = await mkdtemp(join(tmpdir(), "dsh-gateway-reveal-"));
		const controller = createCodingOAuthGatewayController({
			config: { enabled: false, bind: "127.0.0.1", port: 19_162, apiKey: "reveal-key-value-bbbb" },
			backend: mockBackend(),
			dshHome: dir,
		});
		servers.push({ close: () => controller.stop() });
		const first = await controller.revealKey();
		const second = await controller.revealKey();
		expect(first.apiKey).toBe("reveal-key-value-bbbb");
		expect(second.apiKey).toBe(first.apiKey);
		expect(first.keyHint).toContain("bbbb");
		const status = await controller.status();
		expect(status).not.toHaveProperty("apiKey");
		expect(status.keyHint).toBe(first.keyHint);
		const rotated = await controller.rotateKey();
		expect(rotated.apiKey).not.toBe(first.apiKey);
		expect((await controller.revealKey()).apiKey).toBe(rotated.apiKey);
	});

	it("persists a user-selected port and rebinds when running", async () => {
		const dir = await mkdtemp(join(tmpdir(), "dsh-gateway-port-"));
		const controller = createCodingOAuthGatewayController({
			config: { enabled: false, bind: "127.0.0.1", port: 19_170, apiKey: "port-key-value-cccc" },
			backend: mockBackend(),
			dshHome: dir,
		});
		servers.push({ close: () => controller.stop() });
		expect((await controller.setPort(19_171)).port).toBe(19_171);
		expect((await controller.status()).port).toBe(19_171);
		expect((await controller.setEnabled(true)).running).toBe(true);
		const rebound = await controller.setPort(19_172);
		expect(rebound.port).toBe(19_172);
		expect(rebound.running).toBe(true);
		expect((await request(19_172, "/healthz")).status).toBe(200);
		await expect(controller.setPort(80)).rejects.toThrow(/1024/);
		expect((await controller.status()).port).toBe(19_172);
	});
});

it("validates a whole migration before persistence and preserves the local key", async () => {
	const dir = await mkdtemp(join(tmpdir(), "gateway-migration-"));
	const preview = {
		credentialRef: "GO_REF",
		models: [{ id: "deepseek-v4.1-flash", protocol: "openai-completions" as const }],
	};
	const controller = createCodingOAuthGatewayController({
		dshHome: dir,
		config: { enabled: false, port: 19185, apiKey: "unchanged-local-key", opencodeGo: { enabled: true } },
		backend: mockBackend(),
		getGoPreview: () => preview,
		resolveGoCredential: async (ref) => (ref === "GO_REF" ? "upstream-only" : undefined),
	});
	servers.push({ close: () => controller.stop() });
	expect(await controller.status()).toMatchObject({
		opencodeGoEnabled: false,
		opencodeGoMigration: "required",
		opencodeGoPreview: preview,
	});
	await expect(
		controller.applySettings({ port: 19186, opencodeGoRoute: { ...preview, credentialRef: "MISSING" } }),
	).rejects.toThrow("unavailable");
	expect((await controller.status()).port).toBe(19185);
	await expect(controller.applySettings({ port: 19186, opencodeGoEnabled: true })).rejects.toThrow("Review");
	expect((await controller.status()).port).toBe(19185);
	const migrated = await controller.applySettings({ opencodeGoRoute: preview });
	expect(migrated).toMatchObject({ opencodeGoEnabled: true, opencodeGoMigration: "none", opencodeGoRoute: preview });
	expect((await controller.revealKey()).apiKey).toBe("unchanged-local-key");
	const reopened = createCodingOAuthGatewayController({
		dshHome: dir,
		config: { port: 19185 },
		backend: mockBackend(),
	});
	expect((await reopened.status()).opencodeGoRoute).toEqual(preview);
	expect(JSON.stringify(migrated)).not.toContain("upstream-only");
});
it("does not publish settings on disk failure and rolls back a failed port bind", async () => {
	const { mkdir, rm } = await import("node:fs/promises");
	const { gatewayKeyPath } = await import("../src/gateway-auth.ts");
	const dir = await mkdtemp(join(tmpdir(), "gateway-rollback-"));
	const c = createCodingOAuthGatewayController({
		dshHome: dir,
		config: { port: 19187, apiKey: "local-before" },
		backend: mockBackend(),
	});
	servers.push({ close: () => c.stop() });
	await c.setEnabled(true);
	const blocker = createGatewayHttpServer({
		config: resolveGatewayConfig({ port: 19188 }),
		apiKey: "blocker",
		backend: mockBackend(),
	});
	await listenGateway(blocker, resolveGatewayConfig({ port: 19188 }));
	servers.push({ close: () => closeGateway(blocker) });
	await expect(c.applySettings({ port: 19188 })).rejects.toThrow();
	expect(await c.status()).toMatchObject({ port: 19187, running: true });
	const path = gatewayKeyPath(dir);
	await rm(path);
	await mkdir(path);
	await expect(c.applySettings({ port: 19189 })).rejects.toThrow();
	expect((await request(19187, "/healthz")).status).toBe(200);
	await rm(path, { recursive: true });
});
