import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const defaultSourceRoot = path.resolve(scriptDirectory, '../../..');
const PLUGIN_ID = 'codex-oauth';
const BACKUP_DIRECTORY = '.codex-oauth-installer/backups';

function shouldCopyProviderPath(candidate) {
    const name = path.basename(candidate).toLowerCase();
    return ![
        'node_modules',
        'data',
        '.env',
        '.codex-work-backups',
    ].includes(name)
        && !name.startsWith('.env.')
        && !name.endsWith('.credentials.enc');
}

const targetFiles = Object.freeze([
    'plugins/codex-oauth',
    'src/chat-completion-provider-registry.js',
    'public/scripts/chat-completion-provider-registry.js',
    'src/endpoints/backends/chat-completions.js',
    'public/scripts/openai.js',
    'config.yaml',
    'public/scripts/extensions/third-party/codex-oauth',
]);

function normalizeNewlines(text) {
    return text.replace(/\r\n/g, '\n');
}

function isPathInside(parent, candidate) {
    const relative = path.relative(parent, candidate);
    return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function assertSafeTargetPath(targetRoot, candidate) {
    if (!isPathInside(targetRoot, candidate)) {
        throw new Error(`拒絕操作目標 SillyTavern 資料夾外的路徑：${candidate}`);
    }
}

async function exists(filePath) {
    try {
        await fs.access(filePath);
        return true;
    } catch {
        return false;
    }
}

function explainTargetWriteFailure(error, targetRoot) {
    if (['EACCES', 'EPERM'].includes(error?.code)) {
        return new Error(
            `目標資料夾沒有寫入權限：${targetRoot}。若 SillyTavern 位於 Program Files，請使用 GUI 安裝器；它會要求 Windows 系統管理員權限後自動繼續。`,
            { cause: error },
        );
    }
    return error;
}

async function readText(filePath) {
    return normalizeNewlines(await fs.readFile(filePath, 'utf8'));
}

async function writeTextAtomic(filePath, text) {
    const temporary = `${filePath}.${process.pid}.codex-oauth.tmp`;
    await fs.writeFile(temporary, text, 'utf8');
    await fs.rename(temporary, filePath);
}

function insertAfter(text, anchor, addition, label) {
    const index = text.indexOf(anchor);
    if (index < 0) throw new Error(`不支援的 SillyTavern 原始碼：找不到 ${label}。`);
    return `${text.slice(0, index + anchor.length)}${addition}${text.slice(index + anchor.length)}`;
}

function insertBefore(text, anchor, addition, label) {
    const index = text.indexOf(anchor);
    if (index < 0) throw new Error(`不支援的 SillyTavern 原始碼：找不到 ${label}。`);
    return `${text.slice(0, index)}${addition}${text.slice(index)}`;
}

function routeSection(text, route) {
    const start = text.indexOf(route);
    if (start < 0) throw new Error(`不支援的 SillyTavern 原始碼：找不到 ${route}。`);
    const next = text.indexOf('router.post(\'', start + route.length);
    return { start, end: next < 0 ? text.length : next };
}

/**
 * Adds the narrow server-side Provider bridge required by current
 * SillyTavern. It refuses unknown source shapes instead of guessing.
 */
export function patchChatCompletionsSource(source) {
    let text = normalizeNewlines(source);
    const importLine = 'import { getChatCompletionProvider } from \'../../chat-completion-provider-registry.js\';';
    if (!text.includes(importLine)) {
        text = insertAfter(
            text,
            'import { getVertexAIAuth, getProjectIdFromServiceAccount } from \'../google.js\';\n',
            `${importLine}\n`,
            'the chat-completion import boundary',
        );
    }

    let status = routeSection(text, 'router.post(\'/status\'');
    const statusSection = text.slice(status.start, status.end);
    if (!statusSection.includes('pluginProvider?.status')) {
        const statusAnchor = '        if (!request.body) return statusResponse.sendStatus(400);\n';
        const statusIndex = text.indexOf(statusAnchor, status.start);
        if (statusIndex < 0 || statusIndex > status.end) {
            throw new Error('不支援的 SillyTavern 原始碼：找不到狀態請求的插入位置。');
        }
        const statusBridge = [
            '\n',
            '        const pluginProvider = getChatCompletionProvider(request.body.chat_completion_source);\n',
            '        if (pluginProvider?.status) {\n',
            '            return await pluginProvider.status(request, statusResponse);\n',
            '        }\n',
        ].join('');
        text = `${text.slice(0, statusIndex + statusAnchor.length)}${statusBridge}${text.slice(statusIndex + statusAnchor.length)}`;
    }

    const generate = routeSection(text, 'router.post(\'/generate\'');
    const generateSection = text.slice(generate.start, generate.end);
    if (!generateSection.includes('pluginProvider?.generate')) {
        const schemaAnchor = [
            '        if (request.body.json_schema?.value) {\n',
            '            request.body.json_schema.value = flattenSchema(request.body.json_schema.value, request.body.chat_completion_source);\n',
            '        }\n',
        ].join('');
        const schemaIndex = text.indexOf(schemaAnchor, generate.start);
        if (schemaIndex < 0 || schemaIndex > generate.end) {
            throw new Error('不支援的 SillyTavern 原始碼：找不到生成請求的插入位置。');
        }
        const generateBridge = [
            '\n',
            '        // External providers receive SillyTavern\'s final generation body.\n',
            '        const pluginProvider = getChatCompletionProvider(request.body.chat_completion_source);\n',
            '        if (pluginProvider?.generate) {\n',
            '            return await pluginProvider.generate(request, response);\n',
            '        }\n',
        ].join('');
        text = `${text.slice(0, schemaIndex + schemaAnchor.length)}${generateBridge}${text.slice(schemaIndex + schemaAnchor.length)}`;
    }
    return text;
}

/** Adds the frontend hooks without changing any built-in source behavior. */
export function patchOpenAiSource(source) {
    let text = normalizeNewlines(source);
    const importLine = 'import { getExternalChatCompletionProvider } from \'./chat-completion-provider-registry.js\';';
    if (!text.includes(importLine)) {
        text = insertBefore(text, 'export {\n', `${importLine}\n\n`, 'the frontend export boundary');
    }

    if (!text.includes('const externalProvider = getExternalChatCompletionProvider(source);')) {
        const modelAnchor = [
            'export function getChatCompletionModel(settings = null) {\n',
            '    settings = settings ?? oai_settings;\n',
            '    const source = settings.chat_completion_source;\n',
        ].join('');
        const modelBridge = [
            '    const externalProvider = getExternalChatCompletionProvider(source);\n',
            '    if (externalProvider) {\n',
            '        return String(externalProvider.getModel(settings) ?? \'\');\n',
            '    }\n',
        ].join('');
        text = insertAfter(text, modelAnchor, modelBridge, 'the model-selection boundary');
    }

    if (!text.includes('const externalProvider = getExternalChatCompletionProvider(settings.chat_completion_source);')) {
        const messagesAnchor = '    messages = messages.filter(msg => msg && typeof msg === \'object\');\n';
        text = insertAfter(
            text,
            messagesAnchor,
            '\n    const externalProvider = getExternalChatCompletionProvider(settings.chat_completion_source);\n',
            'the final-message boundary',
        );
    }

    const originalToolGuard = 'if (!canMultiSwipe && ToolManager.canPerformToolCalls(type, settings, model)) {';
    const externalToolGuard = 'if (!canMultiSwipe && externalProvider?.capabilities?.tools !== false && ToolManager.canPerformToolCalls(type, settings, model)) {';
    if (!text.includes(externalToolGuard)) {
        if (!text.includes(originalToolGuard)) {
            throw new Error('不支援的 SillyTavern 原始碼：找不到工具註冊的插入位置。');
        }
        text = text.replace(originalToolGuard, externalToolGuard);
    }

    if (!text.includes('externalProvider?.configureRequest')) {
        const emptyStopsAnchor = '\n    // Empty array will produce a validation error\n';
        const configurationBridge = [
            '\n',
            '    // External providers receive the already assembled SillyTavern messages and\n',
            '    // can attach provider metadata without rewriting the prompt itself.\n',
            '    if (externalProvider?.configureRequest) {\n',
            '        await externalProvider.configureRequest(generate_data, { settings, model, type, messages, jsonSchema });\n',
            '    }\n',
        ].join('');
        text = insertBefore(text, emptyStopsAnchor, configurationBridge, 'the provider-configuration boundary');
    }
    return text;
}

function updateConfig(source) {
    const text = normalizeNewlines(source);
    if (/^\s*enableServerPlugins\s*:/m.test(text)) {
        return text.replace(/^(\s*enableServerPlugins\s*:)\s*.*$/m, '$1 true');
    }
    return `${text.trimEnd()}\n\nenableServerPlugins: true\n`;
}

/** Removes only the server bridge previously added by this installer. */
export function unpatchChatCompletionsSource(source) {
    let text = normalizeNewlines(source);
    const importLine = 'import { getChatCompletionProvider } from \'../../chat-completion-provider-registry.js\';\n';
    const statusBridge = [
        '\n',
        '        const pluginProvider = getChatCompletionProvider(request.body.chat_completion_source);\n',
        '        if (pluginProvider?.status) {\n',
        '            return await pluginProvider.status(request, statusResponse);\n',
        '        }\n',
    ].join('');

    text = text.replace(importLine, '');
    text = text.replace(statusBridge, '');
    return text.replace(
        /\n(?:(?:\x20{8}\/\/[^\n]*\n){0,3})\x20{8}const pluginProvider = getChatCompletionProvider\(request\.body\.chat_completion_source\);\n\x20{8}if \(pluginProvider\?\.generate\) \{\n\x20{12}return await pluginProvider\.generate\(request, response\);\n\x20{8}\}\n/g,
        '',
    );
}

/** Removes only the frontend hooks previously added by this installer. */
export function unpatchOpenAiSource(source) {
    let text = normalizeNewlines(source);
    const importLine = 'import { getExternalChatCompletionProvider } from \'./chat-completion-provider-registry.js\';';
    const modelBridge = [
        '    const externalProvider = getExternalChatCompletionProvider(source);\n',
        '    if (externalProvider) {\n',
        '        return String(externalProvider.getModel(settings) ?? \'\');\n',
        '    }\n',
    ].join('');

    if (text.includes(`${importLine}\n\n`)) text = text.replace(`${importLine}\n\n`, '');
    else text = text.replace(`${importLine}\n`, '');
    text = text.replace(modelBridge, '');
    text = text.replace('\n    const externalProvider = getExternalChatCompletionProvider(settings.chat_completion_source);\n', '');
    text = text.replace(
        'if (!canMultiSwipe && externalProvider?.capabilities?.tools !== false && ToolManager.canPerformToolCalls(type, settings, model)) {',
        'if (!canMultiSwipe && ToolManager.canPerformToolCalls(type, settings, model)) {',
    );
    return text.replace(
        /\n(?:(?:\x20{4}\/\/[^\n]*\n){0,3})\x20{4}if \(externalProvider\?\.configureRequest\) \{\n\x20{8}await externalProvider\.configureRequest\(generate_data, \{ settings, model, type, messages, jsonSchema \}\);\n\x20{4}\}\n/g,
        '',
    );
}

function parseArgs(args) {
    const result = {
        target: undefined,
        dryRun: false,
        force: false,
        noBuild: false,
        rollback: false,
        uninstall: false,
        backup: undefined,
    };
    const positionals = [];
    for (let index = 0; index < args.length; index++) {
        const argument = args[index];
        switch (argument) {
            case '--target':
                result.target = args[++index];
                break;
            case '--dry-run':
                result.dryRun = true;
                break;
            case '--force':
                result.force = true;
                break;
            case '--no-build':
                result.noBuild = true;
                break;
            case '--rollback':
                result.rollback = true;
                break;
            case '--uninstall':
                result.uninstall = true;
                break;
            case '--backup':
                result.backup = args[++index];
                break;
            case '--help':
            case '-h':
                result.help = true;
                break;
            default:
                if (argument.startsWith('-')) throw new Error(`Unknown option: ${argument}`);
                positionals.push(argument);
                break;
        }
    }
    result.target ??= positionals[0];
    return result;
}

function usage() {
    return [
        '用法：',
        '  npm run codex-oauth:install -- --target "D:\\SillyTavern"',
        '  npm run codex-oauth:install -- "D:\\SillyTavern" --dry-run',
        '  npm run codex-oauth:install -- --target "D:\\SillyTavern" --force',
        '  npm run codex-oauth:install -- --target "D:\\SillyTavern" --rollback',
        '  npm run codex-oauth:install -- --target "D:\\SillyTavern" --uninstall',
    ].join('\n');
}

async function findLatestBackup(targetRoot) {
    const backupRoot = path.join(targetRoot, BACKUP_DIRECTORY);
    let entries;
    try {
        entries = await fs.readdir(backupRoot, { withFileTypes: true });
    } catch (error) {
        if (error.code === 'ENOENT') {
            throw new Error('此目標沒有可用的 Codex OAuth 安裝器備份。');
        }
        throw error;
    }
    const directories = entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
    if (directories.length === 0) throw new Error('此目標沒有可用的 Codex OAuth 安裝器備份。');
    return path.join(backupRoot, directories.at(-1));
}

async function backupTarget(targetRoot, backupDirectory) {
    const manifest = {
        version: 1,
        targetRoot,
        createdAt: new Date().toISOString(),
        files: [],
    };
    for (const relativePath of targetFiles) {
        const source = path.join(targetRoot, relativePath);
        const destination = path.join(backupDirectory, relativePath);
        const present = await exists(source);
        manifest.files.push({ relativePath, present });
        if (!present) continue;
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.cp(source, destination, { recursive: true, force: true });
    }
    await writeTextAtomic(path.join(backupDirectory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    return manifest;
}

async function removeTargetPath(targetRoot, destination) {
    assertSafeTargetPath(targetRoot, destination);
    await fs.rm(destination, { recursive: true, force: true });
}

export async function rollbackInstall({ targetRoot, backupDirectory } = {}) {
    if (!targetRoot) throw new Error('還原需要指定 SillyTavern 目標資料夾。');
    const target = path.resolve(targetRoot);
    const backup = backupDirectory ? path.resolve(backupDirectory) : await findLatestBackup(target);
    const manifest = JSON.parse(await readText(path.join(backup, 'manifest.json')));
    if (path.resolve(manifest.targetRoot) !== target) {
        throw new Error('所選備份屬於不同的 SillyTavern 目標資料夾。');
    }
    if (!Array.isArray(manifest.files) || manifest.files.some(entry => !targetFiles.includes(entry.relativePath) || typeof entry.present !== 'boolean')) {
        throw new Error('所選備份的 manifest 無效。');
    }
    for (const entry of [...manifest.files].reverse()) {
        const destination = path.join(target, entry.relativePath);
        const source = path.join(backup, entry.relativePath);
        assertSafeTargetPath(target, destination);
        await removeTargetPath(target, destination);
        if (entry.present) {
            await fs.mkdir(path.dirname(destination), { recursive: true });
            await fs.cp(source, destination, { recursive: true, force: true });
        }
    }
    return { targetRoot: target, backupDirectory: backup };
}

async function prepareInstall({ sourceRoot, targetRoot, force }) {
    if (!targetRoot) throw new Error('需要指定 SillyTavern 目標資料夾。');
    const source = path.resolve(sourceRoot);
    const target = path.resolve(targetRoot);
    if (source === target) throw new Error('請選擇不同的 SillyTavern 目標資料夾；來源與目標不能相同。');
    for (const required of [
        `plugins/${PLUGIN_ID}/package.json`,
        'src/chat-completion-provider-registry.js',
        'public/scripts/chat-completion-provider-registry.js',
    ]) {
        if (!await exists(path.join(source, required))) {
            throw new Error(`安裝器來源缺少 ${required}。`);
        }
    }
    if (!await exists(path.join(target, 'package.json'))) {
        throw new Error('目標沒有 package.json；請選擇 SillyTavern 根目錄。');
    }
    for (const required of [
        'src/endpoints/backends/chat-completions.js',
        'public/scripts/openai.js',
        'default/config.yaml',
    ]) {
        if (!await exists(path.join(target, required))) {
            throw new Error(`目標缺少 ${required}；請選擇完整的 SillyTavern 安裝資料夾。`);
        }
    }
    const targetPlugin = path.join(target, 'plugins', PLUGIN_ID);
    if (await exists(targetPlugin) && !force) {
        throw new Error(`目標已包含 plugins/${PLUGIN_ID}。請使用 --force，在建立備份後覆蓋它。`);
    }
    const endpointSource = await readText(path.join(target, 'src/endpoints/backends/chat-completions.js'));
    const openAiSource = await readText(path.join(target, 'public/scripts/openai.js'));
    const configSource = await exists(path.join(target, 'config.yaml'))
        ? await readText(path.join(target, 'config.yaml'))
        : await readText(path.join(target, 'default/config.yaml'));
    const packageJson = JSON.parse(await readText(path.join(target, 'package.json')));
    const hasOpen = Boolean(packageJson.dependencies?.open || packageJson.devDependencies?.open);
    return {
        sourceRoot: source,
        targetRoot: target,
        endpointSource: patchChatCompletionsSource(endpointSource),
        openAiSource: patchOpenAiSource(openAiSource),
        configSource: updateConfig(configSource),
        warnings: hasOpen ? [] : ['目標 package.json 沒有宣告 Node 的 "open" 套件。使用 OAuth 登入前，請先在目標資料夾執行 npm install。'],
    };
}

async function prepareUninstall({ targetRoot }) {
    if (!targetRoot) throw new Error('刪除外掛需要指定 SillyTavern 目標資料夾。');
    const target = path.resolve(targetRoot);
    if (!await exists(path.join(target, 'package.json'))) {
        throw new Error('目標沒有 package.json；請選擇 SillyTavern 根目錄。');
    }
    for (const required of [
        'src/endpoints/backends/chat-completions.js',
        'public/scripts/openai.js',
    ]) {
        if (!await exists(path.join(target, required))) {
            throw new Error(`目標缺少 ${required}；請選擇完整的 SillyTavern 安裝資料夾。`);
        }
    }
    const endpointOriginal = await readText(path.join(target, 'src/endpoints/backends/chat-completions.js'));
    const openAiOriginal = await readText(path.join(target, 'public/scripts/openai.js'));
    return {
        targetRoot: target,
        endpointOriginal,
        openAiOriginal,
        endpointSource: unpatchChatCompletionsSource(endpointOriginal),
        openAiSource: unpatchOpenAiSource(openAiOriginal),
        warnings: ['保留現有的 enableServerPlugins 設定，因為其他伺服器外掛可能正在使用它。'],
    };
}

export async function installIntoSillyTavern({ sourceRoot = defaultSourceRoot, targetRoot, dryRun = false, force = false, noBuild = false } = {}) {
    const plan = await prepareInstall({ sourceRoot, targetRoot, force });
    const changedFiles = [
        'plugins/codex-oauth/**',
        'src/chat-completion-provider-registry.js',
        'public/scripts/chat-completion-provider-registry.js',
        'src/endpoints/backends/chat-completions.js',
        'public/scripts/openai.js',
        'config.yaml',
        'public/scripts/extensions/third-party/codex-oauth/**',
    ];
    if (dryRun) return { ...plan, changedFiles, dryRun: true };

    const backupDirectory = path.join(plan.targetRoot, BACKUP_DIRECTORY, new Date().toISOString().replace(/[:.]/g, '-'));
    try {
        await fs.mkdir(backupDirectory, { recursive: true });
        await backupTarget(plan.targetRoot, backupDirectory);
        const destinationPlugin = path.join(plan.targetRoot, 'plugins', PLUGIN_ID);
        const frontendOutput = path.join(plan.targetRoot, 'public', 'scripts', 'extensions', 'third-party', PLUGIN_ID);
        await removeTargetPath(plan.targetRoot, destinationPlugin);
        await removeTargetPath(plan.targetRoot, frontendOutput);
        await fs.mkdir(path.dirname(destinationPlugin), { recursive: true });
        await fs.cp(path.join(plan.sourceRoot, 'plugins', PLUGIN_ID), destinationPlugin, {
            recursive: true,
            force: true,
            filter: shouldCopyProviderPath,
        });
        await fs.mkdir(path.join(plan.targetRoot, 'src'), { recursive: true });
        await fs.mkdir(path.join(plan.targetRoot, 'public', 'scripts'), { recursive: true });
        await fs.copyFile(
            path.join(plan.sourceRoot, 'src', 'chat-completion-provider-registry.js'),
            path.join(plan.targetRoot, 'src', 'chat-completion-provider-registry.js'),
        );
        await fs.copyFile(
            path.join(plan.sourceRoot, 'public', 'scripts', 'chat-completion-provider-registry.js'),
            path.join(plan.targetRoot, 'public', 'scripts', 'chat-completion-provider-registry.js'),
        );
        await writeTextAtomic(path.join(plan.targetRoot, 'src/endpoints/backends/chat-completions.js'), plan.endpointSource);
        await writeTextAtomic(path.join(plan.targetRoot, 'public/scripts/openai.js'), plan.openAiSource);
        await writeTextAtomic(path.join(plan.targetRoot, 'config.yaml'), plan.configSource);

        if (!noBuild) {
            const build = spawnSync(process.execPath, ['scripts/build.js'], {
                cwd: destinationPlugin,
                encoding: 'utf8',
                windowsHide: true,
            });
            if (build.status !== 0) {
                throw new Error(`Frontend build failed:\n${build.stdout ?? ''}\n${build.stderr ?? ''}\n${build.error?.message ?? ''}`.trim());
            }
        }
    } catch (error) {
        await rollbackInstall({ targetRoot: plan.targetRoot, backupDirectory }).catch(() => {});
        const publicError = explainTargetWriteFailure(error, plan.targetRoot);
        throw new Error(`安裝未完成，已自動還原。${publicError.message}`, { cause: publicError });
    }
    return { ...plan, backupDirectory, changedFiles, dryRun: false };
}

export async function uninstallFromSillyTavern({ targetRoot, dryRun = false } = {}) {
    const plan = await prepareUninstall({ targetRoot });
    const changedFiles = [
        'plugins/codex-oauth/**',
        'src/chat-completion-provider-registry.js',
        'public/scripts/chat-completion-provider-registry.js',
        'src/endpoints/backends/chat-completions.js',
        'public/scripts/openai.js',
        'public/scripts/extensions/third-party/codex-oauth/**',
    ];
    if (dryRun) return { ...plan, changedFiles, dryRun: true };

    const backupDirectory = path.join(plan.targetRoot, BACKUP_DIRECTORY, new Date().toISOString().replace(/[:.]/g, '-'));
    try {
        await fs.mkdir(backupDirectory, { recursive: true });
        await backupTarget(plan.targetRoot, backupDirectory);
        for (const relativePath of [
            `plugins/${PLUGIN_ID}`,
            'src/chat-completion-provider-registry.js',
            'public/scripts/chat-completion-provider-registry.js',
            `public/scripts/extensions/third-party/${PLUGIN_ID}`,
        ]) {
            await removeTargetPath(plan.targetRoot, path.join(plan.targetRoot, relativePath));
        }
        if (plan.endpointSource !== plan.endpointOriginal) {
            await writeTextAtomic(path.join(plan.targetRoot, 'src/endpoints/backends/chat-completions.js'), plan.endpointSource);
        }
        if (plan.openAiSource !== plan.openAiOriginal) {
            await writeTextAtomic(path.join(plan.targetRoot, 'public/scripts/openai.js'), plan.openAiSource);
        }
    } catch (error) {
        await rollbackInstall({ targetRoot: plan.targetRoot, backupDirectory }).catch(() => {});
        const publicError = explainTargetWriteFailure(error, plan.targetRoot);
        throw new Error(`刪除外掛未完成，已自動還原。${publicError.message}`, { cause: publicError });
    }
    return { ...plan, backupDirectory, changedFiles, dryRun: false };
}

async function main() {
    try {
        const options = parseArgs(process.argv.slice(2));
        if (options.help) {
            console.log(usage());
            return;
        }
        if (!options.target) throw new Error(`需要指定 SillyTavern 目標資料夾。\n\n${usage()}`);
        if (options.rollback && options.uninstall) throw new Error('請只選擇 --rollback 或 --uninstall 其中一項。');
        if (options.rollback) {
            const result = await rollbackInstall({ targetRoot: options.target, backupDirectory: options.backup });
            console.log(`已從備份還原 Codex OAuth 安裝：${result.backupDirectory}`);
            console.log('請重新啟動 SillyTavern。');
            return;
        }
        if (options.uninstall) {
            const result = await uninstallFromSillyTavern({
                targetRoot: options.target,
                dryRun: options.dryRun,
            });
            console.log(result.dryRun ? 'Codex OAuth 刪除外掛預覽：' : 'Codex OAuth 外掛已刪除。');
            console.log(`目標：${result.targetRoot}`);
            if (result.backupDirectory) console.log(`備份：${result.backupDirectory}`);
            console.log(`變更：${result.changedFiles.join(', ')}`);
            for (const warning of result.warnings) console.warn(`注意：${warning}`);
            if (!result.dryRun) console.log('請重新啟動 SillyTavern，並在瀏覽器按 Ctrl+F5。');
            return;
        }
        const result = await installIntoSillyTavern({
            sourceRoot: defaultSourceRoot,
            targetRoot: options.target,
            dryRun: options.dryRun,
            force: options.force,
            noBuild: options.noBuild,
        });
        console.log(result.dryRun ? 'Codex OAuth 安裝預覽：' : 'Codex OAuth 安裝完成。');
        console.log(`目標：${result.targetRoot}`);
        if (result.backupDirectory) console.log(`備份：${result.backupDirectory}`);
        console.log(`變更：${result.changedFiles.join(', ')}`);
        for (const warning of result.warnings) console.warn(`注意：${warning}`);
        if (!result.dryRun) console.log('請重新啟動 SillyTavern，並在瀏覽器按 Ctrl+F5，再從 Codex（ChatGPT）登入 ChatGPT。');
    } catch (error) {
        console.error(`Codex OAuth 安裝器：${error.message}`);
        process.exitCode = 1;
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
