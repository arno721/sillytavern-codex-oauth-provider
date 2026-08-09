/**
 * Test-only SillyTavern user-secret shim.
 *
 * The real runtime resolves this API from the target SillyTavern checkout.
 * The installer never copies this file into a target.
 */
export function getCookieSecret() {
    if (!process.execArgv.includes('--test')) {
        throw new Error('This test-only shim is not a SillyTavern runtime module. Install the provider into SillyTavern.');
    }
    return 'codex-oauth-public-test-secret';
}
