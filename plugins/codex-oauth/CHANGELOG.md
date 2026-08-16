# Changelog

## Unreleased

- Added an English-default provider frontend with SillyTavern-native Traditional-Chinese localization; frontend builds now copy locale assets declared by the extension manifest.
- Provider preferences now persist in SillyTavern's `extension_settings` store, including a one-time migration from the previous transient `oai_settings.codex_oauth` slot. Model, manual model ID, reasoning, speed, log level, and prompt-structure preferences survive restart without storing credentials.
- Added metadata-gated **Fast** mode. Models that advertise OpenCode models metadata `experimental.modes.fast.provider.body.service_tier: priority` can send `service_tier: priority` without changing the selected model; unsupported models keep Standard mode.
- Added **Brief**, **Normal**, and **Detailed** server log levels. All modes omit prompt text and credentials; Detailed adds stream, heartbeat, upstream status, first-event, and transport timing entries. The rebuilt EXE is labelled `GUI-r7`.
- Added a Windows folder-picker installer, portable ZIP packager, source-shape preflight, backup manifest, automatic failure rollback, and explicit rollback command for external SillyTavern checkouts.
- Added a self-contained Windows WinForms GUI EXE with Browse, Preview, Install / Update, build, force, rollback, and live log controls.
- GUI installer now automatically discovers supported SillyTavern folders and exposes them in a selectable path list.
- Localized the GUI installer to Traditional Chinese, scan all candidate locations before choosing, and rank an exact `SillyTavern` folder name first (including `D:\SillyTavern`).
- Added a reversible `--uninstall` flow and GUI **刪除外掛** action that removes this provider's plugin, registries, frontend output, and narrow bridges while preserving the shared server-plugin setting.
- Fixed the GUI footer layout so Preview, Install / Update, Rollback, Uninstall, and Close stay visible together at high display scaling; the rebuilt EXE is labelled `GUI-r2`.
- Fixed Codex provider action buttons so Traditional-Chinese labels stay horizontal instead of collapsing to one character per line; the rebuilt EXE is labelled `GUI-r3`.
- Added explicit outbound/upstream response lifecycle logs with request IDs, model, stream mode, status, and latency while keeping prompts and credentials out of the log.
- Streaming generation now opens a native Chat Completions SSE response immediately, forwards Codex lifecycle events as no-op chunks, and sends an 8-second heartbeat while a reasoning model is thinking; the initial upstream wait now permits up to 10 minutes. The rebuilt EXE is labelled `GUI-r4`.
- Streaming now sends a 100 ms no-op SSE heartbeat only while Codex is thinking, and forwards the first real text delta immediately in the same event-loop turn; the rebuilt EXE is labelled `GUI-r6`.
- GUI-r6 recognises `SillyTavern Launcher GUI\\data\\sillytavern\\<version>` installations, keeps Node output in UTF-8, and automatically relaunches with a UAC prompt when a selected Program Files target needs write access.
- Fixed the GUI **安裝／更新** path: when `plugins/codex-oauth` already exists, both preview and update now automatically use `--force`; the update creates a rollback backup first and the button changes to **更新外掛**. The rebuilt EXE is labelled `GUI-r5`.
- The stable `...-GUI.exe` filename now mirrors the newest rebuilt GUI so an older generic EXE is not selected accidentally.
- If the stable GUI filename is currently open in Windows, packaging now completes with the new revisioned EXE and a clear notice instead of failing the whole build.
- Installer packaging and target installation now exclude `node_modules`, local `data`, `.env*`, encrypted credential files, and local Codex work backups from copied provider contents.
- New installations now prefer `gpt-5.6-luna` when that model is available to the connected account.
- Fixed normal/quiet requests: the Codex compatibility endpoint requires upstream SSE, so the provider now aggregates that transport server-side for non-streaming SillyTavern calls.
- Use tracked compatibility fallbacks when `gpt-5.6-luna` is unavailable.
- Fixed the optional live smoke test configuration initialization.

## 0.1.0 — 2026-08-09

- Added a SillyTavern server-plugin and frontend extension for Codex (ChatGPT) OAuth.
- Added loopback OAuth + PKCE, encrypted per-user server-side credentials, refresh single-flight, model metadata, Responses adapter, SSE forwarding, and generation cancellation.
- Added context-purity, OAuth, credential, streaming, model, error, plugin-load, settings, and integration tests.
- Added OpenCode compatibility tracking, focused diff tooling, optional live smoke test, CI monitor, and attribution notices.
- Tracked OpenCode `dev` commit `38e10eb1408feb700021b8e8766fb0ab41bf84e2`.
