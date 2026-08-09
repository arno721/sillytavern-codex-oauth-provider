import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const pluginDirectory = path.resolve(scriptDirectory, '..');
const repositoryDirectory = path.resolve(pluginDirectory, '../..');
const sourceDirectory = path.join(pluginDirectory, 'frontend');
const targetDirectory = path.join(repositoryDirectory, 'public', 'scripts', 'extensions', 'third-party', 'codex-oauth');
const frontendFiles = ['manifest.json', 'index.js', 'settings.js', 'state.js', 'style.css'];

await fs.mkdir(targetDirectory, { recursive: true });
for (const file of frontendFiles) {
    await fs.copyFile(path.join(sourceDirectory, file), path.join(targetDirectory, file));
}
console.log(`Codex OAuth frontend installed at ${targetDirectory}`);
