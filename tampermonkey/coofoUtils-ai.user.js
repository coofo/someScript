// ==UserScript==
// @name         coofoUtils-ai
// @namespace    https://github.com/coofo/someScript
// @version      0.0.2
// @license      MIT License
// @description  AI 调用工具（OpenAI 兼容接口，流式返回）
// @author       coofo
// @downloadURL  https://github.com/coofo/someScript/raw/main/tampermonkey/coofoUtils-ai.user.js
// @supportURL   https://github.com/coofo/someScript/issues
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// ==/UserScript==

(function () {
    'use strict';

    class OpenAiClient {
        /**
         * @param {Object} options
         * @param {string} options.baseUrl 接口地址，如 https://api.example.com/v1，也支持直接传完整 /chat/completions 地址
         * @param {string} options.apiKey  令牌
         * @param {string} options.model   模型名称
         * @param {Object} [options.params]  默认请求体参数（如 temperature、max_tokens、top_p）
         * @param {Object} [options.headers] 默认请求头
         * @param {string} [options.requestType] 请求方式，'fetch'（默认）或 'gm'（使用 GM_xmlhttpRequest，可绕过 CORS）
         */
        constructor(options) {
            options = options || {};
            if (!options.baseUrl) {
                throw new Error('OpenAiClient: baseUrl 不能为空');
            }
            if (!options.model) {
                throw new Error('OpenAiClient: model 不能为空');
            }
            this.baseUrl = options.baseUrl;
            this.apiKey = options.apiKey || '';
            this.model = options.model;
            this.params = options.params || {};
            this.headers = options.headers || {};
            this.requestType = OpenAiClient.normalizeRequestType(options.requestType);
        }

        static normalizeRequestType(type) {
            const value = String(type || 'fetch').toLowerCase();
            if (value !== 'fetch' && value !== 'gm') {
                throw new Error("OpenAiClient: requestType 仅支持 'fetch' 或 'gm'，当前为: " + type);
            }
            return value;
        }

        get endpoint() {
            const base = String(this.baseUrl).trim().replace(/\/+$/, '');
            if (/\/chat\/completions$/.test(base)) {
                return base;
            }
            return base + '/chat/completions';
        }

        buildMessages(messages) {
            if (typeof messages === 'string') {
                return [{ role: 'user', content: messages }];
            }
            if (Array.isArray(messages)) {
                return messages;
            }
            if (messages && typeof messages === 'object') {
                return [messages];
            }
            throw new Error('OpenAiClient: messages 参数无效');
        }

        /**
         * 流式对话
         * @param {string|Array|Object} messages 字符串、单条消息对象或消息数组
         * @param {Object} [options]
         * @param {Function} [options.onDelta]     文本增量回调 (deltaText)
         * @param {Function} [options.onReasoning] 思考过程增量回调 (deltaText)
         * @param {Function} [options.onDone]      完成回调 ({ content, reasoning })
         * @param {Function} [options.onError]     出错回调 (error)
         * @param {AbortSignal} [options.signal]   取消信号
         * @param {Object} [options.params]        附加请求体参数（覆盖默认 params）
         * @param {Object} [options.headers]       附加请求头（覆盖默认 headers）
         * @param {string} [options.model]         临时覆盖模型名称
         * @returns {Promise<string>} 完整回复文本
         */
        async chatStream(messages, options) {
            options = options || {};
            const { onDelta, onReasoning, onDone, onError, signal } = options;

            const body = Object.assign({}, this.params, options.params, {
                model: options.model || this.model,
                messages: this.buildMessages(messages),
                stream: true
            });

            const headers = Object.assign({ 'Content-Type': 'application/json' }, this.headers, options.headers);
            if (this.apiKey && !headers.Authorization && !headers.authorization) {
                headers.Authorization = 'Bearer ' + this.apiKey;
            }

            const requestType = options.requestType
                ? OpenAiClient.normalizeRequestType(options.requestType)
                : this.requestType;

            let fullContent = '';
            let fullReasoning = '';

            try {
                const handleData = (rawData) => {
                    const data = rawData.trim();
                    if (!data || data === '[DONE]') {
                        return;
                    }
                    let json;
                    try {
                        json = JSON.parse(data);
                    } catch (e) {
                        return;
                    }
                    if (json.error) {
                        throw new Error('AI 返回错误: ' + (json.error.message || JSON.stringify(json.error)));
                    }
                    const choices = json.choices || [];
                    if (!choices.length) {
                        return;
                    }
                    const delta = choices[0].delta || choices[0].message || {};
                    const reasoning = delta.reasoning_content != null ? delta.reasoning_content : delta.reasoning;
                    if (typeof reasoning === 'string' && reasoning) {
                        fullReasoning += reasoning;
                        if (onReasoning) {
                            onReasoning(reasoning);
                        }
                    }
                    if (typeof delta.content === 'string' && delta.content) {
                        fullContent += delta.content;
                        if (onDelta) {
                            onDelta(delta.content);
                        }
                    }
                };

                let buffer = '';
                const processBuffer = (flush) => {
                    const lines = buffer.split(/\r?\n/);
                    buffer = flush ? '' : lines.pop();
                    for (const line of lines) {
                        if (!line.startsWith('data:')) {
                            continue;
                        }
                        handleData(line.slice(5));
                    }
                };

                if (requestType === 'gm') {
                    await this.requestByGm(this.endpoint, headers, body, (chunk) => {
                        buffer += chunk;
                        processBuffer(false);
                    }, signal);
                    processBuffer(true);
                } else {
                    const response = await fetch(this.endpoint, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify(body),
                        signal
                    });

                    if (!response.ok) {
                        let detail = '';
                        try {
                            detail = await response.text();
                        } catch (e) {
                            // ignore
                        }
                        throw new Error('AI 请求失败(' + response.status + ')' + (detail ? ': ' + detail.slice(0, 500) : ''));
                    }
                    if (!response.body) {
                        throw new Error('AI 请求失败: 响应不支持流式读取');
                    }

                    const reader = response.body.getReader();
                    const decoder = new TextDecoder('utf-8');

                    while (true) {
                        const chunk = await reader.read();
                        if (chunk.done) {
                            break;
                        }
                        buffer += decoder.decode(chunk.value, { stream: true });
                        processBuffer(false);
                    }
                    buffer += decoder.decode();
                    processBuffer(true);
                }

                const result = { content: fullContent, reasoning: fullReasoning };
                if (onDone) {
                    onDone(result);
                }
                return fullContent;
            } catch (err) {
                if (err && err.name === 'AbortError') {
                    throw err;
                }
                if (onError) {
                    onError(err);
                }
                throw err;
            }
        }

        /**
         * 通过 GM_xmlhttpRequest 发起流式请求（不受页面 CORS 限制）
         * @param {string} url
         * @param {Object} headers
         * @param {Object} body
         * @param {Function} onText    文本增量回调（传字符串）
         * @param {AbortSignal} [signal]
         * @returns {Promise<void>}
         */
        requestByGm(url, headers, body, onText, signal) {
            return new Promise((resolve, reject) => {
                if (typeof GM_xmlhttpRequest !== 'function') {
                    reject(new Error('当前环境不支持 GM_xmlhttpRequest，请使用 fetch 方式'));
                    return;
                }

                let settled = false;
                let handle = null;
                let processedLength = 0;

                const createAbortError = () => {
                    const err = new Error('请求已取消');
                    err.name = 'AbortError';
                    return err;
                };
                const settle = (err) => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    if (signal) {
                        signal.removeEventListener('abort', onAbort);
                    }
                    err ? reject(err) : resolve();
                };
                const onAbort = () => {
                    try {
                        if (handle) {
                            handle.abort();
                        }
                    } catch (e) {
                        // ignore
                    }
                    settle(createAbortError());
                };

                if (signal) {
                    if (signal.aborted) {
                        settle(createAbortError());
                        return;
                    }
                    signal.addEventListener('abort', onAbort);
                }

                const pushText = (text) => {
                    if (text.length <= processedLength) {
                        return;
                    }
                    const chunk = text.slice(processedLength);
                    processedLength = text.length;
                    onText(chunk);
                };

                handle = GM_xmlhttpRequest({
                    method: 'POST',
                    url,
                    headers,
                    data: JSON.stringify(body),
                    onprogress: (res) => {
                        if (settled) {
                            return;
                        }
                        if (res.status && (res.status < 200 || res.status >= 300)) {
                            return;
                        }
                        try {
                            pushText(res.responseText || '');
                        } catch (e) {
                            try {
                                if (handle) {
                                    handle.abort();
                                }
                            } catch (_) {
                                // ignore
                            }
                            settle(e);
                        }
                    },
                    onload: (res) => {
                        if (settled) {
                            return;
                        }
                        const text = res.responseText || '';
                        if (res.status < 200 || res.status >= 300) {
                            settle(new Error('AI 请求失败(' + res.status + ')' + (text ? ': ' + text.slice(0, 500) : '')));
                            return;
                        }
                        try {
                            pushText(text);
                        } catch (e) {
                            settle(e);
                            return;
                        }
                        settle(null);
                    },
                    onerror: (res) => {
                        settle(new Error('AI 请求失败: 网络错误' + (res && res.statusText ? ' ' + res.statusText : '')));
                    },
                    onabort: () => {
                        settle(createAbortError());
                    },
                    ontimeout: () => {
                        settle(new Error('AI 请求失败: 请求超时'));
                    }
                });
            });
        }

        /**
         * 非流式便捷调用：内部仍走流式，返回完整回复文本
         * @param {string|Array|Object} messages
         * @param {Object} [options] 同 chatStream 的 options
         * @returns {Promise<string>}
         */
        async chat(messages, options) {
            return await this.chatStream(messages, options);
        }
    }

    const PAGE = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;
    const ns = PAGE.coofoUtils = PAGE.coofoUtils || {};
    ns.ai = {
        createOpenAiClient: function (options) {
            return new OpenAiClient(options);
        }
    };
    if (PAGE !== window) {
        window.coofoUtils = window.coofoUtils || {};
        window.coofoUtils.ai = ns.ai;
    }
})();
