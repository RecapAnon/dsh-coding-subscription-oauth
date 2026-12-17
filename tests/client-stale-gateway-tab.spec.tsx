/** @vitest-environment jsdom */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { STATUS_PATH } from "../src/client/constants.ts";
import { IndependentSettingsEntry } from "../src/client/index.tsx";
import { en } from "../src/client/locales.ts";

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/client/api.ts", async () => ({
	...(await vi.importActual<typeof import("../src/client/api.ts")>("../src/client/api.ts")),
	jsonRequest: mocks.request,
}));
vi.mock("../src/client/components/AccountsTab.tsx", () => ({
	AccountsTab: () => createElement("p", null, "accounts fixture"),
}));

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

it("opens a stale Gateway tab link on the default Accounts tab instead of an empty pane", async () => {
	mocks.request.mockImplementation(async (path: string) => {
		if (path === STATUS_PATH) {
			return {
				uiOwner: "standalone",
				accessMode: "loopback",
				providers: {
					grok: { status: "signed-out" },
					codex: { status: "signed-out" },
					kimi: { status: "signed-out" },
					claude: { status: "signed-out" },
				},
			};
		}
		return { sources: [] };
	});
	render(createElement(IndependentSettingsEntry, { t: (key) => en[key] }));
	expect(screen.queryByRole("dialog")).toBeNull();

	act(() => {
		window.dispatchEvent(new CustomEvent("usage-stats:open-settings", { detail: { tab: "gateway" } }));
	});

	const dialog = await screen.findByRole("dialog");
	const selected = within(dialog)
		.getAllByRole("tab")
		.filter((tab) => tab.getAttribute("aria-selected") === "true");
	expect(selected.map((tab) => tab.textContent)).toEqual([expect.stringContaining(en.tabAccounts)]);
	expect(within(dialog).queryByRole("tab", { name: /gateway/i })).toBeNull();
	expect(within(within(dialog).getByRole("tabpanel")).getByText("accounts fixture")).toBeTruthy();
});
