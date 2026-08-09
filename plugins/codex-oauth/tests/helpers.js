import { EventEmitter } from 'node:events';

export function textStream(chunks) {
    const encoder = new TextEncoder();
    return new ReadableStream({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
            controller.close();
        },
    });
}

export class FakeRequest extends EventEmitter {
    constructor({ body = {}, user = { directories: { root: '/test-user' }, profile: { handle: 'test-user' } } } = {}) {
        super();
        this.body = body;
        this.user = user;
    }
}

export class FakeResponse extends EventEmitter {
    constructor() {
        super();
        this.statusCode = 200;
        this.headers = new Map();
        this.headersSent = false;
        this.writableEnded = false;
        this.body = undefined;
        this.text = '';
    }

    status(status) {
        this.statusCode = status;
        return this;
    }

    set(name, value) {
        if (typeof name === 'object') {
            for (const [key, item] of Object.entries(name)) this.headers.set(key.toLowerCase(), String(item));
        } else {
            this.headers.set(String(name).toLowerCase(), String(value));
        }
        return this;
    }

    json(value) {
        this.headersSent = true;
        this.writableEnded = true;
        this.body = value;
        return this;
    }

    write(chunk) {
        this.headersSent = true;
        this.text += String(chunk);
        return true;
    }

    end(chunk = '') {
        if (chunk) this.write(chunk);
        this.writableEnded = true;
        this.emit('close');
        return this;
    }
}

export function abortError() {
    const error = new Error('aborted');
    error.name = 'AbortError';
    return error;
}

export async function nextTick() {
    await new Promise(resolve => setImmediate(resolve));
}
