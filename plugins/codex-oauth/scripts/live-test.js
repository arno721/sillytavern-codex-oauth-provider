import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { setConfigFilePath } from '../../../src/util.js';
import { adaptCodexResponse, adaptSillyTavernRequest } from '../server/adapter.js';
import { EncryptedCredentialStore } from '../server/credentials.js';
import { collectCodexStream } from '../server/stream.js';
import { CodexUpstreamClient } from '../server/upstream/client.js';
import { CREDENTIAL_FILE_NAME } from '../server/upstream/constants.js';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryDirectory = path.resolve(scriptDirectory, '../../..');
setConfigFilePath(path.join(repositoryDirectory, 'config.yaml'));
const { getCookieSecret } = await import('../../../src/users.js');
const dataRoot = path.resolve(process.env.SILLYTAVERN_DATA_ROOT ?? path.join(repositoryDirectory, 'data'));
const userRoot = path.resolve(process.env.SILLYTAVERN_USER_ROOT ?? path.join(dataRoot, 'default-user'));
const userKey = process.env.SILLYTAVERN_USER_KEY ?? path.basename(userRoot);

const store = new EncryptedCredentialStore({
    filePath: path.join(userRoot, CREDENTIAL_FILE_NAME),
    masterSecret: getCookieSecret(dataRoot),
    identity: userKey,
});
const credentials = await store.read();
if (!credentials) {
    throw new Error('No authenticated ChatGPT credential was found. Sign in from SillyTavern first.');
}

const client = new CodexUpstreamClient();
const model = process.env.CODEX_OAUTH_LIVE_MODEL ?? 'gpt-5.5';
const requestId = `live-${Date.now()}`;
const payload = adaptSillyTavernRequest({
    model,
    stream: false,
    messages: [{ role: 'user', content: 'Reply exactly: OK' }],
});
const response = await client.request({ store, userKey, body: payload, requestId });
const completed = await collectCodexStream({ upstreamBody: response.body, model, requestId });
const result = adaptCodexResponse(completed, model);
const text = String(result.choices?.[0]?.message?.content ?? '').trim();
if (text !== 'OK') throw new Error(`Live response did not match expected output: ${text.slice(0, 80)}`);
console.log('Live Codex smoke test passed: OK');
