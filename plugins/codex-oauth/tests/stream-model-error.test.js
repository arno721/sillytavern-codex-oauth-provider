import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { mapUpstreamHttpError } from '../server/upstream/errors.js';
import { assertSupportedReasoning, assertSupportedSpeedMode, parseOpenCodeModelMetadata } from '../server/upstream/models.js';
import { DEFAULT_STREAM_HEARTBEAT_MS, collectCodexStream, forwardCodexStream, parseSse } from '../server/stream.js';
import { FakeResponse, textStream } from './helpers.js';

const fixtureDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test('SSE parser handles split packets and forwards text as native chat-completion chunks', async () => {
    assert.equal(DEFAULT_STREAM_HEARTBEAT_MS, 100);
    const fixture = await fs.readFile(path.join(fixtureDirectory, 'codex-responses.sse'), 'utf8');
    const raw = [fixture.slice(0, 37), fixture.slice(37, 116), fixture.slice(116)];
    const packets = [];
    for await (const packet of parseSse(textStream(raw))) packets.push(packet);
    assert.equal(packets.length, 3);
    assert.equal(packets[0].event, 'response.output_text.delta');

    const response = new FakeResponse();
    await forwardCodexStream({ upstreamBody: textStream(raw), response, model: 'gpt-5.5', requestId: 'stream-1' });
    assert.match(response.text, /"content":"Hel"/);
    assert.match(response.text, /"content":"lo"/);
    assert.match(response.text, /"finish_reason":"stop"/);
    assert.match(response.text, /data: \[DONE\]/);

    const collected = await collectCodexStream({ upstreamBody: textStream(raw), model: 'gpt-5.5', requestId: 'normal-1' });
    assert.equal(collected.output_text, 'Hello');
    assert.equal(collected.id, 'normal-1');
});

test('model metadata keeps current OpenCode reasoning options and manual validation is strict', async () => {
    const modelFixture = JSON.parse(await fs.readFile(path.join(fixtureDirectory, 'opencode-models.json'), 'utf8'));
    const models = parseOpenCodeModelMetadata(modelFixture);
    assert.deepEqual(models.map(model => model.id), ['gpt-5.5']);
    assert.deepEqual(models[0].capabilities.reasoningEfforts, ['none', 'low', 'medium', 'high', 'xhigh']);
    assert.equal(models[0].capabilities.fastMode, true);
    assert.equal(models[0].capabilities.fastServiceTier, 'priority');
    assert.equal(assertSupportedReasoning(models[0], 'high'), 'high');
    assert.equal(assertSupportedSpeedMode(models[0], 'fast'), 'priority');
    assert.throws(() => assertSupportedReasoning(models[0], 'ultra'), error => error.code === 'UNSUPPORTED_REASONING');
    assert.throws(() => assertSupportedSpeedMode({ capabilities: {} }, 'fast'), error => error.code === 'UNSUPPORTED_SPEED_MODE');
});

test('upstream errors are mapped to user-actionable codes without echoing backend detail', async () => {
    const quota = await mapUpstreamHttpError(new Response(JSON.stringify({ error: { code: 'insufficient_quota', message: 'private upstream detail' } }), { status: 429 }));
    const incompatible = await mapUpstreamHttpError(new Response('hidden detail', { status: 404 }));
    assert.equal(quota.code, 'QUOTA_EXHAUSTED');
    assert.equal(incompatible.code, 'BACKEND_INCOMPATIBLE');
    assert.equal(incompatible.message.includes('hidden detail'), false);
});
