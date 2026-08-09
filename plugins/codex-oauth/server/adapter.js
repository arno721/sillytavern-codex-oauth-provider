import { toChatCompletionResponse, toResponsesRequest } from './upstream/protocol.js';

export const capabilities = Object.freeze({
    streaming: true,
    reasoning: true,
    temperature: false,
    tools: false,
    images: false,
});

/** Stable SillyTavern-to-Codex boundary. */
export function adaptSillyTavernRequest(body, { reasoningEffort, serviceTier } = {}) {
    return toResponsesRequest({
        model: body.model,
        messages: body.messages,
        stream: body.stream,
        reasoningEffort,
        serviceTier,
    });
}

/** Stable Codex-to-SillyTavern boundary. */
export function adaptCodexResponse(response, model) {
    return toChatCompletionResponse(response, model);
}
