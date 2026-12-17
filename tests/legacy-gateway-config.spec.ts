import { Server } from "node:net";
import { Context, Service } from "@deepseek-ai/cordis";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as plugin from "../src/index.ts";

/** A `gateway:` block as written by releases before 0.9.0, which shipped the local API gateway. */
const LEGACY_CONFIG = { gateway: { enabled: true, port: 18080 } } as const;

class TestWebServer extends Service {
	readonly paths = new Set<string>();
	constructor(ctx: Context) {
		super(ctx, "webServer");
	}
	register(route: { path: string }): () => void {
		this.paths.add(route.path);
		return () => this.paths.delete(route.path);
	}
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("legacy gateway config", () => {
	it("parses a config that still carries a gateway block", () => {
		expect(() => plugin.Config(LEGACY_CONFIG)).not.toThrow();
	});

	it("loads the plugin with an old gateway block and starts no listener", async () => {
		// Record instead of binding, so a regression cannot collide with a real port.
		const listen = vi.spyOn(Server.prototype, "listen").mockImplementation(function (this: Server) {
			return this;
		});
		const root = new Context();
		const fiber = root.plugin(plugin, LEGACY_CONFIG);
		let webServer: TestWebServer | undefined;
		const serviceFiber = root.plugin((ctx) => {
			webServer = new TestWebServer(ctx);
		});
		await serviceFiber;
		await fiber;
		await new Promise<void>((resolve) => setImmediate(resolve));

		expect(root.registry.get(plugin.apply)?.fibers.length).toBe(1);
		expect(webServer?.paths.size).toBeGreaterThan(0);
		expect([...webServer!.paths].filter((path) => path.includes("gateway"))).toEqual([]);
		expect(listen).not.toHaveBeenCalled();

		await serviceFiber.dispose();
		await fiber.dispose();
	});

	it("warns once that the gateway block is ignored", async () => {
		const root = new Context();
		const fiber = root.plugin(plugin, LEGACY_CONFIG);
		const serviceFiber = root.plugin((ctx) => {
			new TestWebServer(ctx);
		});
		await serviceFiber;
		await fiber;

		const gatewayWarnings = root.logger.buffer
			.filter((message) => message.type === "warn" && String(message.args[0]).includes("gateway"))
			.map((message) => message.args[0]);
		expect(gatewayWarnings).toEqual([
			"the local API gateway was removed in 0.9.0; the `gateway` config block is ignored",
		]);

		await serviceFiber.dispose();
		await fiber.dispose();
	});
});
