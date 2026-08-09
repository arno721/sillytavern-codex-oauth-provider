export const DEFAULT_PROVIDER_SETTINGS = Object.freeze({
    model: '',
    manualModel: '',
    reasoningEffort: 'auto',
    showPromptStructure: false,
});

// Start new installs on the explicitly requested Luna model when the account
// exposes it, then fall back through the tracked compatibility set. Dynamic
// metadata can contain IDs that a particular ChatGPT subscription has not
// received yet.
export const PREFERRED_MODEL_IDS = Object.freeze([
    'gpt-5.6-luna',
    'gpt-5.5',
    'gpt-5.3-codex-spark',
    'gpt-5.4',
    'gpt-5.4-mini',
]);

/** @param {{id?: string}[]} models */
export function selectPreferredModel(models) {
    const available = Array.isArray(models) ? models : [];
    return PREFERRED_MODEL_IDS.find(id => available.some(model => model?.id === id))
        ?? String(available[0]?.id ?? '');
}

export function normalizeProviderSettings(value) {
    const input = value && typeof value === 'object' ? value : {};
    return {
        model: typeof input.model === 'string' ? input.model : DEFAULT_PROVIDER_SETTINGS.model,
        manualModel: typeof input.manualModel === 'string' ? input.manualModel : DEFAULT_PROVIDER_SETTINGS.manualModel,
        reasoningEffort: typeof input.reasoningEffort === 'string' ? input.reasoningEffort : DEFAULT_PROVIDER_SETTINGS.reasoningEffort,
        showPromptStructure: Boolean(input.showPromptStructure),
    };
}
