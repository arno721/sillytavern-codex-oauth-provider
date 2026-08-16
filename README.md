# SillyTavern Codex (ChatGPT) OAuth Provider

SillyTavern Chat Completion provider that signs in through ChatGPT/Codex OAuth, with an English-default frontend, Traditional-Chinese localization, and a Traditional-Chinese Windows installer.

> This project uses the Codex ChatGPT authentication/backend compatibility flow. It is not the public OpenAI API and is not an official OpenAI or SillyTavern plugin. Compatibility can change when upstream services change.

## Download and install

1. Open the repository Releases page.
2. Download `Codex-OAuth-SillyTavern-Installer-0.1.0-GUI.exe` (the current GUI-r7 installer).
3. Run it, choose your SillyTavern root folder (for example `D:\SillyTavern`), then use **Preview** or **Update**.
4. The GUI detects an existing `plugins/codex-oauth` installation, makes a rollback backup, and updates it automatically. It also detects Launcher-managed `data/sillytavern/<version>` folders and requests UAC elevation automatically for Program Files targets.
5. Restart SillyTavern and press <kbd>Ctrl</kbd>+<kbd>F5</kbd> in the browser.

All historical GUI builds are attached to their matching GitHub Release tags.

## Source layout

- `plugins/codex-oauth/`: provider, OAuth compatibility layer, frontend, tests, and packagers.
- `installer-gui/`: Windows Forms GUI installer source.
- `src/chat-completion-provider-registry.js` and `public/scripts/chat-completion-provider-registry.js`: minimal provider-registry bridges.
- `src/util.js` and `src/users.js`: test-only shims; never copied by the installer.
- `patches/`: patch against the tested SillyTavern source shape.

The installer applies narrow bridges to a target SillyTavern checkout. This repository deliberately does not include a full SillyTavern checkout, local chats, configs, backups, OAuth credentials, cookies, or tokens.

## Build and verify a GUI installer

From this repository on Windows, with Node.js and the .NET Framework C# compiler available:

```powershell
npm --prefix plugins/codex-oauth install
npm run verify
```

The current installer is written to `release/Codex-OAuth-SillyTavern-Installer-0.1.0-GUI.exe` and `GUI-r7.exe`. While Codex is thinking, the provider sends a 100 ms no-op SSE heartbeat; real text deltas are forwarded immediately rather than waiting for that interval.

GUI-r7 also fixes provider settings persistence by storing model, reasoning, speed, log level, and prompt-debug preferences in SillyTavern's per-user `extension_settings`. Supported models expose **Standard / Fast** switching; Fast keeps the selected model and sends the metadata-declared `service_tier: priority`. Logging is selectable as **Brief / Normal / Detailed**, and all levels omit prompts and credentials.

## Privacy and credential handling

- OAuth credentials remain server-side in SillyTavern user storage and are encrypted by the plugin.
- The frontend never receives access tokens, refresh tokens, authorization codes, or cookies.
- Logging excludes prompts, authorization headers, and token values.
- Do not commit `.codex-oauth.credentials.enc`, `data/`, `config.yaml`, backup folders, or `.env` files.

## License and attribution

The project is distributed under AGPL-3.0-or-later; see `LICENSE`. Codex OAuth/backend compatibility work tracks selected OpenCode source under its MIT notice; see `plugins/codex-oauth/THIRD_PARTY_NOTICES.md` and `plugins/codex-oauth/UPSTREAM.json`.
