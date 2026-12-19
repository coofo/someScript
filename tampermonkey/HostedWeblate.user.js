// ==UserScript==
// @name         HostedWeblate ai 辅助翻译
// @namespace    https://github.com/coofo/someScript
// @version      0.0.12
// @license      AGPL License
// @description  HostedWeblate ai 辅助翻译，让ai帮你初翻，暂只支持openai兼容接口
// @author       coofo
// @updateURL    https://github.com/coofo/someScript/raw/main/tampermonkey/HostedWeblate.user.js
// @downloadURL  https://github.com/coofo/someScript/raw/main/tampermonkey/HostedWeblate.user.js
// @supportURL   https://github.com/coofo/someScript/issues
// @include      https://hosted.weblate.org/translate/*/*/*/?*
// @require      https://update.greasyfork.org/scripts/442002/1153835/coofoUtils.js
// @require      https://update.greasyfork.org/scripts/602860/1980153/coofoUtils-settingsPanel.js
// @require      https://update.greasyfork.org/scripts/611384/2037372/coofoUtils-ai.js
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// ==/UserScript==


(function (tools) {
    'use strict';

    let setting = {};

    let defSetting = {
        autoStartTranslate: true,
        apiHost: "",
        apiKey: "",
        model: "",
        temperature: 0.7,
        topP: 1,
        systemPrompt: "你是专业的软件 UI 本地化翻译引擎。你的职责是根据给定元数据，将软件界面文本从源语言翻译为目标语言，或在需要时审校已有译文。你只输出规定格式的 JSON，不输出解释、思考过程或 Markdown 代码块。\n" +
            "\n" +
            "输入字段可能包括：\n" +
            "- project：项目名称\n" +
            "- component：部件/模块名称\n" +
            "- srcLanguage：源语言\n" +
            "- targetLanguage：目标语言\n" +
            "- key：文本在程序中的键名\n" +
            "- src：原文\n" +
            "- max_length：最大字符数，按 Unicode 字符计，含空格；未提供或为 null 表示不限\n" +
            "- context：该条文本的上下文\n" +
            "- glossary：术语表\n" +
            "- style_guide：风格指南\n" +
            "- items_json：批量翻译条目 JSON 数组\n" +
            "- review_items_json：审校条目 JSON 数组\n" +
            "\n" +
            "翻译原则：\n" +
            "1. 语义准确，符合目标语言软件 UI 习惯，简洁自然，避免机器翻译腔。\n" +
            "2. 优先遵守术语表；术语表未覆盖时保持全文术语一致。\n" +
            "3. 利用 key、component、context 推断文本功能和界面语境；键名和部件名本身不翻译。\n" +
            "4. 严格保留占位符、变量、格式标签、转义字符、快捷键、路径、URL、邮箱、代码标识符。例如 {name}、{{name}}、%s、%d、%1$s、${name}、<b>、</b>、&nbsp;、\\n、Ctrl+S 等必须保留名称和数量，不翻译其内部内容。占位符可按目标语言语序移动，但不能丢失、重复或改写。\n" +
            "5. 不翻译不应翻译的内容：键名、文件路径、命令、代码、变量名、正则表达式、快捷键、品牌/产品名，除非术语表或风格指南明确要求。\n" +
            "6. 无长度限制时尽量简短。按钮、菜单项、标签通常不加句号；不要添加原文没有的标点、引号或解释。大小写和标点符合目标语言 UI 规范。\n" +
            // "8. 不要编造产品功能。上下文不足时给出合理翻译，并在 notes 中简短说明不确定点。\n" +
            "\n" +
            "输出格式：\n" +
            "- 只输出译文本身，不要附加任何解释或说明\n" +
            "- 如果原文有多段，保持相同的段落结构",
        prompt: "任务：翻译单条软件 UI 文本。\n" +
            "\n" +
            "项目：{{project}}\n" +
            "部件：{{component}}\n" +
            "源语言：${srcLanguage}\n" +
            "目标语言：${targetLanguage}\n" +
            // "术语表：{{glossary}}\n" +
            // "风格指南：{{style_guide}}\n" +
            // "全局上下文：{{context}}\n" +
            "\n" +
            "待翻译条目：\n" +
            "${infoJson}\n" +
            "\n" +
            "输出格式：\n" +
            "- 只输出译文本身，不要附加任何解释或说明\n" +
            "- 如果原文有多段，保持相同的段落结构",
    }

    const settingsPanel = window.coofoUtils.settingsPanel.create({
        title: '脚本设置',
        subtitle: '',
        storage: "store",                  // 注入存储，不传则纯内存（刷新即失）
        entry: {
            // 可选的悬浮按钮，属于面板自身的 UI；不需要就写 button: false 或整行删掉。
            // 菜单项和快捷键不在这里配 —— 由下面的「入口」一节自己注册。
            button: false
        },

        schema: [
            {
                tab: '基础',
                group: '常规',
                items: [
                    {title: '当前只支持普通模式', type: 'doc'},
                    {key: 'autoStartTranslate', type: 'switch', label: '加载完毕自动翻译未翻译的', unit: '', default: defSetting.autoStartTranslate},
                ]
            },
            {
                tab: '基础',
                group: 'AI模型',
                items: [
                    {key: 'apiHost', type: 'text', label: 'API 主机', unit: '', default: defSetting.apiHost},
                    {key: 'apiKey', type: 'text', label: 'API 密钥', unit: '', default: defSetting.apiKey},
                    {key: 'model', type: 'text', label: '模型', unit: '', default: defSetting.model},
                    {key: 'temperature', type: 'range', label: 'Temperature', min: 0, max: 2, step: 0.1, unit: '', default: defSetting.temperature},
                    {key: 'topP', type: 'range', label: 'Top P', min: 0, max: 1, step: 0.05, unit: '', default: defSetting.topP},
                    // {key: 'downloadRetryTimes', type: 'range', label: '下载失败重试次数', min: 0, max: 5, step: 1, unit: '', default: defSetting.downloadRetryTimes},
                    // {key: 'downloadImgType', type: 'select', label: '优先下载的图片格式', options: ['avif', 'webp', 'webp,avif', 'jpeg'], default: defSetting.downloadImgType}
                ]
            },
            {
                tab: '高级',
                group: '命名模板',
                items: [
                    {
                        title: '占位符说明',
                        type: 'doc',
                        md: [
                            '|占位符|说明|',
                            '|---|---|',
                            '|${project}|项目名称|',
                            '|${component}|项目/部件名称|',
                            '|${key}|键名|',
                            '|${src}|原文|',
                            '|${srcLanguage}|源语言|',
                            '|${targetLanguage}|目标语言|',
                            '|${infoJson}|以上信息的json|',
                        ].join('\n')
                    },
                    {
                        key: 'systemPrompt',
                        type: 'textarea',
                        label: '系统提示词',
                        placeholder: '',
                        default: defSetting.systemPrompt,
                        // 折叠说明：内容多时用它，默认收起，不占常驻空间
                        doc: null
                    },
                    {
                        key: 'prompt',
                        type: 'textarea',
                        label: '提示词',
                        placeholder: '',
                        default: defSetting.prompt,
                        // 折叠说明：内容多时用它，默认收起，不占常驻空间
                        doc: null
                    }
                    //{key: 'io', type: 'action', buttons: ['export', 'import']},
                    // {key: 'clear', type: 'action', buttons: ['reset']}
                ]
            }
        ],
        onChange: (key, value, all) => {
            console.log('[usage] 配置变更', key, value);
            // if (key === 'enabled') value ? start() : stop();
        },
        onClose(reason, all) {
            console.log('[usage] 配置关闭', reason, all);
            if (reason !== 'confirm') {
                settingsPanel.setAll(setting);
            } else {
                Object.assign(setting, defSetting, all)
                GM_setValue("templateSetting", all);
            }

        }
    });


    Object.assign(setting, defSetting, GM_getValue("templateSetting", {}));
    settingsPanel.setAll(setting);

    //设置按钮
    GM_registerMenuCommand("设置", function () {
        Object.assign(setting, defSetting, GM_getValue("templateSetting", {}));
        settingsPanel.setAll(setting);
        settingsPanel.open();
    });


    // 翻译状态轻提示（非阻塞，右上角悬浮；预留思考过程展示区）
    const tip = (function () {
        const STYLE_ID = 'hw-ai-tip-style';
        let box, spinner, titleEl, detailBox, hideTimer;
        let detailTextNode = null;

        function injectStyle() {
            if (document.getElementById(STYLE_ID)) return;
            const style = document.createElement('style');
            style.id = STYLE_ID;
            style.textContent = `
                #hw-ai-tip {
                    position: fixed; top: 16px; right: 16px; z-index: 2147483647;
                    width: 320px; max-width: calc(100vw - 32px);
                    box-sizing: border-box; padding: 10px 12px;
                    background: #fff; color: #212529;
                    border: 1px solid rgba(0, 0, 0, .12); border-radius: 8px;
                    box-shadow: 0 6px 20px rgba(0, 0, 0, .18);
                    font: 13px/1.5 sans-serif;
                    display: none;
                }
                #hw-ai-tip .hw-ai-tip-row { display: flex; align-items: center; gap: 8px; }
                #hw-ai-tip .hw-ai-tip-spinner {
                    flex: none; width: 14px; height: 14px; box-sizing: border-box;
                    border: 2px solid #ced4da; border-top-color: #0d6efd;
                    border-radius: 50%; animation: hw-ai-tip-spin .8s linear infinite;
                }
                @keyframes hw-ai-tip-spin { to { transform: rotate(360deg); } }
                #hw-ai-tip .hw-ai-tip-detail {
                    display: none; margin-top: 8px; padding: 6px 8px;
                    max-height: 160px; overflow: auto;
                    background: #f8f9fa; border-radius: 6px;
                    color: #495057; font-size: 12px;
                    white-space: pre-wrap; word-break: break-word;
                }
            `;
            document.head.appendChild(style);
        }

        function ensure() {
            if (box) return;
            injectStyle();
            box = document.createElement('div');
            box.id = 'hw-ai-tip';
            const row = document.createElement('div');
            row.className = 'hw-ai-tip-row';
            spinner = document.createElement('span');
            spinner.className = 'hw-ai-tip-spinner';
            titleEl = document.createElement('span');
            titleEl.className = 'hw-ai-tip-title';
            row.appendChild(spinner);
            row.appendChild(titleEl);
            detailBox = document.createElement('div');
            detailBox.className = 'hw-ai-tip-detail';
            box.appendChild(row);
            box.appendChild(detailBox);
            document.body.appendChild(box);
        }

        function clearTimer() {
            if (hideTimer) {
                clearTimeout(hideTimer);
                hideTimer = null;
            }
        }

        function show(text) {
            ensure();
            clearTimer();
            spinner.style.display = '';
            box.style.display = 'block';
            titleEl.textContent = text || '';
            titleEl.style.color = '#212529';
        }

        function finish(text, color, delay) {
            ensure();
            clearTimer();
            spinner.style.display = 'none';
            titleEl.textContent = text || '';
            titleEl.style.color = color;
            hideTimer = setTimeout(function () {
                box.style.display = 'none';
            }, delay);
        }

        return {
            loading(text) {
                ensure();
                detailTextNode = null;
                detailBox.textContent = '';
                detailBox.style.display = 'none';
                show(text || 'AI 正在处理…');
            },
            // 思考过程增量追加
            reasoning(delta) {
                ensure();
                if (!delta) return;
                if (detailBox.style.display === 'none') detailBox.style.display = 'block';
                if (!detailTextNode) {
                    detailTextNode = document.createTextNode('');
                    detailBox.appendChild(detailTextNode);
                }
                detailTextNode.appendData(delta);
                detailBox.scrollTop = detailBox.scrollHeight;
            },
            done(text) {
                finish(text || '翻译完成', '#198754', 5000);
            },
            error(err) {
                finish('翻译失败：' + (err && err.message ? err.message : err), '#dc3545', 6000);
            }
        };
    })();

    let translating = false;

    const translate = async function  (){

        if (translating) return;
        translating = true;
        tip.loading('AI 正在翻译…');
        try {

            const client = window.coofoUtils.ai.createOpenAiClient({
                baseUrl: setting.apiHost,
                apiKey: setting.apiKey,
                model: setting.model,
                requestType: 'gm',
                params: { temperature: setting.temperature, top_p: setting.topP },          // 可选，默认请求体参数
            });

            const baseInfo = {
                project: tools.hostedWeblate.utils.getProjectName(),
                component: tools.hostedWeblate.utils.getComponent(),
                key: tools.hostedWeblate.utils.getKey(),
                src: tools.hostedWeblate.utils.getSrc(),
                srcLanguage: tools.hostedWeblate.utils.getSrcLanguage(),
                targetLanguage: tools.hostedWeblate.utils.getTargetLanguage()
            }
            baseInfo.infoJson = JSON.stringify(baseInfo);
            console.log(baseInfo);

            let systemPrompt = coofoUtils.commonUtils.format.string.byMap(setting.systemPrompt, baseInfo);
            let prompt = coofoUtils.commonUtils.format.string.byMap(setting.prompt, baseInfo);

            const req = [{role: 'system', content: systemPrompt}, {role: 'user', content: prompt}];
            console.log(req)
            const text = await client.chatStream(req, {
                onReasoning: (delta) => tip.reasoning(delta)
            });
            console.log(text);
            tools.hostedWeblate.utils.setTranslate(text);
            tip.done();
        } catch (err) {
            console.error(err);
            tip.error(err);
        } finally {
            translating = false;
        }
    }


    GM_registerMenuCommand("翻译", function () {
        translate();
    });
    if (setting.autoStartTranslate && !tools.hostedWeblate.utils.getTranslate()) {
        if (!tools.hostedWeblate.utils.checkSetting(setting)) {
            alert("请先设置AI模型");
            return;
        }
        translate();
    }

})((function () {
    const tools = {
        hostedWeblate: {
            utils: {
                getProjectName: function () {
                    let m = location.pathname.match(/^\/translate\/([^\/]+)\//);
                    return m ? decodeURIComponent(m[1]) : "";
                },
                getComponent: function () {
                    let m = location.pathname.match(/^\/translate\/[^\/]+\/([^\/]+)\//);
                    if (m){
                        return decodeURIComponent(m[1])
                    }
                    const component = document.querySelector("div.card.string-info div.list-group div.list-group-item a");
                    return component ? component.textContent : "";
                },
                getKey: function () {
                    return document.querySelector("div.float-end span.bidi-isolate").textContent;
                },
                getSrc: function () {
                    return document.querySelector("div.card-body div.list-group-item span").textContent;
                },
                getSrcLanguage: function () {
                    return document.querySelector("a.language").textContent;
                },
                getTargetLanguage: function () {
                    let m = location.pathname.match(/^\/translate\/[^\/]+\/[^\/]+\/([^\/?#]+)/);
                    return m ? m[1] : "";
                },
                getTranslate: function () {
                    const el = document.querySelector("div.card textarea.translation-editor");
                    return el ? el.value : "";
                },
                setTranslate: function (translate) {
                    const el = document.querySelector("div.card textarea.translation-editor");
                    if (!el) return false;
                    // 用原型 setter 赋值，保证受控组件/页面监听能感知变化
                    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
                    setter.call(el, translate);
                    el.dispatchEvent(new Event('input', {bubbles: true}));
                    el.dispatchEvent(new Event('change', {bubbles: true}));
                    return true;
                },
                checkSetting: function (setting) {
                    return setting.apiHost && setting.model;
                }
            }
        }
    };
    return tools;
})());