# Changelog

All notable changes to `dsh-coding-subscription-oauth` are documented here, following the release loop in `docs/00-project-rules.md`. Format: [Keep a Changelog](https://keepachangelog.com/en/1.0.0/). Versioning follows [SemVer](https://semver.org/).

## Unreleased

### Added

- Show Claude Code (Pro/Max/Team) quota. The plugin reads `GET https://api.anthropic.com/api/oauth/usage` (the endpoint Claude Code's own usage view reads) with the subscription OAuth token and the `oauth-2025-04-20` beta header, caches it for 60 seconds per account, retries once with a refreshed token after a 401, and reduces it to 5-hour, weekly and per-model weekly windows. The endpoint is not part of Anthropic's public API, so the parser accepts both the `limits[]` meter list and the older `five_hour`/`seven_day` objects and skips anything else rather than inventing numbers. Extra-usage spending (`spend`) is reported only while the account has it turned on. The quota is also served on the new owner-only `GET /plugins/dsh-grok-build/claude/usage` route (active account). No token, account id or raw vendor body is returned or logged.
- Show quota for every signed-in Codex, Kimi Code and Claude Code account, not only the active one. Each provider share of the owner-only aggregate `GET /plugins/dsh-grok-build/oauth/usage` now carries `accounts: [{ id, active, usage | error }]` next to the unchanged `supported` and active-account `usage`; one failing account reports its own error instead of hiding the others. Each account's quota is read with that account's own token. When the token is about to expire, the plugin refreshes it through the provider's OAuth refresh under the credential file lock and writes the result back to that account only; the active account never changes. Signing in, switching, removing or importing an account clears the cached quota.
- Show quota the way the providers do. Every account row on the Codex, Kimi Code and Claude Code cards (active and inactive) lists each window with a label ("5-hour limit", "Weekly limit", "Weekly limit · Fable"), a bar, "N% used" and "Resets in 2h 14m" (local date and time on hover), plus credits, balance or Claude extra usage when reported, or that account's own error. The collapsed card summary reads "5h 12% · Wk 79%" instead of an unlabeled "Used 12%". The status-bar pill names its windows the same way ("Claude 5h 12% · Wk 79%") and its panel lists every account per provider with its reset times. Settings loads all quota with one request to `GET /oauth/usage` and reloads it when an account is added, removed or switched. Card and pill bars both turn amber at 75% and red at 90%.

### Changed

- Quota is always shown: the `codexUsage` capability switch ("Show Codex quota") is removed, so Codex behaves like Kimi Code and Claude Code, and the status-bar pill and account cards no longer disagree about it. A `codexUsage` key saved in an existing profile is ignored on read; the capability API rejects it on write.

### Note

- Reading quota for an inactive account can refresh that account's OAuth token. If the same sign-in is also used by an official CLI (for example after a manual CLI Pull), that CLI may then need to refresh or sign in again, as already happens for the active account.
## v0.9.0 - 2026-12-17

### Removed

- **Breaking:** remove the opt-in local API gateway. This removes the isolated loopback `node:http` server and its `/healthz`, `/v1/models`, `/v1/chat/completions`, `/v1/responses` and `/v1/messages` endpoints, the OpenCode Go gateway route for external tools (`coding-opencode-go/<model>`, legacy `opencode-go/<model>`, with `x-opencode-session`), the Settings **Gateway** tab and its owner routes `/plugins/dsh-grok-build/gateway`, `/gateway/reveal` and `/gateway/rotate`, and the `status` CLI warning that probed the gateway's `/healthz`. The gateway degraded output on several providers: it dropped block-array system prompts, images, `temperature`, `max_tokens` and `tool_choice`, forced Claude thinking off, ignored Kimi's reasoning level, dropped tool calls from streaming `/v1/messages`, ignored the Responses `instructions` and `reasoning` fields, rejected requests that carried tool-call history, and reported zero usage. It is removed rather than fixed.
- The native DSH model routes (`grok-build`, `codex-oauth`, `codex-oauth-fast`, `kimi-code-oauth`, `claude-code-oauth`) and the OpenCode Go connection in **Accounts & Models** never went through the gateway and are unchanged.
- An old `gateway:` block in the plugin config still loads: it is ignored, no listener starts, and the plugin logs one warning that the gateway was removed. The gateway's state file `$DSH_HOME/.coding-oauth-gateway.json` (Bearer key, port, enabled flag and OpenCode Go route) is no longer read, migrated or deleted; delete it yourself once no external tool needs it.
- The plugin no longer imports the `gateway-protocol` subpath of `dsh-coding-oauth-core`; the `0.1.2` pin and `coreAbi` are unchanged.
- Drop the unreleased gateway fixes for aggregated non-streaming chat completions, replayed tool-call argument typing and Grok streaming through the gateway; they never shipped and their code is gone.

### Added

- Add and name subscription accounts from Settings. Each expanded provider card (Grok, Codex, Kimi, Claude Code) has an **Add account** action that starts the existing add-mode sign-in, so the new account is stored next to the others without becoming the default; it is hidden while a sign-in is running; disabled with a hint at the 8-account cap or while another account action runs. Each account row has an inline **Rename** that sets or clears the existing optional `label` through the new owner-only `POST /oauth/accounts/rename` route (trimmed, 1-64 characters, no control or invisible formatting characters such as bidi overrides, zero-width characters or line separators; an empty name clears the label). The credential file format is unchanged. When several accounts are saved, the sign-out confirmation now states that all of them will be removed and points to per-account **Remove**; sign-out behaviour is unchanged.
- Verify against DeepSeek Harness `0.3.0-rc.2`: the exact BOM pins `@deepseek-ai/dsh-*@0.3.0-rc.2`, `@deepseek-ai/cordis@4.2.0`, `@deepseek-ai/schemastery@3.20.0`, `@earendil-works/pi-ai@1.10.0`, and React `19.3.1`; DSH peers accept `^0.3.0-rc.2`, and `0.3.0-rc.1` is recorded as an unverified candidate.
- Add GPT-6.3 Astra (`gpt-6.3-astra`, extending `gpt-6-astra`) to the Codex provider with text/image input (the API's audio input is not representable in the catalog), 1,050,000-token context, 128K output, reasoning efforts `low` through `max` (`off` sends no effort), and published API price estimates including long-context rates (`$8`/`$40` per MTok, `$0.40` cache read, `$10` cache write; above 272K input `$16`/`$60`, `$0.80`, `$20`).
- Add GPT-6.2 Astra (`gpt-6.2-astra`, extending `gpt-6-astra`) and GPT-6.2 Sol (`gpt-6.2-sol`, extending `gpt-6-sol`) to the Codex provider with text/image input, 1,050,000-token context, 128K output, reasoning efforts `low` through `max` (the API rejects `none`, so `off` sends no effort), and published API price estimates including long-context rates (Astra `$8`/`$40` per MTok, `$0.40` cache read, `$10` cache write; Sol `$2`/`$10`, `$0.10`, `$2.50`).
- Add Claude Fable 5.2 (`claude-fable-5-2`, extending `claude-fable-5-1`) as a reviewed Claude Code model addition: 1M context, 128K output, always-on adaptive thinking with five effort levels, no `temperature`/`top_p`/`top_k`, and published API price estimates (`$8`/`$40` per MTok, `$0.20` cache read, `$10` 5-minute cache write).
- Add GPT-6.1 Terra (`gpt-6.1-terra`) to the Codex provider with text/image input, 1,050,000-token context, 128K output, reasoning efforts from `none` through `max`, and published API price estimates including long-context rates.

- Verify against DeepSeek Harness `0.2.0-rc.2`: the exact BOM now pins `@deepseek-ai/dsh-*@0.2.0-rc.2`, `@deepseek-ai/cordis@4.0.4`, `@deepseek-ai/schemastery@3.18.4`, and `@earendil-works/pi-ai@0.87.1`, so the host compatibility gate accepts the plugin again.
- Serve the capability flags as a volatile plugin Config field (`capabilities`) addressed by the composed profile entry id. DSH 0.2.x removed the dynamic `settings.register()` namespace, so reads come from the live volatile section and writes go through the entry form model (`describe`/`mutate`), persisting into the profile's `cordis.patch.yml`; the 0.1.x register path is unchanged.
- Add Claude Haiku 5.5 (`claude-haiku-5-5`, extending `claude-haiku-4-5`) as a reviewed Claude Code model addition: 1M context, 128K output, adaptive thinking with five effort levels, and no `temperature` (only `1` is accepted). API price estimates use the conservative long-context tier.

### Fixed

- Show the account list (Set default, Authorize again, Rename, Remove and **Add account**) on every signed-in provider card without opening **Models**; that button now only reveals the model picker. Previously the whole account list was hidden until the card was expanded, so Add account was hard to find.
- Keep the legacy `./invariant` companion self-contained after DSH 0.3 removed `@deepseek-ai/dsh-invariants`, and remove the retired package from the tested BOM and peers.
- Preserve plugin-owned `LlmError` codes (`INVALID_ARGS`, `OPENCODE_SESSION_CONFLICT`, `REGION_OPT_IN_REQUIRED`, `MISSING_SESSION`) through `LlmError.fromFailure`, the public path DSH 0.3 introduced when it narrowed the constructor to built-in failure codes.
- Resolve the shared coding-OAuth scope and browser account-entry root through Cordis `Context.root` instead of the removed `context.root` property, and validate Imagine API keys with `dsh-credentials.normalizeApiKey` after DSH 0.3 removed `assertUsableApiKey`.
- Supply the image-count limits (`maxRequestImages`, `imageOffloadCountQuantum`, `requestImageBudgetCount`) required by `ResolvedPiAiProviderProfile` in `dsh-llm-pi-ai` 0.3.
- Listen for `settings/document-updated` instead of the removed `settings/updated` event when reinjecting the OpenCode Go credential.
- Update the React client and test fixtures for React 19.3.1 and pi-ai 1.10.0 (initial `useRef` value, fixed low request-level effort, native Codex catalog).
- Omit `piProvider` from a resolved pi-ai provider profile instead of passing an explicit `undefined`, which `exactOptionalPropertyTypes` rejects on `dsh-llm-pi-ai` 0.2.0-rc.2.
- Build provider-stream test contexts through `normalizeContext()` and report the attachment request version's exact `bytes`, so the new request-image budget guard sees a real size instead of demanding an offload.
- Reconcile capability settings on DSH 0.2.x when the host emits `settings/document-updated` for the owning profile entry, which it does on host settings writes and reads (including reads made from inside `settings.describe()`): the live capability runtime is refreshed, coalesced per microtask, with other entries ignored and the listener released with the settings bridge. A change first observed by a plain snapshot read is still published to runtime listeners. The owning entry id is read from the loader entry on the plugin context when that entry is this plugin's own, falling back to `llm-grok-build-oauth`. As defence in depth, the capability controller also rejects an `expectedRevision` that is not a non-negative integer; the HTTP route already returned `400` for one.
- Accept a range of DSH hosts instead of one exact build. Every `@deepseek-ai/dsh-*` peer was pinned to the exact version `0.1.1-rc.2`, and DSH evaluates peers at profile startup with `semver.satisfies(runtimeVersion, range, { includePrerelease: true })` against the **runtime** version. The pin therefore meant "only dsh 0.1.1-rc.2", so dsh `0.1.7-rc.2` refused to start the plugin until a human ran `dsh plugin allow-version`. Peers now declare the shared `supportedDshRange` (`^0.1.1-rc.2`), which covers the whole `0.1` line and stops at `0.2.0`.
- Omit `piProvider` instead of assigning `undefined`. `dsh-llm-pi-ai` made `ResolvedPiAiProviderProfile.piProvider` optional, which fails under `exactOptionalPropertyTypes`.

### Changed

- Re-verify the BOM against DSH `0.1.7-rc.2`: `@deepseek-ai/dsh-*` `0.1.7-rc.2`, `@deepseek-ai/cordis` `4.0.4`, `@deepseek-ai/schemastery` `3.18.4`, `@earendil-works/pi-ai` `0.85.1` (the stale `0.84.2` override in `pnpm-workspace.yaml` conflicted with the host's `^0.85.1`).
- Split the compatibility contract: `compatibility/dsh-bom.json` and `devDependencies` keep exact tested versions, while `peerDependencies` carry the accepted host range. `build/verify-dsh-bom.mjs` and `build/verify-release.mjs` now reject an exact DSH peer pin rather than requiring one, and `tests/compatibility.spec.ts` guards against a regression.
- Update the `adapter.spec.ts` image fixture to the `ImageRequestTarget` / `RequestImageAttachment` contract, asserting the projected `2048x2048` target so the route's pixel budget stays covered.
- Fold the OpenCode Go connection card by default: a native "Edit connection / Hide connection details" toggle (`aria-expanded`/`aria-controls`) reveals the provider id hint and connection form, while the folded card shows the call status and a model-count summary. Folded details stay mounted, so unsaved drafts and pending actions survive, and the error alert keeps its retry button while folded. The card title is now an `h3` that names the card, matching the sibling provider cards (adapted from upstream `93558ab`).

## v0.8.5 - 2026-09-15

### Fixed

- Map OpenCode Go `RegionError` to `region-opt-in-required` so region opt-in failures surface a clear action (`#47`).
- Lock DeepSeek model ids on the Go path so they stay isolated from the official DeepSeek provider catalog (`#46`).

## v0.8.4 - 2026-09-15

### Fixed

- CLI OAuth import reads v2 multi-account destination stores instead of treating them as unreadable (`#48`).
- Grok CLI credential pull refreshes an expired access token before commit so import no longer lands a stale session (`#48`).

## v0.8.3 - 2026-09-13

### Fixed

- Isolate `coding-opencode-go` from DSH-native OpenCode Go so Subscription owns a dedicated provider catalog, connection flow, and gateway route (`#45`).

## v0.8.2 - 2026-09-13

Promotes the `0.8.2-rc.1` repair candidate (npm `next`) to the stable `latest` channel, and folds the post-RC build/CI fixes on `main`.

- 修复设置草稿冲突、空模型集合持久化、多账户默认与定向重新授权。
- Go 连接复用凭据引用、保留模型配置并明确协议及流终态；兼容层保持真实会话关联。
- 整合账户入口与高级能力，修正用量空状态；外部网关采用前缀路由、独立上游凭据和迁移预览。
- [使用、迁移、回退和验证边界](docs/repair-candidate.md)。

### Added

- 为 Codex 图片生成和编辑工具提供运行中、错误、空结果和图片预览状态，并复用宿主安全媒体加载能力。

### Fixed

- Co-install no longer shows two identically labeled "Accounts & Models" / 账户与模型 settings entries: the browser half registers its own section only when the Usage Center hub's client is absent from the page (`window.__DSH_BOOT__.entries`). The hub always publishes the single complete surface when it is installed, and this plugin's standalone entry returns whenever hub is not part of the page. The check has to run inside the plugin's own apply window because a settings-section registration performed after that window never reaches the settings registry.
- Stabilize cross-platform release artifact paths and client source map paths in the published bundle.
- Release workflow accepts candidate versions on the npm `next` channel; rc2 compatibility smoke validates the installed candidate from the package manifest.

## v0.8.1 - 2026-09-11

### Changed

- When co-installed with and managed by Usage Center (`uiOwner === "hub"`), the compact placeholder button now directly dispatches `usage-stats:open-settings` with `{ detail: { tab: "accounts" } }` and is relabeled "Manage subscription accounts" (管理订阅账号), taking operators straight to Settings → Subscription accounts. Note: requires `dsh-hub-oauth-gateway >= 1.10.0`.

## v0.8.0 - 2026-09-11

### Added

- Opt-in **OpenCode Go** chat compatibility on the local gateway (`gateway.opencodeGo.enabled`, default off): when enabled, `POST /v1/chat/completions` is forwarded to pinned `https://opencode.ai/zen/go/v1/chat/completions` with a sticky `x-opencode-session`, so clients that omit OpenCode session affinity (for example DSH / pi-ai style callers that hit `MissingSessionID`) can still chat through the loopback gateway. Toggle from the Gateway tab, YAML, or `PATCH` `{ "opencodeGoEnabled": true }`; set the gateway Bearer key to your OpenCode API key. No restart required.

### Documentation

- Document OpenCode Go compatibility in README locales, INSTALL, and architecture notes (session header priority, default-off behavior, and that this is not a public relay).

## v0.7.1 - 2026-09-10

### Fixed

- Initialize empty `modelErrors` on OAuth provider profiles so DSH `0.1.5-rc.1` model resolution no longer throws `Cannot read properties of undefined (reading 'get')` before a provider request (`#38`, thanks [@warc0s](https://github.com/warc0s) via #37).

## v0.7.0 - 2026-09-10

### Added

- Adopt Hub-aligned AuthDocument v2 multi-account store: read v1 and migrate under file lock, hard cap of 8 accounts, `upsertAccount` / `setActiveAccount` / `removeAccount` / `listAccounts` (token-free summaries).
- Minimal Accounts UI (zh-CN + en): list / set-default / remove on each signed-in provider card; status includes token-free `accounts` + `activeAccountId`; HTTP `…/oauth/accounts/set-active` and `…/oauth/accounts/remove` (`#30`).
- Record DeepSeek Harness `0.1.5-rc.1` as an **unverified** BOM candidate in `compatibility/dsh-bom.json` (verified pin remains `0.1.1-rc.2`).

### Changed

- Consume published `dsh-coding-oauth-core@0.1.2` helper subpaths (`http-json`, `grok-errors`, `kimi-errors`, `gateway-protocol`); remove the temporary `vendor/runtime-slice/` mirror and `src/runtime/` copies. Historical `src/*.ts` facades now re-export from npm core.
- Replace `pnpm run assert:runtime-slice` with `pnpm run assert:oauth-core` (version pin + subpath resolve).
- Drop `@deepseek-ai/dsh-client-runtime` from client Cordis inject / BOM / devDependencies; resolve `ClientContext` from `@deepseek-ai/cordis` so candidate host `0.1.5-rc.1` (no client-runtime package) does not leave a stale inject requirement.

### Documentation

- Update `docs/02-architecture.md` / `docs/02-architecture.zh-CN.md` for the published-core import path (no local runtime-slice mirror).
- Document verified vs candidate DSH BOM and the client-runtime inject change in `INSTALL.md`, `docs/03-dsh-alpha-smoke.md`, and README Requirements.

## v0.6.5 - 2026-09-02

### Fixed

- Restrict gateway key reveal/rotate to `accessMode === "loopback"`, matching the Settings UI which already hides those controls on ssh-tunnel and trusted-https-proxy.

### Changed

- Stop shipping `src/` in the npm `files` allowlist. Runtime remains the generated `lib/` bundle.
- Add `.nvmrc`, `pnpm run assert:node`, `release:inspect`, and `release:publish`. Cloud Agent verification is `pnpm run check` with optional Docker.

### Documentation

- Add `AGENTS.md` (cloud environment as the primary path; Docker optional; isolated `DSH_HOME`; operator-only npm publish).
- Align `CONTRIBUTING.md` and `docs/00-project-rules.md` so contributors are not Docker-only; Cursor Cloud / isolated `DSH_HOME` is the primary verification path.
- Localize community README upgrade banners (ja/ko/pt-BR/es/fr/de/ru) so they are not English-only under bilingual headings, keeping Cordis fix in `0.6.2+` and DSH `0.1.1-rc.2` facts accurate.

## v0.6.4 - 2026-08-29

- Pin Subscription, its shared core dependency, and both production/development dispatcher dependencies to `undici@7.29.0` with `dsh-coding-oauth-core@0.1.1`, preventing a co-installed Undici major split while preserving the proxy-store ABI and Grok Imagine's explicit pinned dispatcher.

### Documentation

- Correct the README upgrade callout so Cordis/DSH `0.1.1-rc.2` support is attributed to `0.6.2+`, and name `0.6.3` for default-off `codexImagesAnyModel`; add the any-model route-gate boundary sentence across README translations and an `INSTALL.md` `0.6.2` → `0.6.3` upgrade note.

## v0.6.3 - 2026-08-28

### Added

- Add a default-off `codexImagesAnyModel` capability that lets non-Codex model routes call Codex image generate/edit tools without bypassing Codex authentication, capability gates, current-session attachment ownership, or edit authorization.

### Fixed

- Clear `codexImagesAnyModel` in `normalizeCapabilitySettings` whenever resolved `codexImages` is false, so the any-model flag cannot remain on after images are disabled at the admit layer (UI cascade alone is insufficient).

### Documentation

- Align the Hub co-install matrix in `INSTALL.md` to `dsh-hub-oauth-gateway@1.10.0` with Subscription `0.6.3` and `dsh-coding-oauth-core@0.1.0`.
- Add a maintainer smoke checklist for new DeepSeek Harness releases in `CONTRIBUTING.md`, and point the open migration profile-verification todo at that checklist plus the green Docker `isolated-install` / `rc2-compatibility` sandbox evidence.
- Sync capability inventory lines to eight switches (`codexImagesAnyModel` included) across README translations and architecture docs; document editing the hardcoded DSH pin in `Dockerfile` for smoke builds.

## v0.6.2 - 2026-08-25

`0.6.1` was never published or packed; its unreleased changes are folded into this release.

### Fixed

- Probe optional DSH host services without eagerly reading Cordis properties, so a missing injection degrades safely instead of failing the complete plugin tree during startup.
- Require only `webServer` at plugin activation and register owner OAuth, capability, gateway, and import routes directly so optional services may arrive and leave independently.
- Inject rc.2-required pi-ai credential storage/auth context through the existing owner-locked OAuth files, fail closed for unknown provider writes, and retain image attachments under the provider request policy.

### Changed

- Verify the exact DeepSeek Harness `0.1.1-rc.2` BOM and resolve `dsh-coding-oauth-core@0.1.0` from npm rather than a sibling workspace path.

## v0.6.0 - 2026-08-22

### Added

- Add exact DSH BOM/client platform gates, host/client compatibility adapters, trusted remote owner policy, and shared `dsh-coding-oauth-core` owner election for standalone/Hub co-installation.

### Changed

- Redesign Provider management around summaries, local model drafts with batch apply, in-card CLI Pull preview, real Gateway models, explicit confirmations, retryable loading states, and compact Hub-owned co-install UI.
- Keep OAuth/Web ownership independent from optional LLM services and wait for required Web routes before reporting the standalone runtime active.

### Fixed

- Restore focus after CLI previews and logout confirmation, remove ARIA relationships to unmounted panels, and verify release client imports against the official DSH `PLATFORM_MODULES` contract.

## v0.5.8 - 2026-08-22

### Fixed

- Make the tag Release workflow idempotent for GitHub Releases (create or edit) and run npm provenance publish in a separate job so a pre-existing release no longer skips publishing.
- Skip npm publish when the exact version is already on the registry, then verify `npm view` matches the tag.
- Finish Settings theme polish: Gateway enable uses ToggleSwitch, OpenAI/Anthropic copy actions share CopyButton, snippet tabs get keyboard/ARIA parity, About gains a real heading and docs link, ProgressBar uses `button-info-fill`, and warn banners use warn-colored styling.

### Changed

- Relax Docker preview seed/`run-preview.sh` so they accept the installed `@deepseek-ai/dsh` version instead of a hard-coded `0.1.0-rc.6` pin.
- Extend `release.mjs` version checks to `INSTALL.md` and `README.zh-CN.md`.
- Document npm Trusted Publishing binding steps in `CONTRIBUTING.md`.

## v0.5.7 - 2026-08-22

### Fixed

- Make Settings primary CTAs, active step markers, and toggle thumbs follow DSH `button-primary-fill` + `label-primary-foreground` so dark theme (where brand-primary inverts to near-white) no longer renders white-on-white buttons (#13).
- Use readable `label-tertiary` for neutral badges/status dots instead of near-invisible `label-dimmed`, and correct the warn token spelling to `state-warn-primary`.

## v0.5.6 - 2026-08-19

### Fixed

- Relax Docker preview seed checks so `web-preview` images build against the current plugin version and installed DSH peer packages instead of hard-coded semver pins.
- Improve the settings screenshot capture script so isolated DSH preview overlays (Continue, internal testing notice, modal masks) are dismissed before opening **Settings → Coding OAuth**.

### Documentation

- Refresh Settings product screenshots under `media/` for the v0.5.5 UI redesign: segmented tabs with live hints, semantic status badges, sign-in step flow, toggle switches on Capabilities, and gateway quick-setup snippets on Gateway.
- Record npm publication confirmation for `dsh-coding-subscription-oauth@0.5.5` and keep README install commands on the latest release.

## v0.5.5 - 2026-08-19

### Changed

- Redesign the Coding OAuth Settings client: semantic status badges, segmented tabs with live hints, toggle switches for capabilities, sign-in step flow with copy actions, model search/filter controls, Codex usage progress bars, gateway quick-setup snippets (cURL / Python / IDE), skeleton pulse animations, and auto-dismiss success notices.

## v0.5.4 - 2026-08-19

### Changed

- Improve remote/headless Settings UX: prefer device-code CTAs on non-loopback hosts, collapse noisy per-card CLI-missing hints into one neutral tip, shorten Capabilities copy, move Antigravity onto Accounts, and enrich About with remote-login help plus plugin version.
- Load Gateway and Imagine status only when their tabs open; soft-fetch Capabilities when Codex is signed in so quota can still appear on Accounts.
- Split the Settings client into tab/components modules with display/parser Vitest coverage, and make `promote-release` resilient to overlay `EXDEV` renames.

### Documentation

- Refresh Settings product screenshots under `media/` for the remote-host Accounts tip, device-code-first CTAs, quieter CLI-missing banner, Gateway loopback hint, and shortened Capabilities copy; keep the three-column README gallery (Accounts / Gateway / Capabilities).
- Record previously unreleased screenshot gallery work (Accounts / Gateway / Capabilities under `media/`, three-column README layout) in this release.

## v0.5.3 - 2026-08-19

### Changed

- Raise the default OAuth route retry policy to 5 stacked exponential delays (5 s → 10 s → 20 s → 40 s → 80 s, ~155 s total, 10% jitter).
- Remap xAI “at capacity / high demand / priority processing / overloaded” finish messages to `RATE_LIMIT` so harness retries run instead of failing as `PI_AI_ERROR` when upstream `error.code` is null.

## v0.5.2 - 2026-08-18

### Documentation

- Make the published npm package the first installation path for normal users; keep GitHub and local-directory installs explicitly as development or fallback options.

## v0.5.1 - 2026-08-18

### Documentation

- Sync the English and translated READMEs with the v0.5.0 Settings tabs, collapsed account cards, local gateway copy/reveal/rotation controls, persisted listen-port controls, and npm installation path.

## v0.5.0 - 2026-08-17

### Added

- Add an opt-in local API gateway (`gateway.enabled`, default off) that binds loopback-only and serves `/healthz`, `/v1/models`, streaming `POST /v1/chat/completions`, `POST /v1/responses`, and `POST /v1/messages` from signed-in subscription sessions.
- Let Settings copy the OpenAI/Anthropic base URLs and the current Bearer key. Loopback `POST /gateway/reveal` returns the current key without rotating it; rotate stays a confirmed destructive action.
- Let Settings change the gateway listen port with Apply or Random (18100–18999). The chosen port is stored in the owner-only gateway document and the listener rebinds when it is already running.

### Changed

- Rebuild Settings as four top tabs (Accounts, Gateway, Capabilities, About). Signed-in account cards stay collapsed until expanded, CLI pull preview is full-width, and Imagine status sits on Capabilities.

## v0.4.1 - 2026-08-17

### Added

- Add accessible live numeric controls for `searchResults`, `imageCount`, and video artifact retention (shown as 1–168 hours), using the same compare-and-swap conflict handling as capability switches. Lowering retention rewrites and cleans existing expiries; raising it affects only new artifacts.
- Add a fast `check:next` Docker development gate (`lint` + `typecheck` + tests) before the full release build gate.

### Changed

- Resolve the Codex search model at call time so sign-in, sign-out, and live catalog changes do not leave a stale model captured by an existing provider.
- Clarify browser, device-code, and manual redirect/code sign-in guidance; use the profile-aware Antigravity command `dsh plugin --profile web exec dsh-agy login --headless`.
- Raise the `undici` floor to `^7.24.8` so scoped `socks5://` proxies are supported.
- Document the first public install path as `dsh plugin --profile web add dsh-coding-subscription-oauth@0.4.1`, matching other DSH plugins.

### Fixed

- Declare image input on the Grok 4.5 and Grok 4.6 baseline descriptors so both fallback and live-derived catalog entries accept image attachments instead of failing locally as unsupported.
- Resolve subscription requests from the refreshed access token persisted by each OAuth session. This prevents Kimi's header-only `Authorization: Bearer` auth result from being misclassified as “not signed in” merely because it has no `auth.apiKey` field.
- Treat Kimi Code's HTTP 401 `authentication_error` that says a model `supports only 256K context` as `CONTEXT_WINDOW_EXCEEDED`. The previous AUTH classification invalidated a still-valid token and retried a request that cannot succeed.
- Strip `user:pass@` from the CLI proxy line, and when a scoped proxy is installed append a `CODING_OAUTH_PROXY` reachability hint to Grok discovery, token, and live-catalog transport errors.
- Preserve composition capability defaults before Settings is injected and after a Settings service is replaced or disposed; contain asynchronous settings-listener failures; keep empty PATCH writes revision-checked but side-effect free.
- Make generated media download filenames safe for `Content-Disposition` while preserving opaque DSH attachment ids.
- Dispose in-flight Grok Imagine API/download work before awaiting media cleanup, isolate caller-owned video-poll cancellation, and remove an artifact if cancellation wins during persistence.
- Finish Settings disposal even when an injected watch disposer throws, while reporting the contained failure.
- Reject owner-only or group/world-writable npm package entries and require the packed CLI to remain executable.
- Close preview-proxy WebSocket halves when either side ends so isolated proxy tests and shutdown cannot hang on leftover upgrade pipes.

### Security

- Require Grok discovery to declare the exact configured issuer identity, pin authorization/token endpoints to its approved origin, refuse redirects, bound discovery/token responses and pasted authorization codes, and redact every repeated opaque credential-shaped diagnostic.
- Reject unknown, secret-shaped, mistyped, fractional, and out-of-range capability writes instead of silently coercing or clamping caller-authored values.
- Add a 60-second Codex request ceiling that covers response streaming, plus cancellation-aware stream cleanup; strengthen Imagine request-id, prompt, base64, redirect, MIME, size, and cancellation boundaries.

## v0.4.0 - 2026-08-16

### Added

- Add read-only Settings discovery of allowlisted official Grok / Codex / Kimi / Claude CLI OAuth files, plus an explicit one-way manual Pull: discover → preview → conflict/fingerprint check → overwrite confirmation. Official CLI files are never written.
- Add default-off live optional capabilities: Codex search, usage/quota, image generation/edit, Fast, and Grok Imagine image/video. Limits: search results 1–20, image count 1–4, artifact TTL 1 hour–7 days. A secret-free `capabilities` composition base is optional; user settings override it.
- Advertise `codex-oauth-fast` only after a fresh live catalog lists at least one `priority`-eligible model. Requests send `service_tier: priority` and a routing hint. The UI says **Fast requested** and does not guarantee latency or upstream honor.
- Add opt-in Codex private `chatgpt.com/backend-api` endpoints. Image generation uses the fixed model `gpt-image-2`. Image edit requires current-session top-level attachment ownership.
- Add Grok Imagine against official `https://api.x.ai` with `grok-imagine-image-2.0` and `grok-imagine-video-1.5`, using a separate DSH credential reference `XAI_API_KEY` (never Grok OAuth, never a process-env fallback).
- Serve generated outputs on same-origin loopback routes under `/plugins/dsh-grok-build/imagine/*`. Remote downloads apply MIME / size / time / redirect / DNS controls from frozen hosts `imgen.x.ai`, `videogen.x.ai`, and `vidgen.x.ai`. The private artifact store hard-caps both one object and aggregate unique object bytes at 256 MiB, with retention capped at seven days.

### Changed

- Add a tracked multi-stage Docker sandbox for networkless check/verify, generated artifact export, local candidate packaging, and a script-disabled isolated consumer install.
- Settings CLI synchronization is a manual Pull, not auto-import. Discovery stays automatic and read-only; writing the dsh store still requires preview and an explicit confirm.
- Capability switches apply live; turning one off withdraws the matching search provider, tools, or Fast route without a restart.

### Fixed

- Bound in-memory Pull preview tickets to one-use, a five-minute TTL, and a process maximum of 32 so credential-bearing preview material cannot accumulate.

### Security

- Harden official CLI reads: reject symlinks, non-regular files, non-owner files, group/other access, and oversized documents; open with `O_NOFOLLOW`; never write the official CLI path.
- Keep Imagine media on frozen xAI output hosts with DNS pinning and blocked private/loopback addresses; never return a signed upstream URL to the client.

## v0.3.0

### Added

- Add a provider retry policy for the four OAuth routes: transient failures (`RATE_LIMIT`/`SERVER`/`TIMEOUT`/`TRANSPORT`/`EMPTY_RESPONSE`) **and `AUTH`** now retry with exponential backoff (default 2 retries, 500 ms → 10 s, 10% jitter) instead of killing the turn.
- Add AUTH-failure credential invalidation: when an upstream rejects a locally-valid token with 401/403, the stored credential's expiry is backdated so the retried step refreshes before reuse — recovering the stale-token 401 race without user-visible failure.
- Add an optional `retryPolicy` plugin config (harness `RetryPolicySchema`) to override the built-in policy per deployment.

### Changed

- Migrate the package toolchain from npm/tsdown to pnpm 11, TypeScript 6, Biome, and an esbuild multi-entry server/client build with declaration emit, promote/verify, and CI. Published package identity, dual CLI, Cordis/HTTP/credential identifiers, and `pi-ai` 0.84.2 stay unchanged.
- Require Node.js 22.19+ (or 24+) for the TypeScript 6/esbuild release pipeline and runtime bundle.
- Upgrade `@earendil-works/pi-ai` to `^0.84.2`: OAuth access tokens now refresh proactively five minutes before the stored expiry (previously only at the exact expiry instant, which raced server-side revocation on the Kimi/Codex routes), with a 15 s refresh timeout.
- Request OAuth access tokens with an explicit minimum remaining validity (60 s); a refresh that returns an even-shorter-lived token hard-fails instead of being handed to a request.
- Translate a rejected token refresh (revoked refresh token / dead grant) into `MISSING_CREDENTIAL` with a sign-in prompt rather than surfacing a bare upstream 401, and never retry it.
- Quota exhaustion stays outside the retryable set so a billing-limit response fails fast with its real message instead of the generic "API key is invalid".
- Expand README (all languages) with a searchable “problems this plugin solves” table covering SuperGrok vs `api.x.ai`, AUTH/`API key is invalid`, `INVALID_REPLAY_STATE`, grok-4.6 `xhigh`, Kimi Bearer vs `x-api-key`, remote device login and China-direct Kimi.
- Rename the published project to **`dsh-coding-subscription-oauth`**. The old `dsh-grok-build` name only covered the first provider. Cordis id, HTTP `/plugins/dsh-grok-build/*` paths, credential files and the `dsh-grok-build` CLI alias stay compatible.

### Fixed

- Fix the stale-token 401 turn failure (`API key is invalid` banner) observed on the Kimi Code OAuth route when an access token expired mid-session: the turn now refreshes and retries transparently.
- Expose Grok 4.6 `xhigh` reasoning effort. Live `/models-v2` already returns `reasoning_efforts` including xhigh, but the plugin previously kept only model ids and materialized grok-4.6 from the grok-4.5 template. pi-ai hides xhigh unless that key is an explicit non-null mapping. The catalog now applies live effort lists; the baseline ships grok-4.6 with xhigh while grok-4.5 stays low/medium/high.
- Invalidate credentials on an `AUTH` finish even when that same finish also carries replay state, then rewrite the replay provider without skipping the refresh path.
- Bound OAuth JSON request bodies to 64 KiB (400 for malformed JSON, 413 for oversized bodies) and stream the live model catalog through a real 4 MiB ceiling.
- Contain startup cache/catalog failures and redact token-like material from refresh diagnostics instead of retaining it in user-visible errors or error causes.

## v0.2.0

### Added

- Add unified `/plugins/dsh-grok-build/oauth/*` API across Grok, Codex, Kimi and Claude.
- Add `codex-oauth`, `kimi-code-oauth` and `claude-code-oauth` routes alongside the preserved Grok Build and native API-key routes.
- Add the Coding OAuth settings page with per-provider sign-in, model selection and status cards.
- Add pinned `dsh-agy@0.1.2` integration for Google Antigravity and a safe patch that hides unauthenticated models and labels the provider `(OAuth)`.
- Add authentication-gated model discovery: unauthenticated OAuth routes expose no models, while authenticated providers are explicitly labelled `(OAuth)`.
- Add `verify:deployed` and `smoke:deployed` scripts for live-deployment verification.
- Add plugin-level scoped proxy configuration (`config.proxy`) and Kimi direct-connect default.
- Add high-contrast settings actions and localized community README translations.

### Fixed

- Fix Kimi OAuth wire authentication so the final request uses `Authorization: Bearer` without an extra Anthropic `x-api-key`.
- Fix OAuth catalog refresh so listeners cannot make a successful login/logout appear failed, and cleanup failures cannot leave stale models visible.
- Fix OAuth route replay state so Codex/Kimi assistant messages keep the Harness route provider id and remain replayable across multi-turn conversations.
- Heal older poisoned OAuth replay metadata at request time and strip replay state when switching between sibling OAuth routes.
- Make deployment smoke require explicit `DSH_RESTORE_PROVIDER`/`DSH_RESTORE_MODEL`, then restore that default after testing.

### Security

- Store all OAuth credential files as owner-only `0600` with atomic writes and cross-process locks.
- Keep OAuth tokens out of HTTP status responses, logs and the settings UI.
- Document disabling the unauthenticated `dsh-agy-web` dashboard on trusted-host deployments.

## v0.1.0

- Initial release: Grok Build device OAuth, `import`, dynamic `/v1/models-v2` catalog and Responses streaming inference.
- `dsh-grok-build` CLI with login/import/status/logout.
- Web settings section for Grok Build account.
