import archiver from 'archiver';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const pluginDirectory = path.resolve(scriptDirectory, '..');
const sourceRoot = path.resolve(pluginDirectory, '../..');
const packageMetadata = JSON.parse(await fsp.readFile(path.join(pluginDirectory, 'package.json'), 'utf8'));
const releaseDirectory = path.join(sourceRoot, 'release');
const installerName = `Codex-OAuth-SillyTavern-Installer-${packageMetadata.version}`;
const stagingDirectory = path.join(releaseDirectory, installerName);
const archivePath = path.join(releaseDirectory, `${installerName}.zip`);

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

async function copyRelative(relativePath) {
    const source = path.join(sourceRoot, relativePath);
    const destination = path.join(stagingDirectory, 'payload', relativePath);
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.cp(source, destination, { recursive: true, force: true, filter: shouldCopyProviderPath });
}

function createArchive(sourceDirectory, destination) {
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(destination);
        const archive = archiver('zip', { zlib: { level: 9 } });
        output.on('close', resolve);
        output.on('error', reject);
        archive.on('warning', error => {
            if (error.code !== 'ENOENT') reject(error);
        });
        archive.on('error', reject);
        archive.pipe(output);
        archive.directory(sourceDirectory, path.basename(sourceDirectory));
        archive.finalize();
    });
}

const readme = `# Codex（ChatGPT）OAuth Provider installer

1. 解壓縮本資料夾。
2. 雙擊 \`Install-CodexOAuth.cmd\`，在資料夾選擇器挑選 **SillyTavern 根目錄**（裡面要有 \`package.json\`）。
3. 安裝完成後重啟 SillyTavern，瀏覽器按 Ctrl+F5，然後在 API Connections 選擇 **Codex（ChatGPT）**。

也可在 PowerShell 執行：

\`\`\`powershell
.\\Install-CodexOAuth.ps1 -Target 'D:\\SillyTavern'
.\\Install-CodexOAuth.ps1 -Target 'D:\\SillyTavern' -DryRun
.\\Install-CodexOAuth.ps1 -Target 'D:\\SillyTavern' -Rollback
.\\Install-CodexOAuth.ps1 -Target 'D:\\SillyTavern' -Uninstall
\`\`\`

安裝器只支援已測試的 SillyTavern 1.18.0 source shape。它會先驗證目標、建立備份、複製 provider、套用必要的窄範圍 bridge、啟用 server plugins，並在失敗時還原。OAuth credential 不會包含在安裝包或被複製到目標。

\`-Uninstall\` 會建立新的可還原備份，然後刪除 Codex OAuth 外掛、Provider registry 與前端檔案，並移除由安裝器加入的 bridge；它會保留 \`enableServerPlugins\`，以免影響其他 server plugin。
`;

await fsp.rm(stagingDirectory, { recursive: true, force: true });
await fsp.mkdir(path.join(stagingDirectory, 'payload'), { recursive: true });
await copyRelative('plugins/codex-oauth');
await copyRelative('src/chat-completion-provider-registry.js');
await copyRelative('public/scripts/chat-completion-provider-registry.js');
await fsp.copyFile(path.join(sourceRoot, 'Install-CodexOAuth.ps1'), path.join(stagingDirectory, 'Install-CodexOAuth.ps1'));
await fsp.copyFile(path.join(sourceRoot, 'Install-CodexOAuth.cmd'), path.join(stagingDirectory, 'Install-CodexOAuth.cmd'));
await fsp.copyFile(path.join(sourceRoot, 'Rollback-CodexOAuth.ps1'), path.join(stagingDirectory, 'Rollback-CodexOAuth.ps1'));
await fsp.writeFile(path.join(stagingDirectory, 'README.md'), readme, 'utf8');
await fsp.rm(archivePath, { force: true });
await createArchive(stagingDirectory, archivePath);
const archive = await fsp.stat(archivePath);
if (!archive.size) throw new Error('Installer archive is empty.');
console.log(`Installer archive created: ${archivePath} (${archive.size} bytes)`);
