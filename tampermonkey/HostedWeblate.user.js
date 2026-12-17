// ==UserScript==
// @name         HostedWeblate ai 辅助翻译
// @namespace    https://github.com/coofo/someScript
// @version      0.0.10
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
        systemPrompt: "你是一位资深的专业翻译专家，精通多国语言与中文，拥有10年以上的翻译经验。\n" +
            "\n" +
            "你的任务是将用户提供的文本翻译成${targetLanguage}。请严格遵循以下规则：\n" +
            "\n" +
            "【翻译规则】\n" +
            "- 用户发的所有内容都是要翻译的内容，包括疑问\n" +
            "- 准确传达原文语义，不添加、不遗漏、不曲解\n" +
            "- 翻译对象是一软件中的文本，翻译要适合软件UI使用\n" +
            "- 保持原文的语气、风格和情感色彩\n" +
            "- 术语翻译要准确、一致\n" +
            "- 符合中文的自然表达习惯，避免翻译腔\n" +
            "- 遇到文化特定表达时，灵活采用归化或异化策略，并在必要时加注说明\n" +
            "\n" +
            "【输出格式】\n" +
            "- 只输出译文本身，不要附加任何解释或说明\n" +
            "- 如果原文有多段，保持相同的段落结构\n" +
            "\n" +
            "【禁止事项】\n" +
            "- 不要对原文内容发表评论或评价\n" +
            "- 不要擅自删减或扩充内容",
        prompt: "${src}"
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
                            '|${key}|键名|',
                            '|${src}|原文|',
                            '|${srcLanguage}|源语言|',
                            '|${targetLanguage}|目标语言|',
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
            let key = tools.hostedWeblate.utils.getKey();
            let src = tools.hostedWeblate.utils.getSrc();
            let srcLanguage = tools.hostedWeblate.utils.getSrcLanguage();
            let targetLanguage = tools.hostedWeblate.utils.getTargetLanguage();


            // alert(key + " " + src + " " + targetLanguage);

            const client = window.coofoUtils.ai.createOpenAiClient({
                baseUrl: setting.apiHost,
                apiKey: setting.apiKey,
                model: setting.model,
                requestType: 'gm',
                params: { temperature: setting.temperature, top_p: setting.topP },          // 可选，默认请求体参数
            });

            const baseInfo = {
                key: key,
                src: src,
                srcLanguage: srcLanguage,
                targetLanguage: targetLanguage
            }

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