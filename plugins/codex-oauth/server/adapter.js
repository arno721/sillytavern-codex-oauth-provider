import { toChatCompletionResponse, toResponsesRequest } from './upstream/protocol.js';

export const capabilities = Object.freeze({
    streaming: true,
    reasoning: true,
    temperature: false,
    tools: false,
    images: false,
});

/** Stable SillyTavern-to-Codex boundary. */
export function adaptSillyTavernRequest(body, reasoningEffort) {
    return toResponsesRequest({
        model: body.model,
        messages: body.messages,
        stream: body.stream,
        reasoningEffort,
    });
}

/** Stable Codex-to-SillyTavern boundary. */
export function adaptCodexResponse(response, model) {
    return toChatCompletionResponse(response, model);
}
