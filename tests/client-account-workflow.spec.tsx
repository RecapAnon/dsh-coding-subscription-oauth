/** @vitest-environment jsdom */
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProviderCard, type ProviderCardProps } from "../src/client/components/ProviderCard.tsx";
import { ACCOUNT_LABEL_MAX_LENGTH, ACCOUNT_LIMIT, PROVIDERS } from "../src/client/constants.ts";
import { orderedLoginMethods } from "../src/client/display.ts";
import { en, zh } from "../src/client/locales.ts";
import { OAUTH_ACCOUNT_LABEL_MAX_LENGTH, OAUTH_MAX_ACCOUNTS } from "../src/store.ts";

afterEach(cleanup);
const signedIn = { status: "signed-in" as const, provider: "kimi" as const, route: "kimi", displayName: "Kimi", loginMethods: ["browser" as const], recommendedLoginMethod: "browser" as const,
	models: ["model-a"], available: ["model-a", "model-b"], selected: ["model-a"], accounts: [{id:"account-a",expires:2_000_000_000_000}], activeAccountId:"account-a" };
function props(): ProviderCardProps {
	return { t: (key) => en[key], definition: PROVIDERS.find((item) => item.slug === "kimi")!, providerStatus: signedIn,
		busy:false,sourcesBusy:false,remote:false,codeInput:"",popupBlocked:false,expanded:true,source:undefined,showUsage:false,usage:undefined,usageError:undefined,usageLoading:false,
		onSignIn:vi.fn(),onSignOut:vi.fn(),onCancelLogin:vi.fn(),onSubmitCode:vi.fn(),onCodeChange:vi.fn(),onToggleExpanded:vi.fn(),onPreviewSource:vi.fn(),onSaveModels:vi.fn(async () => undefined),onSetDefaultAccount:vi.fn(),onRemoveAccount:vi.fn(async () => true),onRenameAccount:vi.fn(async (): Promise<string | undefined> => undefined),onRetryStatus:vi.fn() };
}
it("login initializes model choices; subsequent background refresh preserves edited choices", () => {
	const options=props();
	const view=render(createElement(ProviderCard,{...options,providerStatus:{...signedIn,status:"signed-out",available:[],selected:[],models:[]}}));
	view.rerender(createElement(ProviderCard,options));
	expect((screen.getByRole("checkbox",{name:"model-a"}) as HTMLInputElement).checked).toBe(true);
	fireEvent.click(screen.getByRole("checkbox",{name:"model-a"}));
	view.rerender(createElement(ProviderCard,{...options,providerStatus:{...signedIn,selected:["model-a","model-b"]}}));
	expect((screen.getByRole("checkbox",{name:"model-a"}) as HTMLInputElement).checked).toBe(false);
	expect((screen.getByRole("checkbox",{name:"model-b"}) as HTMLInputElement).checked).toBe(false);
});
it("failed selection save retains the draft and an explicit empty selection", async () => {
	const options=props();options.onSaveModels=vi.fn(async () => "storage failed");
	render(createElement(ProviderCard,options));
	fireEvent.click(screen.getByRole("button",{name:en.deselectAll}));
	fireEvent.click(screen.getByRole("button",{name:en.applyModelDraft}));
	await screen.findByText("storage failed");
	expect(options.onSaveModels).toHaveBeenCalledWith([],"selected");
	expect((screen.getByRole("checkbox",{name:"model-a"}) as HTMLInputElement).checked).toBe(false);
});
it("reauthorization passes the chosen account after explicit confirmation", async () => {
	const options=props();render(createElement(ProviderCard,options));
	fireEvent.click(screen.getByRole("button",{name:en.accountReauthorize}));
	expect(options.onSignIn).not.toHaveBeenCalled();
	fireEvent.click(screen.getAllByRole("button",{name:/Authorize again ·/})[0]!);
	await waitFor(() => expect(options.onSignIn).toHaveBeenCalledWith(expect.any(String),"account-a"));
});

it("preserves account management and the failed operation through a status refresh", () => {
 const options=props();const view=render(createElement(ProviderCard,options));
 view.rerender(createElement(ProviderCard,{...options,providerStatus:{...signedIn,status:"error",message:"storage read failed"}}));
 expect(screen.getByText("storage read failed")).toBeTruthy();
 expect(screen.getByRole("button",{name:en.accountReauthorize})).toBeTruthy();
 view.rerender(createElement(ProviderCard,{...options,providerStatus:{...signedIn,operationError:"authorization expired"}}));
 expect(screen.getByText("authorization expired")).toBeTruthy();
 expect(screen.getByRole("button",{name:en.accountReauthorize})).toBeTruthy();
});

const interpolate = (key: keyof typeof en, params?: Record<string, unknown>): string =>
	en[key].replace(/\{(\w+)\}/gu, (_match, name: string) => String(params?.[name] ?? `{${name}}`));
function account(index: number, label?: string) {
	return { id: `account-${String(index)}`, expires: 2_000_000_000_000, ...(label === undefined ? {} : { label }) };
}
function withAccounts(count: number): ProviderCardProps {
	const options = props();
	options.t = interpolate;
	options.providerStatus = {
		...signedIn,
		accounts: Array.from({ length: count }, (_value, index) => account(index + 1)),
		activeAccountId: "account-1",
	};
	return options;
}

it("adds an account through the existing add-mode sign-in without a target account", () => {
	const options = withAccounts(1);
	render(createElement(ProviderCard, options));
	const add = screen.getByRole("button", { name: en.accountAdd }) as HTMLButtonElement;
	expect(add.disabled).toBe(false);
	expect(add.getAttribute("aria-describedby")).toBe("coding-oauth-add-account-hint-kimi");
	expect(document.getElementById("coding-oauth-add-account-hint-kimi")?.textContent).toBe(en.accountAddHint);
	fireEvent.click(add);
	expect(options.onSignIn).toHaveBeenCalledTimes(1);
	const call = vi.mocked(options.onSignIn).mock.calls[0];
	expect(call).toEqual([orderedLoginMethods(options.definition, false)[0]]);
});

it("offers Add account on every provider card that signs in through the shared flow", () => {
	for (const definition of PROVIDERS) {
		const options = withAccounts(1);
		options.definition = definition;
		const view = render(createElement(ProviderCard, options));
		expect(screen.getByRole("button", { name: en.accountAdd })).toBeTruthy();
		view.unmount();
	}
});

it("disables Add account at the account cap with an explanatory hint", () => {
	expect(ACCOUNT_LIMIT).toBe(OAUTH_MAX_ACCOUNTS);
	const options = withAccounts(ACCOUNT_LIMIT);
	render(createElement(ProviderCard, options));
	const add = screen.getByRole("button", { name: en.accountAdd }) as HTMLButtonElement;
	expect(add.disabled).toBe(true);
	expect(document.getElementById("coding-oauth-add-account-hint-kimi")?.textContent).toBe(
		interpolate("accountAddLimitHint", { max: OAUTH_MAX_ACCOUNTS }),
	);
	fireEvent.click(add);
	expect(options.onSignIn).not.toHaveBeenCalled();
});

it("disables Add account while busy or while a removal is being confirmed, and hides it while signing in", () => {
	const options = withAccounts(2);
	const view = render(createElement(ProviderCard, { ...options, busy: true }));
	expect((screen.getByRole("button", { name: en.accountAdd }) as HTMLButtonElement).disabled).toBe(true);
	expect(screen.getByText(en.accountAddBusyHint)).toBeTruthy();
	view.rerender(createElement(ProviderCard, options));
	expect((screen.getByRole("button", { name: en.accountAdd }) as HTMLButtonElement).disabled).toBe(false);
	fireEvent.click(screen.getAllByRole("button", { name: en.accountRemove })[1]!);
	expect((screen.getByRole("button", { name: en.accountAdd }) as HTMLButtonElement).disabled).toBe(true);
	view.rerender(
		createElement(ProviderCard, {
			...options,
			providerStatus: { ...signedIn, status: "signing-in", method: "browser", url: "https://auth.example.com/a" },
		}),
	);
	expect(screen.queryByRole("button", { name: en.accountAdd })).toBeNull();
});

it("shows the label when present and the account id otherwise", () => {
	const options = withAccounts(0);
	options.providerStatus = {
		...signedIn,
		accounts: [account(1, "Work"), { ...account(2), accountId: "provider-identity" }],
		activeAccountId: "account-1",
	};
	render(createElement(ProviderCard, options));
	const rows = document.querySelectorAll("[data-account-id]");
	expect(rows[0]?.textContent).toContain("Work");
	expect(rows[0]?.textContent).toContain("account-1");
	expect(rows[1]?.textContent).toContain("account-2");
	expect(rows[1]?.textContent).not.toContain("provider-identity");
});

it("renames inline with the keyboard and returns focus to the Rename button", async () => {
	const options = withAccounts(2);
	render(createElement(ProviderCard, options));
	const trigger = screen.getByRole("button", { name: `${en.accountRename} · account-2` });
	fireEvent.click(trigger);
	const input = screen.getByRole("textbox", { name: interpolate("accountRenameLabel", { account: "account-2" }) });
	expect(document.activeElement).toBe(input);
	fireEvent.change(input, { target: { value: "  Personal " } });
	fireEvent.keyDown(input, { key: "Enter" });
	await waitFor(() => expect(options.onRenameAccount).toHaveBeenCalledWith("account-2", "  Personal "));
	await waitFor(() =>
		expect(document.activeElement).toBe(screen.getByRole("button", { name: `${en.accountRename} · account-2` })),
	);
	expect(screen.queryByRole("textbox", { name: /Name for account/u })).toBeNull();
});

it("announces a rename failure, keeps the editor open, and cancels with Escape", async () => {
	const options = withAccounts(1);
	options.onRenameAccount = vi.fn(async () => "label must be at most 64 characters");
	render(createElement(ProviderCard, options));
	fireEvent.click(screen.getByRole("button", { name: `${en.accountRename} · account-1` }));
	const input = screen.getByRole("textbox", { name: /Name for account account-1/u });
	fireEvent.change(input, { target: { value: "x".repeat(65) } });
	fireEvent.click(screen.getByRole("button", { name: en.accountRenameSave }));
	const alert = await screen.findByRole("alert");
	expect(alert.textContent).toBe("label must be at most 64 characters");
	expect(input.getAttribute("aria-invalid")).toBe("true");
	expect(input.getAttribute("aria-describedby")).toContain(alert.id);
	fireEvent.keyDown(input, { key: "Escape" });
	await waitFor(() =>
		expect(document.activeElement).toBe(screen.getByRole("button", { name: `${en.accountRename} · account-1` })),
	);
	expect(screen.queryByRole("alert")).toBeNull();
});

it("prefills the current label so clearing it sends an empty name", async () => {
	const options = withAccounts(0);
	options.providerStatus = { ...signedIn, accounts: [account(1, "Work")], activeAccountId: "account-1" };
	render(createElement(ProviderCard, options));
	fireEvent.click(screen.getByRole("button", { name: `${en.accountRename} · Work` }));
	const input = screen.getByRole("textbox", { name: /Name for account account-1/u }) as HTMLInputElement;
	expect(input.value).toBe("Work");
	fireEvent.change(input, { target: { value: "" } });
	fireEvent.keyDown(input, { key: "Enter" });
	await waitFor(() => expect(options.onRenameAccount).toHaveBeenCalledWith("account-1", ""));
});

it("disables Rename while busy", () => {
	render(createElement(ProviderCard, { ...withAccounts(1), busy: true }));
	expect((screen.getByRole("button", { name: `${en.accountRename} · account-1` }) as HTMLButtonElement).disabled).toBe(
		true,
	);
});

it("sign-out confirmation names every saved account only when several exist", () => {
	const single = withAccounts(1);
	const view = render(createElement(ProviderCard, single));
	fireEvent.click(screen.getByRole("button", { name: en.logout }));
	expect(screen.getByText(en.logoutConfirmHint)).toBeTruthy();
	view.unmount();
	const multiple = withAccounts(3);
	render(createElement(ProviderCard, multiple));
	fireEvent.click(screen.getByRole("button", { name: en.logout }));
	const text = interpolate("logoutConfirmHintMultiple", { count: 3 });
	expect(text).toContain("All 3 saved accounts");
	expect(screen.getByText(text)).toBeTruthy();
	expect(screen.queryByText(en.logoutConfirmHint)).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: en.logoutConfirmAction }));
	expect(multiple.onSignOut).toHaveBeenCalledTimes(1);
});

it("ships English and Chinese copy for every new account string and pins the label limit", () => {
	expect(ACCOUNT_LABEL_MAX_LENGTH).toBe(OAUTH_ACCOUNT_LABEL_MAX_LENGTH);
	for (const key of [
		"accountAdd",
		"accountAddHint",
		"accountAddLimitHint",
		"accountAddBusyHint",
		"accountRename",
		"accountRenameLabel",
		"accountRenameHint",
		"accountRenameSave",
		"logoutConfirmHintMultiple",
	] as const) {
		expect(en[key].length).toBeGreaterThan(0);
		expect(zh[key].length).toBeGreaterThan(0);
		expect(zh[key]).not.toBe(en[key]);
	}
	expect(en.logoutConfirmHintMultiple).toContain("{count}");
	expect(zh.logoutConfirmHintMultiple).toContain("{count}");
	expect(zh.accountAddLimitHint).toContain("{max}");
});
it("shows the account list, Rename and Add account on a collapsed signed-in card without the model picker", () => {
	const options = withAccounts(2);
	render(createElement(ProviderCard, { ...options, expanded: false }));
	const list = document.querySelector('[data-accounts-list="kimi"]');
	expect(list).not.toBeNull();
	expect(list?.querySelectorAll("[data-account-id]")).toHaveLength(2);
	expect(screen.getByRole("button", { name: `${en.accountRename} · account-1` })).toBeTruthy();
	expect(screen.getByRole("button", { name: en.accountAdd })).toBeTruthy();
	expect(screen.getAllByRole("button", { name: en.accountRemove })).toHaveLength(2);
	expect(screen.getByRole("button", { name: en.accountSetDefault })).toBeTruthy();
	expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
	expect(document.getElementById("coding-oauth-models-kimi")).toBeNull();
	const toggle = document.getElementById("coding-oauth-models-toggle-kimi");
	expect(toggle?.getAttribute("aria-expanded")).toBe("false");
	expect(toggle?.hasAttribute("aria-controls")).toBe(false);
});

it("keeps only the model picker behind Models when the card is expanded", () => {
	const options = withAccounts(1);
	render(createElement(ProviderCard, { ...options, expanded: true }));
	const region = document.getElementById("coding-oauth-models-kimi");
	expect(region).not.toBeNull();
	const toggle = document.getElementById("coding-oauth-models-toggle-kimi");
	expect(toggle?.getAttribute("aria-expanded")).toBe("true");
	expect(toggle?.getAttribute("aria-controls")).toBe("coding-oauth-models-kimi");
	expect(region?.querySelectorAll('input[type="checkbox"]')).toHaveLength(2);
	expect(region?.querySelector("[data-accounts-list]")).toBeNull();
	expect(document.querySelector('[data-accounts-list="kimi"]')).not.toBeNull();
	expect(screen.getByRole("button", { name: en.accountAdd })).toBeTruthy();
});

it("renders no account list on a signed-out card and keeps the sign-in buttons", () => {
	const options = withAccounts(0);
	options.providerStatus = { ...signedIn, status: "signed-out", accounts: [], activeAccountId: "" } as never;
	render(createElement(ProviderCard, { ...options, expanded: false }));
	expect(document.querySelector("[data-accounts-list]")).toBeNull();
	expect(screen.queryByRole("button", { name: en.accountAdd })).toBeNull();
	expect(screen.queryByRole("button", { name: new RegExp(`^${en.accountRename}`, "u") })).toBeNull();
	const login = document.getElementById("coding-oauth-login-kimi") as HTMLButtonElement | null;
	expect(login).not.toBeNull();
	expect(login?.disabled).toBe(false);
	fireEvent.click(login!);
	expect(options.onSignIn).toHaveBeenCalledWith(orderedLoginMethods(options.definition, false)[0]);
});