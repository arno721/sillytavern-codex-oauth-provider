import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { DEFAULT_PROVIDER_SETTINGS, normalizeProviderSettings, selectPreferredModel } from '../frontend/state.js';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));

test('provider-only settings survive a save/load round trip and omit credentials', () => {
    const persisted = JSON.parse(JSON.stringify(normalizeProviderSettings({
        model: 'gpt-5.5',
        manualModel: 'gpt-future',
        reasoningEffort: 'high',
        showPromptStructure: true,
        accessToken: 'must-not-be-retained',
        refreshToken: 'must-not-be-retained',
    })));
    assert.deepEqual(persisted, {
        model: 'gpt-5.5',
        manualModel: 'gpt-future',
        reasoningEffort: 'high',
        showPromptStructure: true,
    });
    assert.deepEqual(normalizeProviderSettings(undefined), DEFAULT_PROVIDER_SETTINGS);
});

test('model default prioritizes the requested Luna model over other dynamic IDs', () => {
    assert.equal(selectPreferredModel([
        { id: 'gpt-5.6-luna' },
        { id: 'gpt-5.5' },
        { id: 'gpt-5.4' },
    ]), 'gpt-5.6-luna');
    assert.equal(selectPreferredModel([{ id: 'future-model' }]), 'future-model');
});

test('action buttons keep CJK labels on one line despite SillyTavern menu-button defaults', async () => {
    const style = await fs.readFile(path.join(testDirectory, '../frontend/style.css'), 'utf8');
    assert.match(style, /\.codex-oauth-actions \.menu_button\s*\{[\s\S]*?width:\s*auto;/);
    assert.match(style, /\.codex-oauth-actions \.menu_button\s*\{[\s\S]*?min-width:\s*max-content;/);
    assert.match(style, /\.codex-oauth-actions \.menu_button\s*\{[\s\S]*?white-space:\s*nowrap;/);
});

test('GUI installer treats an existing provider as an update and forwards --force for preview and install', async () => {
    const guiSource = await fs.readFile(path.join(testDirectory, '../../../installer-gui/CodexOAuthGuiInstaller.cs'), 'utf8');
    assert.match(guiSource, /private static bool HasInstalledProvider\(string target\)/);
    assert.match(guiSource, /bool isExistingProvider = HasInstalledProvider\(target\);/);
    assert.match(guiSource, /private static List<string> BuildOperationArguments\(/);
    assert.match(guiSource, /operation == InstallerOperation\.Preview \|\| operation == InstallerOperation\.Install/);
    assert.match(guiSource, /\(hasExistingProvider \|\| forceRequested\)/);
    assert.match(guiSource, /arguments\.Add\("--force"\);/);
    assert.match(guiSource, /installButton\.Text = isUpdate \? "更新外掛" : "安裝外掛";/);
});

test('GUI installer finds Launcher-managed versions, preserves UTF-8 logs, and elevates protected installs', async () => {
    const guiSource = await fs.readFile(path.join(testDirectory, '../../../installer-gui/CodexOAuthGuiInstaller.cs'), 'utf8');
    assert.match(guiSource, /private static void AddLauncherTargets\(/);
    assert.match(guiSource, /Path\.Combine\(child, "data", "sillytavern"\)/);
    assert.match(guiSource, /startInfo\.StandardOutputEncoding = Encoding\.UTF8;/);
    assert.match(guiSource, /startInfo\.StandardErrorEncoding = Encoding\.UTF8;/);
    assert.match(guiSource, /RequiresElevation\(target\) && !IsProcessElevated\(\)/);
    assert.match(guiSource, /startInfo\.Verb = "runas";/);
    assert.match(guiSource, /BuildElevatedLaunchArguments\(/);
    assert.match(guiSource, /TryParseElevatedOperation\(/);
});

test('GUI build keeps the stable generic EXE path aligned with the newest revision', async () => {
    const buildSource = await fs.readFile(path.join(testDirectory, '../scripts/build-gui-installer.js'), 'utf8');
    assert.match(buildSource, /const latestOutputPath = path\.join\(sourceRoot, 'release', `\$\{installerName\}-GUI\.exe`\);/);
    assert.match(buildSource, /fs\.copyFileSync\(outputPath, latestOutputPath\);/);
    assert.match(buildSource, /\['EBUSY', 'EPERM'\]\.includes\(error\?\.code\)/);
    assert.match(buildSource, /Use the newly built revisioned installer instead/);
});
