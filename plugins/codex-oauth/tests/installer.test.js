import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
    installIntoSillyTavern,
    patchChatCompletionsSource,
    patchOpenAiSource,
    rollbackInstall,
    unpatchChatCompletionsSource,
    unpatchOpenAiSource,
    uninstallFromSillyTavern,
} from '../scripts/install-into-sillytavern.js';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const sourceRoot = path.resolve(testDirectory, '../../..');

const endpointFixture = `import { getVertexAIAuth, getProjectIdFromServiceAccount } from '../google.js';

router.post('/status', async function (request, statusResponse) {
    try {
        if (!request.body) return statusResponse.sendStatus(400);

        return statusResponse.json({ ok: true });
    } catch (error) {
        return statusResponse.status(500).json({ error: error.message });
    }
});

router.post('/generate', async function (request, response) {
    try {
        if (request.body.json_schema?.value) {
            request.body.json_schema.value = flattenSchema(request.body.json_schema.value, request.body.chat_completion_source);
        }

        return response.json({ ok: true });
    } catch (error) {
        return response.status(500).json({ error: error.message });
    }
});

router.post('/next-route', async function (_request, response) {
    return response.sendStatus(204);
});
`;

const openAiFixture = `import { ToolManager } from './tool-calling.js';

export {
    placeholder,
};

export function getChatCompletionModel(settings = null) {
    settings = settings ?? oai_settings;
    const source = settings.chat_completion_source;
    return source;
}

export async function createGenerationParameters(settings, model, type, messages, jsonSchema) {
    messages = messages.filter(msg => msg && typeof msg === 'object');

    const canMultiSwipe = false;
    if (!canMultiSwipe && ToolManager.canPerformToolCalls(type, settings, model)) {
        await ToolManager.registerFunctionToolsOpenAI(generate_data);
    }

    // Empty array will produce a validation error
    return { messages, jsonSchema };
}
`;

async function writeText(filePath, value) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, value, 'utf8');
}

async function pathExists(filePath) {
    try {
        await fs.access(filePath);
        return true;
    } catch {
        return false;
    }
}

async function makeTarget(t) {
    const targetRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-oauth-installer-'));
    t.after(async () => fs.rm(targetRoot, { recursive: true, force: true }));
    await writeText(path.join(targetRoot, 'package.json'), `${JSON.stringify({ name: 'sillytavern-fixture', dependencies: { open: '^10.0.0' } })}\n`);
    await writeText(path.join(targetRoot, 'default/config.yaml'), 'listen: true\n');
    await writeText(path.join(targetRoot, 'src/endpoints/backends/chat-completions.js'), endpointFixture);
    await writeText(path.join(targetRoot, 'public/scripts/openai.js'), openAiFixture);
    await writeText(path.join(targetRoot, 'public/scripts/extensions/third-party/codex-oauth/old-ui.txt'), 'old frontend build\n');
    return targetRoot;
}

async function makeSourceWithPrivateProviderState(t) {
    const sourceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-oauth-source-'));
    t.after(() => fs.rm(sourceRoot, { recursive: true, force: true }));
    await fs.mkdir(path.join(sourceRoot, 'plugins'), { recursive: true });
    await fs.mkdir(path.join(sourceRoot, 'src'), { recursive: true });
    await fs.mkdir(path.join(sourceRoot, 'public', 'scripts'), { recursive: true });
    await fs.cp(path.join(testDirectory, '..'), path.join(sourceRoot, 'plugins', 'codex-oauth'), { recursive: true, force: true });
    await fs.copyFile(
        path.join(testDirectory, '../../../src/chat-completion-provider-registry.js'),
        path.join(sourceRoot, 'src', 'chat-completion-provider-registry.js'),
    );
    await fs.copyFile(
        path.join(testDirectory, '../../../public/scripts/chat-completion-provider-registry.js'),
        path.join(sourceRoot, 'public', 'scripts', 'chat-completion-provider-registry.js'),
    );
    await writeText(path.join(sourceRoot, 'plugins/codex-oauth/data/private.txt'), 'must not be installed\n');
    await writeText(path.join(sourceRoot, 'plugins/codex-oauth/node_modules/private-package/index.js'), 'must not be installed\n');
    await writeText(path.join(sourceRoot, 'plugins/codex-oauth/.env.local'), 'MUST_NOT_BE_INSTALLED=true\n');
    await writeText(path.join(sourceRoot, 'plugins/codex-oauth/.codex-oauth.credentials.enc'), 'must not be installed\n');
    return sourceRoot;
}

test('source patchers are idempotent and preserve the existing source around narrow bridges', () => {
    const endpoint = patchChatCompletionsSource(endpointFixture);
    assert.match(endpoint, /getChatCompletionProvider/);
    assert.match(endpoint, /pluginProvider\?\.status/);
    assert.match(endpoint, /pluginProvider\?\.generate/);
    assert.equal(patchChatCompletionsSource(endpoint), endpoint);
    assert.equal(unpatchChatCompletionsSource(endpoint), endpointFixture);

    const openAi = patchOpenAiSource(openAiFixture);
    assert.match(openAi, /import \{ getExternalChatCompletionProvider \}/);
    assert.match(openAi, /externalProvider\?\.configureRequest/);
    assert.match(openAi, /externalProvider\?\.capabilities\?\.tools !== false/);
    assert.ok(openAi.indexOf('import { getExternalChatCompletionProvider } from \'./chat-completion-provider-registry.js\';') < openAi.indexOf('export {\n'));
    assert.equal(patchOpenAiSource(openAi), openAi);
    assert.equal(unpatchOpenAiSource(openAi), openAiFixture);
});

test('installer copies the provider, creates a reversible backup, and leaves credentials outside the payload', async t => {
    const targetRoot = await makeTarget(t);
    const result = await installIntoSillyTavern({ sourceRoot, targetRoot, noBuild: true });

    assert.equal(result.dryRun, false);
    assert.equal(await pathExists(path.join(targetRoot, 'plugins/codex-oauth/server/index.js')), true);
    assert.equal(await pathExists(path.join(targetRoot, 'plugins/codex-oauth/data')), false);
    assert.equal(await pathExists(path.join(targetRoot, 'src/chat-completion-provider-registry.js')), true);
    assert.equal(await pathExists(path.join(targetRoot, 'public/scripts/chat-completion-provider-registry.js')), true);
    assert.match(await fs.readFile(path.join(targetRoot, 'src/endpoints/backends/chat-completions.js'), 'utf8'), /pluginProvider\?\.generate/);
    assert.match(await fs.readFile(path.join(targetRoot, 'public/scripts/openai.js'), 'utf8'), /externalProvider\?\.configureRequest/);
    assert.match(await fs.readFile(path.join(targetRoot, 'config.yaml'), 'utf8'), /^enableServerPlugins: true$/m);
    assert.equal(await pathExists(path.join(targetRoot, 'public/scripts/extensions/third-party/codex-oauth/old-ui.txt')), false);

    const manifest = JSON.parse(await fs.readFile(path.join(result.backupDirectory, 'manifest.json'), 'utf8'));
    assert.deepEqual(manifest.files.find(entry => entry.relativePath === 'config.yaml'), { relativePath: 'config.yaml', present: false });
    assert.deepEqual(manifest.files.find(entry => entry.relativePath === 'public/scripts/extensions/third-party/codex-oauth'), {
        relativePath: 'public/scripts/extensions/third-party/codex-oauth',
        present: true,
    });

    const updated = await installIntoSillyTavern({ sourceRoot, targetRoot, force: true, noBuild: true });
    assert.notEqual(updated.backupDirectory, result.backupDirectory);
    assert.equal(await pathExists(path.join(targetRoot, 'plugins/codex-oauth/server/index.js')), true);
    const updateRollback = await rollbackInstall({ targetRoot, backupDirectory: updated.backupDirectory });
    assert.equal(updateRollback.backupDirectory, updated.backupDirectory);
    assert.equal(await pathExists(path.join(targetRoot, 'plugins/codex-oauth/server/index.js')), true);

    const rollback = await rollbackInstall({ targetRoot, backupDirectory: result.backupDirectory });
    assert.equal(rollback.backupDirectory, result.backupDirectory);
    assert.equal(await pathExists(path.join(targetRoot, 'plugins/codex-oauth')), false);
    assert.equal(await pathExists(path.join(targetRoot, 'src/chat-completion-provider-registry.js')), false);
    assert.equal(await pathExists(path.join(targetRoot, 'public/scripts/chat-completion-provider-registry.js')), false);
    assert.equal(await pathExists(path.join(targetRoot, 'config.yaml')), false);
    assert.equal(await fs.readFile(path.join(targetRoot, 'src/endpoints/backends/chat-completions.js'), 'utf8'), endpointFixture);
    assert.equal(await fs.readFile(path.join(targetRoot, 'public/scripts/openai.js'), 'utf8'), openAiFixture);
    assert.equal(await fs.readFile(path.join(targetRoot, 'public/scripts/extensions/third-party/codex-oauth/old-ui.txt'), 'utf8'), 'old frontend build\n');
});

test('frontend build includes every localization asset referenced by its manifest', async t => {
    const targetRoot = await makeTarget(t);
    await installIntoSillyTavern({ sourceRoot, targetRoot });

    const frontendOutput = path.join(targetRoot, 'public/scripts/extensions/third-party/codex-oauth');
    const manifest = JSON.parse(await fs.readFile(path.join(frontendOutput, 'manifest.json'), 'utf8'));
    const localeFiles = [...new Set(Object.values(manifest.i18n ?? {}))];

    assert.ok(localeFiles.length > 0);
    for (const localeFile of localeFiles) {
        const localePath = path.join(frontendOutput, localeFile);
        assert.equal(await pathExists(localePath), true, localeFile);
        const localeSource = await fs.readFile(localePath, 'utf8');
        assert.doesNotThrow(() => JSON.parse(localeSource), localeFile);
    }
});

test('dry-run makes no target changes and unsupported target source is rejected before backup/write', async t => {
    const targetRoot = await makeTarget(t);
    const dryRun = await installIntoSillyTavern({ sourceRoot, targetRoot, dryRun: true, noBuild: true });
    assert.equal(dryRun.dryRun, true);
    assert.equal(await pathExists(path.join(targetRoot, 'plugins/codex-oauth')), false);
    assert.equal(await pathExists(path.join(targetRoot, 'config.yaml')), false);

    const unsupported = 'export const unsupported = true;\n';
    await writeText(path.join(targetRoot, 'public/scripts/openai.js'), unsupported);
    await assert.rejects(
        installIntoSillyTavern({ sourceRoot, targetRoot, noBuild: true }),
        /不支援的 SillyTavern 原始碼/,
    );
    assert.equal(await fs.readFile(path.join(targetRoot, 'public/scripts/openai.js'), 'utf8'), unsupported);
    assert.equal(await pathExists(path.join(targetRoot, '.codex-oauth-installer/backups')), false);
});

test('installer excludes local dependencies and credential-bearing provider state from the target', async t => {
    const targetRoot = await makeTarget(t);
    const isolatedSource = await makeSourceWithPrivateProviderState(t);
    await installIntoSillyTavern({ sourceRoot: isolatedSource, targetRoot, noBuild: true });

    for (const relativePath of [
        'plugins/codex-oauth/data/private.txt',
        'plugins/codex-oauth/node_modules/private-package/index.js',
        'plugins/codex-oauth/.env.local',
        'plugins/codex-oauth/.codex-oauth.credentials.enc',
    ]) {
        assert.equal(await pathExists(path.join(targetRoot, relativePath)), false, relativePath);
    }
    assert.equal(await pathExists(path.join(targetRoot, 'plugins/codex-oauth/server/index.js')), true);

    const packagerSource = await fs.readFile(path.join(testDirectory, '../scripts/package-installer.js'), 'utf8');
    assert.match(packagerSource, /function shouldCopyProviderPath/);
    assert.match(packagerSource, /'node_modules'/);
    assert.match(packagerSource, /'data'/);
    assert.match(packagerSource, /\.credentials\.enc/);
});

test('uninstaller removes the provider bridge, preserves its own rollback point, and keeps server plugin configuration', async t => {
    const targetRoot = await makeTarget(t);
    await installIntoSillyTavern({ sourceRoot, targetRoot, noBuild: true });
    const result = await uninstallFromSillyTavern({ targetRoot });

    assert.equal(result.dryRun, false);
    assert.equal(await pathExists(path.join(targetRoot, 'plugins/codex-oauth')), false);
    assert.equal(await pathExists(path.join(targetRoot, 'src/chat-completion-provider-registry.js')), false);
    assert.equal(await pathExists(path.join(targetRoot, 'public/scripts/chat-completion-provider-registry.js')), false);
    assert.equal(await pathExists(path.join(targetRoot, 'public/scripts/extensions/third-party/codex-oauth')), false);
    assert.equal(await fs.readFile(path.join(targetRoot, 'src/endpoints/backends/chat-completions.js'), 'utf8'), endpointFixture);
    assert.equal(await fs.readFile(path.join(targetRoot, 'public/scripts/openai.js'), 'utf8'), openAiFixture);
    assert.match(await fs.readFile(path.join(targetRoot, 'config.yaml'), 'utf8'), /^enableServerPlugins: true$/m);

    const rollback = await rollbackInstall({ targetRoot, backupDirectory: result.backupDirectory });
    assert.equal(rollback.backupDirectory, result.backupDirectory);
    assert.equal(await pathExists(path.join(targetRoot, 'plugins/codex-oauth/server/index.js')), true);
    assert.match(await fs.readFile(path.join(targetRoot, 'src/endpoints/backends/chat-completions.js'), 'utf8'), /pluginProvider\?\.generate/);
    assert.match(await fs.readFile(path.join(targetRoot, 'public/scripts/openai.js'), 'utf8'), /externalProvider\?\.configureRequest/);
});

