import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const pluginDirectory = path.resolve(scriptDirectory, '..');
const sourceRoot = path.resolve(pluginDirectory, '../..');
const packageMetadata = JSON.parse(fs.readFileSync(path.join(pluginDirectory, 'package.json'), 'utf8'));
const installerName = `Codex-OAuth-SillyTavern-Installer-${packageMetadata.version}`;
const archivePath = path.join(sourceRoot, 'release', `${installerName}.zip`);
const guiRevision = 'r7';
const latestOutputPath = path.join(sourceRoot, 'release', `${installerName}-GUI.exe`);
const outputArgumentIndex = process.argv.indexOf('--output');
if (outputArgumentIndex >= 0 && !process.argv[outputArgumentIndex + 1]) throw new Error('--output requires an EXE path.');
const outputPath = outputArgumentIndex >= 0
    ? path.resolve(sourceRoot, process.argv[outputArgumentIndex + 1])
    : path.join(sourceRoot, 'release', `${installerName}-GUI-${guiRevision}.exe`);
const sourcePath = path.join(sourceRoot, 'installer-gui', 'CodexOAuthGuiInstaller.cs');
const frameworkRoot = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET');
const compilerCandidates = [
    path.join(frameworkRoot, 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(frameworkRoot, 'Framework', 'v4.0.30319', 'csc.exe'),
];
const compilerPath = compilerCandidates.find(candidate => fs.existsSync(candidate));

function run(command, args, options = {}) {
    const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, ...options });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`${path.basename(command)} exited with status ${result.status}.`);
}

if (process.platform !== 'win32') throw new Error('The GUI installer can only be built on Windows.');
if (!compilerPath) throw new Error('Microsoft C# compiler (csc.exe) was not found.');
if (!fs.existsSync(sourcePath)) throw new Error(`GUI source is missing: ${sourcePath}`);

run(process.execPath, ['scripts/package-installer.js'], { cwd: pluginDirectory });
if (!fs.existsSync(archivePath)) throw new Error(`Installer archive was not created: ${archivePath}`);

const frameworkDirectory = path.dirname(compilerPath);
const references = [
    'System.dll',
    'System.Core.dll',
    'System.Drawing.dll',
    'System.Windows.Forms.dll',
    'System.IO.Compression.dll',
    'System.IO.Compression.FileSystem.dll',
].map(file => path.join(frameworkDirectory, file));
for (const reference of references) {
    if (!fs.existsSync(reference)) throw new Error(`Required .NET reference is missing: ${reference}`);
}

fs.rmSync(outputPath, { force: true });
run(compilerPath, [
    '/nologo',
    '/target:winexe',
    '/platform:anycpu',
    '/optimize+',
    '/warn:4',
    `/out:${outputPath}`,
    ...references.map(reference => `/reference:${reference}`),
    `/resource:${archivePath},CodexOAuthPayload.zip`,
    sourcePath,
]);

const executable = fs.readFileSync(outputPath);
if (executable.length < 1024 || executable[0] !== 0x4d || executable[1] !== 0x5a) {
    throw new Error('GUI installer output is not a valid Windows executable.');
}
console.log(`GUI installer created: ${outputPath} (${executable.length} bytes)`);
if (outputArgumentIndex < 0) {
    try {
        fs.copyFileSync(outputPath, latestOutputPath);
        console.log(`Latest GUI installer updated: ${latestOutputPath}`);
    } catch (error) {
        if (!['EBUSY', 'EPERM'].includes(error?.code)) throw error;
        console.warn(`Latest GUI installer is currently in use and was not replaced: ${latestOutputPath}`);
        console.warn(`Use the newly built revisioned installer instead: ${outputPath}`);
    }
}
