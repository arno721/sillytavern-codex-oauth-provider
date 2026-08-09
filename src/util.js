/**
 * Test-only SillyTavern config shim.
 *
 * The real runtime resolves this API from the target SillyTavern checkout.
 * The installer never copies this file into a target.
 */
let testConfigPath = null;

export function setConfigFilePath(configFilePath) {
    testConfigPath = String(configFilePath);
}

export function getTestConfigFilePath() {
    return testConfigPath;
}
