# coofoUtils-ai

AI 调用工具，兼容 OpenAI 的 `/chat/completions` 接口，基于 `fetch + ReadableStream` 实现 SSE 流式返回。

## 文件

`tampermonkey/coofoUtils-ai.user.js`

暴露入口：`window.coofoUtils.ai.createAiClient`

## 快速开始

```js
const { createAiClient } = window.coofoUtils.ai;

const client = createAiClient({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-xxx',
    model: 'gpt-4o'
});

const text = await client.chat('你好');
console.log(text);
```

## 创建客户端

```js
const client = createAiClient({
    baseUrl: 'https://api.example.com/v1', // 必填，支持 .../v1 或完整 .../chat/completions 地址
    apiKey: 'sk-xxx',                      // 令牌，为空时不发送 Authorization 头
    model: 'gpt-4o',                       // 必填，模型名称
    params: { temperature: 0.7 },          // 可选，默认请求体参数
    headers: { 'X-Custom': '1' },          // 可选，默认请求头
    requestType: 'fetch'                   // 可选，'fetch'（默认，使用原生 fetch）或 'gm'（使用 GM_xmlhttpRequest，可绕过 CORS）
});
```

- `baseUrl` 会去掉末尾 `/`，若未以 `/chat/completions` 结尾则自动补全。
- `apiKey` 非空且请求头中未自定义 `Authorization` / `authorization` 时，自动添加 `Bearer ${apiKey}`。
- `params` 会与请求级 `options.params` 合并，请求级优先。
- `requestType` 控制请求通道：`fetch` 走浏览器原生 `fetch`（需接口支持 CORS）；`gm` 走 `GM_xmlhttpRequest`（需脚本声明 `@grant GM_xmlhttpRequest`，不受页面 CORS 限制）。

## 方法

### `chatStream(messages, options)`

流式对话，返回 `Promise<string>`（完整回复文本）。

`messages` 支持：

- 字符串：自动包装为 `{ role: 'user', content: '...' }`
- 单条消息对象：`{ role, content }`
- 消息数组：OpenAI 格式数组

`options`：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `onDelta` | `(deltaText) => void` | 文本增量回调 |
| `onReasoning` | `(deltaText) => void` | 思考过程增量回调，解析 `reasoning_content` 或 `reasoning` 字段 |
| `onDone` | `({ content, reasoning }) => void` | 流结束回调 |
| `onError` | `(error) => void` | 出错回调 |
| `signal` | `AbortSignal` | 取消信号 |
| `params` | `Object` | 附加请求体参数，覆盖默认 `params` |
| `headers` | `Object` | 附加请求头，覆盖默认 `headers` |
| `model` | `string` | 临时覆盖模型名称 |
| `requestType` | `'fetch' \| 'gm'` | 临时覆盖请求方式，优先级高于客户端配置 |

流式示例：

```js
const controller = new AbortController();

const fullText = await client.chatStream(
    [
        { role: 'system', content: '你是一个简洁的中文助手' },
        { role: 'user', content: '介绍一下自己' }
    ],
    {
        onDelta: (t) => console.log('content:', t),
        onReasoning: (t) => console.log('reasoning:', t),
        onDone: ({ content, reasoning }) => console.log('done', content, reasoning),
        onError: (err) => console.error('error:', err),
        signal: controller.signal,
        params: { max_tokens: 2048 }
    }
);
```

### `chat(messages, options)`

便捷方法，内部调用 `chatStream`，忽略回调，返回完整回复文本。参数与 `chatStream` 相同。

## 设置系统提示词

在 `messages` 数组首位传入 `system` 消息：

```js
await client.chat([
    { role: 'system', content: '你是一个简洁的中文助手' },
    { role: 'user', content: '你好' }
]);
```

## 多轮对话

```js
const history = [
    { role: 'system', content: '你是一个简洁的中文助手' }
];

history.push({ role: 'user', content: '你好' });
const reply1 = await client.chat(history);
history.push({ role: 'assistant', content: reply1 });

history.push({ role: 'user', content: '继续' });
const reply2 = await client.chat(history);
```

## 取消请求

```js
const controller = new AbortController();
client.chatStream('写一部长篇小说', { signal: controller.signal });

// 需要时取消
controller.abort();
```

主动取消时 Promise 会以 `AbortError` reject，不会触发 `onError`。

## 错误处理

- HTTP 非 2xx：抛出 `Error`，信息包含状态码和响应文本前 500 字符，并触发 `onError`。
- 响应体不支持流式读取：抛出 `Error` 并触发 `onError`。
- SSE 中返回 `{ error }` 对象：抛出 `Error`（包含错误信息）并触发 `onError`。
- 无法解析的 `data:` 行会被跳过。
- 注意：即使提供了 `onError`，Promise 依然会 reject，调用方需要 `try/catch` 或 `.catch()` 处理。

```js
try {
    await client.chat('你好', { onError: (err) => console.error(err) });
} catch (err) {
    console.error('请求失败', err);
}
```

## 注意事项

- 默认使用浏览器原生 `fetch` 流式读取，接口需支持 CORS；将 `requestType` 设为 `'gm'` 后改用 `GM_xmlhttpRequest`（基于 `onprogress` 的 `responseText` 增量解析 SSE），可绕过 CORS。
- 不涉及图片等多模态输入，但 `messages` 中的 `content` 会原样透传。
