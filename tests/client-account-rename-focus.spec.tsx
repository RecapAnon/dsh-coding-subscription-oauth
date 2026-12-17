/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ACCOUNTS_RENAME_PATH, STATUS_PATH } from "../src/client/constants.ts";
import { GrokBuildSettings } from "../src/client/GrokBuildSettings.tsx";
import { en } from "../src/client/locales.ts";

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/client/api.ts", async () => ({
	...(await vi.importActual<typeof import("../src/client/api.ts")>("../src/client/api.ts")),
	jsonRequest: mocks.request,
}));
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function bySelector<T extends Element>(selector: string): T {
	const element = document.querySelector<T>(selector);
	if (element === null) throw new Error(`${selector} not rendered`);
	return element;
}
function byId<T extends Element>(id: string): T {
	return bySelector<T>(`#${id}`);
}

const claudeSignedIn = {
	status: "signed-in",
	provider: "claude",
	route: "claude-code-oauth",
	displayName: "Claude Code",
	loginMethods: ["browser"],
	recommendedLoginMethod: "browser",
	models: ["model-a"],
	available: ["model-a"],
	selected: ["model-a"],
	accounts: [{ id: "acct-0000000000000001", expires: 2_000_000_000_000 }],
	activeAccountId: "acct-0000000000000001",
};

const REJECTION = "label must not contain invisible or control characters";

/** Render the real settings page (real busyProvider flow) and open the rename editor for the Claude account. */
async function openRenameEditor(): Promise<{ input: HTMLInputElement; rejectRename: () => void }> {
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response("{}", { status: 404 })),
	);
	let reject: ((error: Error) => void) | undefined;
	mocks.request.mockImplementation(async (path: string) => {
		if (path === STATUS_PATH)
			return {
				uiOwner: "standalone",
				accessMode: "loopback",
				providers: {
					grok: { status: "signed-out" },
					codex: { status: "signed-out" },
					kimi: { status: "signed-out" },
					claude: claudeSignedIn,
				},
				antigravity: { installed: false, route: "agy", management: "cli" },
				opencodeGo: { active: false, lastCall: "no-call", updatedAt: null },
			};
		if (path === ACCOUNTS_RENAME_PATH)
			return new Promise((_resolve, rejectRequest) => {
				reject = rejectRequest;
			});
		return { sources: [] };
	});
	render(createElement(GrokBuildSettings, { t: (key) => en[key] }));
	// jsdom 30 throws while cloning these styled buttons inside Testing Library role queries, so query the DOM directly.
	const claudeTab = await waitFor(() => {
		const tab = [...document.querySelectorAll<HTMLButtonElement>("[role=tab]")].find((element) =>
			element.textContent?.includes("Claude"),
		);
		if (tab === undefined) throw new Error("Claude tab not rendered");
		return tab;
	});
	fireEvent.click(claudeTab);
	fireEvent.click(await waitFor(() => byId<HTMLButtonElement>("coding-oauth-models-toggle-claude")));
	fireEvent.click(
		await waitFor(() => bySelector<HTMLButtonElement>(`[aria-label="${en.accountRename} · acct-0000000000000001"]`)),
	);
	const input = (await screen.findByLabelText(/^Name for account/u)) as HTMLInputElement;
	await waitFor(() => expect(document.activeElement).toBe(input));
	return {
		input,
		rejectRename: () => {
			if (reject === undefined) throw new Error("rename request was not sent");
			reject(new Error(REJECTION));
		},
	};
}

it("returns keyboard focus to the name input after the server rejects a rename", async () => {
	const { input, rejectRename } = await openRenameEditor();
	fireEvent.change(input, { target: { value: "Work\u202E" } });
	fireEvent.keyDown(input, { key: "Enter" });

	await waitFor(() => expect(input.readOnly).toBe(true));
	// jsdom does not move focus off an element when it becomes disabled, so the activeElement check below cannot
	// catch a disabled input; this `disabled === false` assertion is the real guard that focus is kept while saving.
	expect(input.disabled).toBe(false);
	expect(input.getAttribute("aria-busy")).toBe("true");
	expect(document.activeElement).toBe(input);
	expect(mocks.request).toHaveBeenCalledWith(ACCOUNTS_RENAME_PATH, "POST", {
		provider: "claude",
		accountId: "acct-0000000000000001",
		label: "Work\u202E",
	});
	rejectRename();

	const alert = await screen.findByText(REJECTION);
	expect(alert.getAttribute("role")).toBe("alert");
	await waitFor(() => expect(input.readOnly).toBe(false));
	expect(input.getAttribute("aria-busy")).toBeNull();
	expect(input.getAttribute("aria-invalid")).toBe("true");
	await waitFor(() => expect(document.activeElement).toBe(input));
	expect(input.value).toBe("Work\u202E");
});

it("moves focus from the Save button back to the name input after a rejected rename", async () => {
	const { input, rejectRename } = await openRenameEditor();
	fireEvent.change(input, { target: { value: "Work\u202E" } });
	const save = [...document.querySelectorAll<HTMLButtonElement>("[data-account-id] button")].find(
		(button) => button.textContent === en.accountRenameSave,
	);
	if (save === undefined) throw new Error("Save button not rendered");
	save.focus();
	expect(document.activeElement).toBe(save);
	fireEvent.click(save);

	await waitFor(() => expect(save.disabled).toBe(true));
	rejectRename();
	await screen.findByText(REJECTION);
	await waitFor(() => expect(save.disabled).toBe(false));
	// jsdom leaves focus on the Save button even while it is disabled, so focus lands in the input only
	// because the component moves it there explicitly after the failure.
	await waitFor(() => expect(document.activeElement).toBe(input));
});
