import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const trackingPath = path.resolve(scriptDirectory, '..', 'UPSTREAM.json');

function githubHeaders() {
    return {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'SillyTavern-Codex-OAuth-Upstream-Check',
    };
}

async function githubJson(url, fetchImpl) {
    const response = await fetchImpl(url, { headers: githubHeaders() });
    if (!response.ok) throw new Error(`GitHub API request failed (${response.status})`);
    return response.json();
}

async function fileBlobSha(repository, commit, file, fetchImpl) {
    const encodedPath = file.split('/').map(encodeURIComponent).join('/');
    const result = await githubJson(`https://api.github.com/repos/${repository}/contents/${encodedPath}?ref=${commit}`, fetchImpl);
    return result.sha;
}

export async function loadTracking(file = trackingPath) {
    return JSON.parse(await fs.readFile(file, 'utf8'));
}

/** Checks only files recorded in UPSTREAM.json; it never writes upstream code. */
export async function checkUpstream({ tracking, fetchImpl = globalThis.fetch } = {}) {
    tracking ??= await loadTracking();
    const current = await githubJson(`https://api.github.com/repos/${tracking.repository}/commits/${tracking.branch}`, fetchImpl);
    const currentCommit = current.sha;
    if (currentCommit === tracking.commit) {
        return { changed: false, oldCommit: tracking.commit, currentCommit, files: [] };
    }

    let changedFiles = [];
    try {
        const comparison = await githubJson(`https://api.github.com/repos/${tracking.repository}/compare/${tracking.commit}...${currentCommit}`, fetchImpl);
        const changed = new Set((comparison.files ?? []).map(file => file.filename));
        changedFiles = tracking.files.filter(file => changed.has(file));
    } catch {
        const pairs = await Promise.all(tracking.files.map(async (file) => ({
            file,
            oldSha: await fileBlobSha(tracking.repository, tracking.commit, file, fetchImpl),
            newSha: await fileBlobSha(tracking.repository, currentCommit, file, fetchImpl),
        })));
        changedFiles = pairs.filter(pair => pair.oldSha !== pair.newSha).map(pair => pair.file);
    }
    return { changed: changedFiles.length > 0, oldCommit: tracking.commit, currentCommit, files: changedFiles };
}

export function formatCheck(result) {
    if (!result.changed) return 'OpenCode Codex upstream unchanged.';
    return [
        'OpenCode Codex upstream changed.',
        '',
        'Old commit:',
        result.oldCommit,
        '',
        'Current commit:',
        result.currentCommit,
        '',
        'Changed:',
        ...result.files.map(file => `- ${file}`),
    ].join('\n');
}

async function main() {
    const json = process.argv.includes('--json');
    try {
        const result = await checkUpstream();
        console.log(json ? JSON.stringify(result) : formatCheck(result));
        if (result.changed) process.exitCode = 1;
    } catch (error) {
        console.error(`OpenCode upstream check failed: ${error.message}`);
        process.exitCode = 2;
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
