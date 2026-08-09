import { CodexProviderError } from './upstream/errors.js';

const ROLES = new Set(['system', 'developer', 'user', 'assistant']);
const SPEED_MODES = new Set(['standard', 'fast']);
const LOG_LEVELS = new Set(['brief', 'normal', 'detailed']);

function assertContent(content) {
    if (typeof content === 'string') return;
    if (Array.isArray(content) && content.every(part => part && typeof part === 'object')) return;
    throw new CodexProviderError('INVALID_MESSAGE_CONTENT', 'Each SillyTavern message must contain text content.', { status: 400 });
}

/** Validates request structure only; it does not modify, order, or concatenate messages. */
export function validateGenerateRequest(body) {
    if (!body || typeof body !== 'object') {
        throw new CodexProviderError('INVALID_REQUEST', 'Generation request is missing.', { status: 400 });
    }
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
        throw new CodexProviderError('INVALID_MESSAGES', 'Generation request must include at least one SillyTavern message.', { status: 400 });
    }
    for (const message of body.messages) {
        if (!message || typeof message !== 'object' || !ROLES.has(message.role)) {
            throw new CodexProviderError('INVALID_MESSAGE_ROLE', 'Codex supports system, developer, user, and assistant message roles.', { status: 400 });
        }
        assertContent(message.content);
    }
    if (Array.isArray(body.tools) && body.tools.length > 0) {
        throw new CodexProviderError('TOOLS_UNSUPPORTED', 'This Codex provider does not send SillyTavern tool schemas.', { status: 400 });
    }
    if (typeof body.model !== 'string' || body.model.trim().length === 0) {
        throw new CodexProviderError('MODEL_REQUIRED', 'Choose a Codex model or enter a model ID.', { status: 400 });
    }
}

export function requestedReasoningEffort(body) {
    const effort = body?.codex_oauth?.reasoningEffort;
    return typeof effort === 'string' ? effort : undefined;
}

export function requestedSpeedMode(body) {
    const value = body?.codex_oauth?.speedMode ?? 'standard';
    if (typeof value !== 'string' || !SPEED_MODES.has(value)) {
        throw new CodexProviderError('INVALID_SPEED_MODE', 'Choose Standard or Fast speed mode.', { status: 400 });
    }
    return value;
}

export function requestedLogLevel(body) {
    const value = body?.codex_oauth?.logLevel ?? 'normal';
    if (typeof value !== 'string' || !LOG_LEVELS.has(value)) {
        throw new CodexProviderError('INVALID_LOG_LEVEL', 'Choose Brief, Normal, or Detailed logging.', { status: 400 });
    }
    return value;
}
