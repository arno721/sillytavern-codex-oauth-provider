import { CODEX_CAPABILITIES, FALLBACK_MODELS, OPENCODE_MODELS_ENDPOINT } from './constants.js';
import { CodexProviderError } from './errors.js';

const OPEN_CODE_ALLOWED_MODELS = new Set(FALLBACK_MODELS.map(model => model.id));
const OPEN_CODE_DISALLOWED_MODELS = new Set(['gpt-5.5-pro']);

function getReasoningEfforts(model) {
    const options = Array.isArray(model?.reasoning_options) ? model.reasoning_options : [model?.reasoning_options];
    const effort = options.find(option => option?.type === 'effort');
    return Array.isArray(effort?.values) ? effort.values.filter(value => typeof value === 'string') : [];
}

function getFastServiceTier(model) {
    const tier = model?.experimental?.modes?.fast?.provider?.body?.service_tier;
    return tier === 'priority' ? tier : null;
}

/** Mirrors the current OpenCode Codex model compatibility predicate. */
export function isOpenCodeCodexCompatible(model) {
    const id = String(model?.id ?? '');
    if (model?.options?.reasoningMode === 'pro') return false;
    if (OPEN_CODE_ALLOWED_MODELS.has(id)) return true;
    if (OPEN_CODE_DISALLOWED_MODELS.has(id) || id === 'gpt-5.6') return false;
    const match = id.match(/^gpt-(\d+\.\d+)/);
    return Boolean(match && Number.parseFloat(match[1]) > 5.4);
}

export function parseOpenCodeModelMetadata(payload) {
    const rawModels = Object.values(payload?.openai?.models ?? {});
    return rawModels
        .filter(isOpenCodeCodexCompatible)
        .map((model) => {
            const fastServiceTier = getFastServiceTier(model);
            return {
                id: String(model.id),
                name: String(model.name ?? model.id),
                contextLength: Number.isFinite(model?.limit?.context) ? model.limit.context : null,
                outputTokenLimit: Number.isFinite(model?.limit?.output) ? model.limit.output : null,
                capabilities: {
                    ...CODEX_CAPABILITIES,
                    reasoning: Boolean(model.reasoning),
                    reasoningEfforts: getReasoningEfforts(model),
                    fastMode: Boolean(fastServiceTier),
                    fastServiceTier,
                },
                source: 'opencode-models-dev',
            };
        })
        .sort((left, right) => left.name.localeCompare(right.name));
}

function fallbackModels() {
    return FALLBACK_MODELS.map((model) => ({
        ...model,
        contextLength: null,
        outputTokenLimit: null,
        capabilities: {
            ...CODEX_CAPABILITIES,
            reasoningEfforts: [],
            fastMode: Boolean(model.fastServiceTier),
            fastServiceTier: model.fastServiceTier ?? null,
        },
        source: 'opencode-fallback',
    }));
}

async function fetchJson(url, fetchImpl) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
        const response = await fetchImpl(url, {
            headers: { 'User-Agent': 'SillyTavern-Codex-OAuth-Provider' },
            signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    } finally {
        clearTimeout(timeout);
    }
}

export class ModelCatalog {
    constructor({ fetchImpl = globalThis.fetch, now = () => Date.now(), ttlMs = 5 * 60 * 1000, logger = console } = {}) {
        this.fetchImpl = fetchImpl;
        this.now = now;
        this.ttlMs = ttlMs;
        this.logger = logger;
        this.cached = null;
        this.expiresAt = 0;
        this.loading = null;
    }

    async list({ force = false } = {}) {
        if (!force && this.cached && this.expiresAt > this.now()) return this.cached;
        if (this.loading) return this.loading;
        this.loading = (async () => {
            try {
                const parsed = parseOpenCodeModelMetadata(await fetchJson(OPENCODE_MODELS_ENDPOINT, this.fetchImpl));
                this.cached = parsed.length > 0 ? parsed : fallbackModels();
            } catch {
                this.logger.warn?.('[codex-oauth] model metadata refresh failed; using tracked fallback models');
                this.cached = fallbackModels();
            } finally {
                this.expiresAt = this.now() + this.ttlMs;
                this.loading = null;
            }
            return this.cached;
        })();
        return this.loading;
    }

    async find(modelId) {
        const id = String(modelId ?? '').trim();
        if (!id) throw new CodexProviderError('MODEL_REQUIRED', 'Choose a Codex model or enter a model ID.', { status: 400 });
        const model = (await this.list()).find(item => item.id === id);
        return model ?? {
            id,
            name: id,
            contextLength: null,
            outputTokenLimit: null,
            capabilities: { ...CODEX_CAPABILITIES, reasoningEfforts: [] },
            source: 'manual',
        };
    }
}

/** @param {object} model @param {string|undefined} speedMode */
export function assertSupportedSpeedMode(model, speedMode) {
    const value = String(speedMode ?? 'standard').trim();
    if (!value || value === 'standard') return undefined;
    if (value !== 'fast') {
        throw new CodexProviderError('INVALID_SPEED_MODE', 'Choose Standard or Fast speed mode.', { status: 400 });
    }
    const serviceTier = model?.capabilities?.fastServiceTier;
    if (serviceTier !== 'priority') {
        throw new CodexProviderError('UNSUPPORTED_SPEED_MODE', 'The selected Codex model does not advertise Fast mode support.', { status: 400 });
    }
    return serviceTier;
}

/** @param {ReturnType<ModelCatalog['find']>} model @param {string|undefined} effort */
export function assertSupportedReasoning(model, effort) {
    const value = String(effort ?? '').trim();
    if (!value || value === 'auto') return undefined;
    const supported = model?.capabilities?.reasoningEfforts ?? [];
    if (!supported.includes(value)) {
        throw new CodexProviderError('UNSUPPORTED_REASONING', 'The selected reasoning effort is not supported by this Codex model.', { status: 400 });
    }
    return value;
}
