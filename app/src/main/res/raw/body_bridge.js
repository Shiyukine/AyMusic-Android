// Request body bridge (Android).
// WebView's shouldInterceptRequest cannot read POST/PUT/PATCH bodies. For URLs that the app intercepts
// (boundobject.shouldCaptureBody), this script sends the exact request bytes (base64) to native code
// before the request is made, so native can replay them.
// Installed with WebViewCompat.addDocumentStartJavaScript, so it runs in every frame (iframes included).
(() => {
    if (window.__bodyBridge) return;
    window.__bodyBridge = true;

    const bridge = () => window.boundobject;

    function toBase64(buffer) {
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        }
        return btoa(binary);
    }

    // Bytes of a body that can be read synchronously, or null (Blob, FormData, streams... are not handled here)
    function syncBytes(body) {
        if (typeof body === 'string') return new TextEncoder().encode(body).buffer;
        if (body instanceof ArrayBuffer) return body;
        if (ArrayBuffer.isView(body)) return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
        if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return new TextEncoder().encode(body.toString()).buffer;
        return null;
    }

    function wanted(absUrl) {
        const b = bridge();
        return !!(b && b.shouldCaptureBody && b.setPostBodyBase64 && b.shouldCaptureBody(absUrl));
    }

    function send(absUrl, buffer) {
        if (buffer) bridge().setPostBodyBase64(absUrl, toBase64(buffer));
    }

    // fetch
    const originalFetch = window.fetch;
    window.fetch = async function (input, init) {
        try {
            const isRequest = typeof Request !== 'undefined' && input instanceof Request;
            const method = String((init && init.method) || (isRequest ? input.method : 'GET')).toUpperCase();
            if (method !== 'GET' && method !== 'HEAD') {
                const absUrl = new URL(isRequest ? input.url : String(input), location.href).href;
                if (wanted(absUrl)) {
                    if (init && init.body != null) {
                        const body = init.body;
                        send(absUrl, typeof Blob !== 'undefined' && body instanceof Blob ? await body.arrayBuffer() : syncBytes(body));
                    } else if (isRequest && input.body) {
                        send(absUrl, await input.clone().arrayBuffer());
                    } else {
                        send(absUrl, new ArrayBuffer(0));
                    }
                }
            }
        } catch (e) {
            console.error('[body bridge] fetch', e);
        }
        return originalFetch.apply(this, arguments);
    };

    // XMLHttpRequest
    const xhrOpen = XMLHttpRequest.prototype.open;
    const xhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
        this.__bbMethod = String(method).toUpperCase();
        this.__bbUrl = url;
        return xhrOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
        const xhr = this;
        const args = arguments;
        try {
            if (xhr.__bbMethod && xhr.__bbMethod !== 'GET' && xhr.__bbMethod !== 'HEAD') {
                const absUrl = new URL(String(xhr.__bbUrl), location.href).href;
                if (wanted(absUrl)) {
                    if (typeof Blob !== 'undefined' && body instanceof Blob) {
                        // async read: send the request once the body has been handed over
                        body.arrayBuffer().then(
                            (buffer) => { try { send(absUrl, buffer); } catch (e) { } xhrSend.apply(xhr, args); },
                            () => xhrSend.apply(xhr, args)
                        );
                        return;
                    }
                    send(absUrl, body == null ? new ArrayBuffer(0) : syncBytes(body));
                }
            }
        } catch (e) {
            console.error('[body bridge] xhr', e);
        }
        return xhrSend.apply(this, arguments);
    };
})();
