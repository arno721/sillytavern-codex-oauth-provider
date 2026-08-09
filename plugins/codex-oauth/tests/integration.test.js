import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { setConfigFilePath } from '../../../src/util.js';
import { FakeRequest, FakeResponse, abortError, nextTick, textStream } from './helpers.js';

// routes.js imports SillyTavern's user module, whose configuration singleton is
// normally initialized by server.js. Set the normal default config first so the
// service can be integration-tested without starting the full server.
const testDirectory = path.dirname(fileURLToPath(import.meta.url));
setConfigFilePath(path.resolve(testDirectory, '../../..', 'default', 'config.yaml'));
const { createCodexService } = await import('../server/routes.js');

function createMemoryStoreFactory() {
    const records = new Map();
    return {
        records,
        factory(user) {
            const key = user.root;
            return {
                key,
                async read() { return records.get(key) ?? null; },
                async write(value) { records.set(key, structuredClone(value)); },
                async clear() { records.delete(key); },
            };
        },
    };
}

function user() {
    return { directories: { root: '/integration-user' }, profile: { handle: 'integration-user' } };
}

function generateRequest({ model = 'gpt-5.5', stream = false, content = 'Reply exactly: OK', speedMode = 'standard', logLevel = 'normal' } = {}) {
    return new FakeRequest({
        user: user(),
        body: {
            chat_completion_source: 'codex-oauth',
            model,
            stream,
            messages: [{ role: 'system', content: 'SYSTEM_TEST_123' }, { role: 'user', content }],
            codex_oauth: { reasoningEffort: 'low', speedMode, logLevel },
        },
    });
}

test('service integration covers unauthenticated state, login persistence, normal/streaming generation, stop, and logout', async () => {
    const memory = createMemoryStoreFactory();
    const received = [];
    let stopStarted;
    const loginManager = {
        async start({ onTokens }) {
            await onTokens({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600 });
        },
        async cancel() { return false; },
        async shutdown() {},
    };
    const client = {
        async refreshCredentials() { throw new Error('refresh not expected'); },
        async request({ body, signal }) {
            received.push(body);
            if (body.model === 'gpt-stop') {
                stopStarted?.();
                return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(abortError()), { once: true }));
            }
            if (body.stream) {
                return new Response(textStream([
                    'data: {"type":"response.output_text.delta","delta":"O"}\n\n',
                    'data: {"type":"response.output_text.delta","delta":"K"}\n\n',
                    'data: {"type":"response.completed"}\n\n',
                ]), { status: 200, headers: { 'content-type': 'text/event-stream' } });
            }
            return new Response(JSON.stringify({ id: 'response-normal', model: body.model, output_text: 'OK', usage: { input_tokens: 2, output_tokens: 1 } }), { status: 200 });
        },
    };
    const models = {
        async list() {
            return [{ id: 'gpt-5.5', capabilities: { reasoningEfforts: ['low'], fastMode: true, fastServiceTier: 'priority' } }];
        },
        async find(id) {
            return { id, name: id, capabilities: { reasoningEfforts: ['low'], fastMode: true, fastServiceTier: 'priority' } };
        },
    };
    const service = createCodexService({
        credentialStoreFactory: memory.factory,
        client,
        models,
        loginManager,
        logger: { info() {}, warn() {} },
        now: () => 1_000,
    });

    const beforeLogin = new FakeRequest({ user: user(), body: { chat_completion_source: 'codex-oauth' } });
    assert.deepEqual(await service.status(beforeLogin), {
        authenticated: false,
        upstream: { opencodeCommit: '38e10eb1408feb700021b8e8766fb0ab41bf84e2' },
        capabilities: { streaming: true, reasoning: true, temperature: false, tools: false, images: false },
    });
    const unavailable = new FakeResponse();
    await service.connectionStatus(beforeLogin, unavailable);
    assert.equal(unavailable.statusCode, 401);
    assert.equal(unavailable.body.error.code, 'NOT_AUTHENTICATED');

    await service.login(beforeLogin);
    assert.equal((await service.status(beforeLogin)).authenticated, true);
    assert.equal(memory.records.get('/integration-user').accessToken, 'access');

    const normalResponse = new FakeResponse();
    await service.generate(generateRequest(), normalResponse);
    assert.equal(normalResponse.statusCode, 200);
    assert.equal(normalResponse.body.choices[0].message.content, 'OK');
    assert.equal(received[0].stream, true);
    assert.deepEqual(received[0].input, [
        { role: 'system', content: 'SYSTEM_TEST_123' },
        { role: 'user', content: 'Reply exactly: OK' },
    ]);
    assert.equal(JSON.stringify(received[0]).toLowerCase().includes('tools'), false);

    const fastResponse = new FakeResponse();
    await service.generate(generateRequest({ speedMode: 'fast' }), fastResponse);
    assert.equal(fastResponse.statusCode, 200);
    assert.equal(received[1].service_tier, 'priority');

    const streamedResponse = new FakeResponse();
    await service.generate(generateRequest({ stream: true }), streamedResponse);
    assert.equal(streamedResponse.statusCode, 200);
    assert.match(streamedResponse.text, /"content":"O"/);
    assert.match(streamedResponse.text, /"content":"K"/);
    assert.match(streamedResponse.text, /data: \[DONE\]/);

    const stopResponse = new FakeResponse();
    const stopped = new Promise(resolve => { stopStarted = resolve; });
    const stopGeneration = service.generate(generateRequest({ model: 'gpt-stop' }), stopResponse);
    await stopped;
    await nextTick();
    const requestId = stopResponse.headers.get('x-codex-request-id');
    assert.equal(typeof requestId, 'string');
    assert.equal(service.cancel(requestId), true);
    await stopGeneration;
    assert.equal(stopResponse.statusCode, 499);
    assert.equal(stopResponse.body.error.code, 'REQUEST_CANCELLED');
    assert.equal(service.cancel(requestId), false);

    await service.logout(beforeLogin);
    assert.equal((await service.status(beforeLogin)).authenticated, false);
    await service.shutdown();
});

test('stream opens immediately and sends no-op heartbeats while Codex is still thinking', async () => {
    const memory = createMemoryStoreFactory();
    memory.records.set('/integration-user', {
        accessToken: 'access',
        refreshToken: 'refresh',
        expiresAt: Date.now() + 3_600_000,
    });
    const logs = [];
    let resolveUpstream;
    const client = {
        async refreshCredentials() { throw new Error('refresh not expected'); },
        request() {
            return new Promise(resolve => { resolveUpstream = resolve; });
        },
    };
    const models = {
        async find(id) {
            return { id, name: id, capabilities: { reasoningEfforts: ['low'], fastMode: true, fastServiceTier: 'priority' } };
        },
    };
    const service = createCodexService({
        credentialStoreFactory: memory.factory,
        client,
        models,
        loginManager: { async shutdown() {} },
        logger: { info(message) { logs.push(message); }, warn(message) { logs.push(message); } },
        streamHeartbeatMs: 5,
    });

    const response = new FakeResponse();
    const generation = service.generate(generateRequest({ stream: true, model: 'gpt-5.6-luna', logLevel: 'detailed' }), response);
    await nextTick();

    // The client has not resolved yet, but SillyTavern already has a valid SSE
    // response and receives empty chunks rather than an idle connection.
    assert.equal(response.statusCode, 200);
    assert.match(response.text, /"role":"assistant","content":""/);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.match(response.text, /"delta":\{\}/);
    assert.ok(logs.some(message => message.includes('stream keepalive sent')));

    resolveUpstream(new Response(textStream([
        'data: {"type":"response.created"}\n\n',
        'data: {"type":"response.output_text.delta","delta":"OK"}\n\n',
        'data: {"type":"response.completed"}\n\n',
    ]), { status: 200 }));
    await generation;

    assert.match(response.text, /"content":"OK"/);
    assert.match(response.text, /data: \[DONE\]/);
    assert.ok(logs.some(message => message.includes('request dispatching upstream')));
    assert.ok(logs.some(message => message.includes('upstream first event received')));
    assert.ok(logs.some(message => message.includes('upstream first text delta received')));
    await service.shutdown();
});

test('request log levels provide brief, normal, and detailed output without prompt content', async () => {
    const memory = createMemoryStoreFactory();
    memory.records.set('/integration-user', {
        accessToken: 'access',
        refreshToken: 'refresh',
        expiresAt: Date.now() + 3_600_000,
    });
    const logs = [];
    const client = {
        async request() {
            return new Response(textStream([
                'data: {"type":"response.output_text.delta","delta":"OK"}\n\n',
                'data: {"type":"response.completed"}\n\n',
            ]), { status: 200 });
        },
    };
    const models = {
        async find(id) {
            return { id, name: id, capabilities: { reasoningEfforts: ['low'], fastMode: true, fastServiceTier: 'priority' } };
        },
    };
    const service = createCodexService({
        credentialStoreFactory: memory.factory,
        client,
        models,
        loginManager: { async shutdown() {} },
        logger: { info(message) { logs.push(message); }, warn(message) { logs.push(message); } },
    });

    await service.generate(generateRequest({ logLevel: 'brief', content: 'PRIVATE_BRIEF_PROMPT' }), new FakeResponse());
    const brief = logs.splice(0).join('\n');
    assert.match(brief, /request started/);
    assert.match(brief, /request completed/);
    assert.doesNotMatch(brief, /dispatching|upstream response|first event|first text delta/);

    await service.generate(generateRequest({ logLevel: 'normal', content: 'PRIVATE_NORMAL_PROMPT' }), new FakeResponse());
    const normal = logs.splice(0).join('\n');
    assert.match(normal, /request dispatching upstream/);
    assert.match(normal, /upstream first text delta received/);
    assert.doesNotMatch(normal, /upstream response received|upstream first event received/);

    await service.generate(generateRequest({ logLevel: 'detailed', content: 'PRIVATE_DETAILED_PROMPT' }), new FakeResponse());
    const detailed = logs.splice(0).join('\n');
    assert.match(detailed, /upstream response received/);
    assert.match(detailed, /upstream first event received/);
    assert.doesNotMatch(`${brief}\n${normal}\n${detailed}`, /PRIVATE_(BRIEF|NORMAL|DETAILED)_PROMPT/);
    await service.shutdown();
});
