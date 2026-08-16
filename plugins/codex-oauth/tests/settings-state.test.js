import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { DEFAULT_PROVIDER_SETTINGS, PROVIDER_SETTINGS_KEY, loadProviderSettings, normalizeProviderSettings, selectPreferredModel } from '../frontend/state.js';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));

async function readGuiInstallerSource(testContext) {
    try {
        return await fs.readFile(path.join(testDirectory, '../../../installer-gui/CodexOAuthGuiInstaller.cs'), 'utf8');
    } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
        testContext.skip('GUI installer source is intentionally outside an installed provider payload');
        return null;
    }
}

test('provider-only settings survive a save/load round trip and omit credentials', () => {
    const persisted = JSON.parse(JSON.stringify(normalizeProviderSettings({
        model: 'gpt-5.5',
        manualModel: 'gpt-future',
        reasoningEffort: 'high',
        speedMode: 'fast',
        logLevel: 'detailed',
        showPromptStructure: true,
        accessToken: 'must-not-be-retained',
        refreshToken: 'must-not-be-retained',
    })));
    assert.deepEqual(persisted, {
        model: 'gpt-5.5',
        manualModel: 'gpt-future',
        reasoningEffort: 'high',
        speedMode: 'fast',
        logLevel: 'detailed',
        showPromptStructure: true,
    });
    assert.deepEqual(normalizeProviderSettings(undefined), DEFAULT_PROVIDER_SETTINGS);
});

test('provider settings use SillyTavern extension_settings and migrate the previous OpenAI settings slot', async () => {
    const source = await fs.readFile(path.join(testDirectory, '../frontend/settings.js'), 'utf8');
    assert.equal(PROVIDER_SETTINGS_KEY, 'codex_oauth');
    assert.match(source, /import \{ extension_settings \} from '\.\.\/\.\.\/\.\.\/extensions\.js';/);
    assert.match(source, /loadProviderSettings\(extension_settings, oai_settings\.codex_oauth\)/);
    assert.match(source, /configureRequest\(generateData\) \{[\s\S]*?const provider = settingsFor\(\);/);

    const extensionSettings = {};
    const migrated = loadProviderSettings(extensionSettings, { model: 'gpt-5.5', speedMode: 'fast', logLevel: 'detailed' });
    assert.equal(migrated.model, 'gpt-5.5');
    const restartedSettings = JSON.parse(JSON.stringify(extensionSettings));
    const afterRestart = loadProviderSettings(restartedSettings, { model: 'legacy-must-not-win' });
    assert.equal(afterRestart.model, 'gpt-5.5');
    assert.equal(afterRestart.speedMode, 'fast');
    assert.equal(afterRestart.logLevel, 'detailed');
});

test('provider frontend defaults to English and preserves Traditional Chinese through SillyTavern i18n', async () => {
    const frontendDirectory = path.join(testDirectory, '../frontend');
    const source = await fs.readFile(path.join(frontendDirectory, 'settings.js'), 'utf8');
    const manifest = JSON.parse(await fs.readFile(path.join(frontendDirectory, 'manifest.json'), 'utf8'));

    assert.equal(manifest.i18n?.['zh-tw'], 'locales/zh-tw.json');
    assert.match(source, /import \{ t \} from '\.\.\/\.\.\/\.\.\/i18n\.js';/);
    assert.doesNotMatch(source, /\p{Script=Han}/u);

    const locale = JSON.parse(await fs.readFile(path.join(frontendDirectory, manifest.i18n['zh-tw']), 'utf8'));
    const attributeKeys = [...source.matchAll(/data-i18n="(?:\[[^\]]+\])?([^"]+)"/g)].map(match => match[1]);
    const dynamicKeys = [...source.matchAll(/t`([^`]+)`/g)].map(match => match[1]);
    const translationKeys = [...new Set([...attributeKeys, ...dynamicKeys])];

    assert.ok(translationKeys.length > 0);
    for (const key of translationKeys) {
        assert.equal(typeof locale[key], 'string', `missing zh-tw translation: ${key}`);
        assert.notEqual(locale[key], '', `empty zh-tw translation: ${key}`);
    }
});

test('invalid speed and log values normalize to stable defaults without retaining unknown fields', () => {
    assert.deepEqual(normalizeProviderSettings({ speedMode: 'turbo', logLevel: 'everything', token: 'secret' }), DEFAULT_PROVIDER_SETTINGS);
    assert.equal(normalizeProviderSettings({ fastMode: true }).speedMode, 'fast');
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

test('GUI installer treats an existing provider as an update and forwards --force for preview and install', async (t) => {
    const guiSource = await readGuiInstallerSource(t);
    if (!guiSource) return;
    assert.match(guiSource, /private static bool HasInstalledProvider\(string target\)/);
    assert.match(guiSource, /bool isExistingProvider = HasInstalledProvider\(target\);/);
    assert.match(guiSource, /private static List<string> BuildOperationArguments\(/);
    assert.match(guiSource, /operation == InstallerOperation\.Preview \|\| operation == InstallerOperation\.Install/);
    assert.match(guiSource, /\(hasExistingProvider \|\| forceRequested\)/);
    assert.match(guiSource, /arguments\.Add\("--force"\);/);
    assert.match(guiSource, /installButton\.Text = isUpdate \? "更新外掛" : "安裝外掛";/);
});

test('GUI installer finds Launcher-managed versions, preserves UTF-8 logs, and elevates protected installs', async (t) => {
    const guiSource = await readGuiInstallerSource(t);
    if (!guiSource) return;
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
