import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkUpstream, loadTracking } from './check-upstream.js';

const focusAreas = [
    ['OAuth', /client_id|issuer|oauth|scope|pkce|authorize|redirect/i],
    ['token exchange / refresh', /token|refresh|expires/i],
    ['account ID', /account.?id|organizations/i],
    ['routing / headers', /codex|responses|endpoint|header|originator/i],
    ['models / reasoning', /model|reasoning/i],
    ['streaming', /stream|websocket|sse/i],
];

function rawUrl(repository, commit, file) {
    return `https://raw.githubusercontent.com/${repository}/${commit}/${file}`;
}

async function rawText(repository, commit, file, fetchImpl) {
    const response = await fetchImpl(rawUrl(repository, commit, file));
    if (!response.ok) throw new Error(`Unable to read ${file} at ${commit}`);
    return response.text();
}

function focusedChanges(before, after) {
    const oldLines = new Set(before.split(/\r?\n/));
    const newLines = new Set(after.split(/\r?\n/));
    const changed = [
        ...before.split(/\r?\n/).filter(line => !newLines.has(line)).map(line => `- ${line.trim()}`),
        ...after.split(/\r?\n/).filter(line => !oldLines.has(line)).map(line => `+ ${line.trim()}`),
    ].filter(line => line.length > 2);
    return changed.filter(line => focusAreas.some(([, expression]) => expression.test(line))).slice(0, 16);
}

function affectedAreas(before, after) {
    return focusAreas
        .filter(([, expression]) => expression.test(before) || expression.test(after))
        .map(([name]) => name)
        .filter((name, index, values) => values.indexOf(name) === index);
}

export async function diffUpstream({ tracking, fetchImpl = globalThis.fetch } = {}) {
    tracking ??= await loadTracking();
    const result = await checkUpstream({ tracking, fetchImpl });
    if (!result.changed) return { ...result, diffs: [] };
    const diffs = await Promise.all(result.files.map(async (file) => {
        const [before, after] = await Promise.all([
            rawText(tracking.repository, result.oldCommit, file, fetchImpl),
            rawText(tracking.repository, result.currentCommit, file, fetchImpl),
        ]);
        return { file, areas: affectedAreas(before, after), lines: focusedChanges(before, after) };
    }));
    return { ...result, diffs };
}

function formatDiff(result, repository) {
    if (!result.changed) return 'OpenCode Codex upstream unchanged.';
    const lines = ['OpenCode Codex upstream changed.', ''];
    for (const diff of result.diffs) {
        lines.push(diff.file);
        lines.push(`Focus: ${diff.areas.join(', ') || 'manual review'}`);
        lines.push(`Old: https://github.com/${repository}/blob/${result.oldCommit}/${diff.file}`);
        lines.push(`New: https://github.com/${repository}/blob/${result.currentCommit}/${diff.file}`);
        if (diff.lines.length) lines.push(...diff.lines);
        else lines.push('Changed source requires manual focused review.');
        lines.push('');
    }
    return lines.join('\n');
}

async function main() {
    try {
        const tracking = await loadTracking();
        const result = await diffUpstream({ tracking });
        console.log(formatDiff(result, tracking.repository));
        if (result.changed) process.exitCode = 1;
    } catch (error) {
        console.error(`OpenCode upstream diff failed: ${error.message}`);
        process.exitCode = 2;
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
