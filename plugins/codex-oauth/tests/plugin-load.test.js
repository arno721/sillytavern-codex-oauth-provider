import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { getChatCompletionProvider } from '../../../src/chat-completion-provider-registry.js';
import { setConfigFilePath } from '../../../src/util.js';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
setConfigFilePath(path.resolve(testDirectory, '../../..', 'default', 'config.yaml'));
const plugin = await import('../server/index.js');

test('server plugin loads, registers the Codex provider, and exposes its management routes', async () => {
    const routes = [];
    const router = {
        get(route, handler) { routes.push(['GET', route, handler]); },
        post(route, handler) { routes.push(['POST', route, handler]); },
    };
    assert.equal(plugin.info.id, 'codex-oauth');
    assert.equal(getChatCompletionProvider('codex-oauth'), undefined);
    await plugin.init(router);
    const provider = getChatCompletionProvider('codex-oauth');
    assert.equal(typeof provider.status, 'function');
    assert.equal(typeof provider.generate, 'function');
    assert.deepEqual(routes.map(([method, route]) => `${method} ${route}`), [
        'GET /status',
        'POST /auth/login',
        'POST /auth/logout',
        'POST /auth/refresh',
        'POST /models',
        'POST /cancel/:requestId',
    ]);
    await plugin.exit();
    assert.equal(getChatCompletionProvider('codex-oauth'), undefined);
});
