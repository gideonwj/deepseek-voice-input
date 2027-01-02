/*
 * Copyright 2027 Gideon Wang (gideonwj)
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
/* =====================================================================
 * DeepSeek 语音输入 · 选择器单一事实源（shared/selectors.js）
 *
 * 职责：集中定义「在 DeepSeek 页面里定位输入框 / 工具栏容器 / 发送按钮」的
 * 全部规则与策略顺序。content script 不再出现零散的选择器硬编码。
 *
 * 设计约束：
 * 1. 与 v1.1.0 content.js 内的原有判定逻辑行为完全一致（纯搬迁 + 策略标记），
 *    避免因为重构引入识别回归；
 * 2. 不依赖 DOM 的纯判定部分单独导出，便于 Node 单元测试直接跑；
 * 3. 不引入任何权限、不发起任何网络请求、不读取任何页面内容；
 * 4. 所有定位函数在无 DOM / 无 window 的环境下安全降级返回 null（探针不得抛错）。
 *
 * 暴露方式：浏览器 self.DSV_SELECTORS；Node module.exports。
 * ===================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.DSV_SELECTORS = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** 目标 → 策略顺序（探针 T-S0-2 按此顺序判定，并回报命中的策略名） */
  const TARGETS = {
    input: ['textarea-placeholder', 'textarea-bottom-most', 'contenteditable-bottom-most', 'textbox-role-bottom-most'],
    toolbar: ['geometric-near-input'],
    send: ['ds-primary-button', 'aria-label-send'],
  };

  /** 输入框 placeholder 识别特征（DeepSeek 网页版：桌面端中文/英文、移动端 PWA 文案均覆盖） */
  const INPUT_PLACEHOLDER_RE = /DeepSeek|发送消息|ask anything|send a message/i;

  /**
   * 输入框候选选择器（移动端 / 平板 / 折叠屏的 WebView 与 PWA 可能使用
   * contenteditable="plaintext-only" 或 role="textbox" 的普通元素，桌面端仅 textarea）。
   */
  const EDITABLE_SELECTOR = '[contenteditable="true"], [contenteditable="plaintext-only"]';
  const TEXTBOX_SELECTOR = '[role="textbox"]';

  /**
   * 发送按钮 aria-label / title 的整词白名单。
   * 必须整串匹配：避免「停止发送录音」「发送语音」「Resend」等按钮被子串误命中。
   */
  const SEND_LABEL_RE = /^(?:发送|发送消息|send|send message)$/i;

  /** 自有 UI 根节点 id（麦克风按钮、悬浮条都挂在它里面，不能当成页面按钮） */
  const DEFAULT_ROOT_ID = 'dsv-root';

  /** 几何默认常量（来自 v1.1.0 原实现，搬移时保持逐条等价） */
  const MIN_INPUT_WIDTH = 100; // 输入框宽度不足 100 视为未渲染完成
  const MIN_TOOLBAR_SIZE = 20;
  const MAX_TOOLBAR_SIZE = 90;

  /* ---------------------------------------------------------------------
   * 纯判定部分（无 DOM 依赖，可直接单测）
   * ------------------------------------------------------------------- */

  /**
   * 可见性：几何尺寸 + 计算样式。
   * 注意：宽/高为 NaN（非有限数）时按不可见处理；v1.1.0 原写法 `w < 40` 会放行 NaN，
   * 此处方向更保守，真实 DOMRect 不会产生 NaN，仅作理论边界说明。
   */
  function isVisibleShape(shape) {
    if (!shape) return false;
    if (!(shape.width >= 40) || !(shape.height >= 10)) return false;
    if (shape.visibility === 'hidden') return false;
    if (shape.display === 'none') return false;
    // opacity 允许是 computed style 的字符串（'0'、'0.00'）或直接传数值 0；缺省视为可见
    if (shape.opacity !== undefined && shape.opacity !== null && shape.opacity !== '' && Number(shape.opacity) === 0) return false;
    return true;
  }

  /** 取最靠下（bottom 坐标最大）的元素 */
  function bottomMost(list) {
    if (!list || !list.length) return null;
    return list
      .slice()
      .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
  }

  /**
   * 从候选里挑输入框。
   * @param {Array} textareas 可见 textarea 候选
   * @param {Array} editables  可见 contenteditable 候选（仅在没有 textarea 时才有意义）
   * @returns {{el: Element|null, strategy: string|null}}
   */
  function chooseInput(textareas, editables) {
    const tas = Array.isArray(textareas) ? textareas : [];
    if (tas.length) {
      const preferred = tas.find((t) => {
        const ph = t && typeof t.getAttribute === 'function' ? t.getAttribute('placeholder') || '' : '';
        return INPUT_PLACEHOLDER_RE.test(ph);
      });
      if (preferred) return { el: preferred, strategy: 'textarea-placeholder' };
      return { el: bottomMost(tas), strategy: 'textarea-bottom-most' };
    }
    const eds = Array.isArray(editables) ? editables : [];
    if (eds.length) return { el: bottomMost(eds), strategy: 'contenteditable-bottom-most' };
    return { el: null, strategy: null };
  }

  /**
   * 工具栏按钮是否属于「输入框右下角按钮组」。
   * 几何规则来自 v1.1.0 原实现，搬移时保持逐条等价。
   */
  function isToolbarCandidateShape(cand, inputRect) {
    if (!cand || !inputRect) return false;
    const g = cand.geom || {};
    if (!(g.width >= MIN_TOOLBAR_SIZE) || !(g.height >= MIN_TOOLBAR_SIZE)) return false;
    if (g.width > MAX_TOOLBAR_SIZE || g.height > MAX_TOOLBAR_SIZE) return false;
    if (!(g.left >= inputRect.left + inputRect.width * 0.45)) return false;
    if (!(g.right <= inputRect.right + 140)) return false;
    if (!(g.top >= inputRect.top - 16)) return false;
    if (!(g.bottom <= inputRect.bottom + 96)) return false;
    return true;
  }

  /* ---------------------------------------------------------------------
   * DOM 定位部分
   * ------------------------------------------------------------------- */

  /** 读取元素的几何 + 计算样式（win 缺失时返回 null） */
  function readShape(el, win) {
    if (!el || !win) return null;
    const r = el.getBoundingClientRect();
    const cs = win.getComputedStyle(el);
    return {
      width: r.width,
      height: r.height,
      visibility: cs.visibility,
      display: cs.display,
      opacity: cs.opacity,
    };
  }

  function isVisible(el, win) {
    if (!el || !el.getBoundingClientRect) return false;
    const w = win || (typeof window !== 'undefined' ? window : null);
    if (!w) return false;
    return isVisibleShape(readShape(el, w));
  }

  /** 元素是否属于扩展自有 UI（#<rootId> 内部或就是 excludeEl） */
  function isOwnUi(el, excludeEl, rootId) {
    if (excludeEl && el === excludeEl) return true;
    return !!(el && el.closest && el.closest('#' + rootId));
  }

  /** 取 className 字符串；SVG 元素的 className 是 SVGAnimatedString，取 baseVal */
  function classString(el) {
    const raw = el && el.className;
    if (typeof raw === 'string') return raw;
    if (raw && typeof raw.baseVal === 'string') return raw.baseVal;
    return '';
  }

  /** 元素的几何是否落在输入框右下角邻近区域（与工具栏同一套规则） */
  function isNearInput(el, inputRect) {
    const q = el.getBoundingClientRect();
    return isToolbarCandidateShape(
      { geom: { width: q.width, height: q.height, left: q.left, right: q.right, top: q.top, bottom: q.bottom } },
      inputRect
    );
  }

  /** 定位输入框（只看元素，不看策略） */
  function findEditable(doc, win) {
    return findEditableDetailed(doc, win).el;
  }

  /** 定位输入框并回报命中的策略 */
  function findEditableDetailed(doc, win) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return { el: null, strategy: null };
    const w = win || (typeof window !== 'undefined' ? window : null);
    if (!w) return { el: null, strategy: null };
    const areas = Array.from(d.querySelectorAll('textarea')).filter((el) => isVisible(el, w));
    const editables = areas.length
      ? []
      : Array.from(d.querySelectorAll(EDITABLE_SELECTOR)).filter((el) => isVisible(el, w));
    const picked = chooseInput(areas, editables);
    if (picked.el) return picked;
    // 兜底：移动端 WebView / PWA 常见的 role="textbox" 普通元素（非 textarea、非 contenteditable）
    if (!areas.length) {
      const boxes = Array.from(d.querySelectorAll(TEXTBOX_SELECTOR)).filter((el) => isVisible(el, w));
      if (boxes.length) return { el: bottomMost(boxes), strategy: 'textbox-role-bottom-most' };
    }
    return { el: null, strategy: null };
  }

  /**
   * 定位输入框右下角的工具栏容器（麦克风按钮要嵌进去的地方）。
   * @param {Document} doc
   * @param {Window} win
   * @param {{inputEl?: Element, excludeEl?: Element, rootId?: string}} opts
   */
  function findInlineContainerDetailed(doc, win, opts) {
    const o = opts || {};
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return { el: null, strategy: null };
    const w = win || (typeof window !== 'undefined' ? window : null);
    if (!w) return { el: null, strategy: null };
    const ta = o.inputEl || findEditable(d, w);
    if (!ta) return { el: null, strategy: null };
    const r = ta.getBoundingClientRect();
    if (!(r.width >= MIN_INPUT_WIDTH)) return { el: null, strategy: null };
    const rootId = o.rootId || DEFAULT_ROOT_ID;
    const cands = Array.from(d.querySelectorAll('[role="button"], button')).filter((b) => {
      if (isOwnUi(b, o.excludeEl, rootId)) return false;
      const cs = w.getComputedStyle(b);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return false;
      return isNearInput(b, r);
    });
    for (const b of cands) {
      let p = b.parentElement;
      for (let depth = 0; depth < 3 && p && p !== d.body; depth++, p = p.parentElement) {
        const pr = p.getBoundingClientRect();
        if (pr.width > 280) break;
        const others = cands.filter((x) => x !== b && p.contains(x));
        if (others.length) return { el: p, strategy: 'geometric-near-input' };
      }
    }
    return { el: null, strategy: null };
  }

  /** 只看元素，不看策略 */
  function findInlineContainer(doc, win, opts) {
    return findInlineContainerDetailed(doc, win, opts).el;
  }

  /**
   * 定位发送按钮（新增目标，v1.1.0 运行时未使用，供 T-S0-2 探针判断页面结构）。
   *
   * 规则：
   * 1. 候选只取「可见」且不属于扩展自有 UI 的 button / [role="button"]；
   * 2. 先找 class 含 `ds-button--primary` 的按钮（SVGAnimatedString 取 baseVal）；
   * 3. 否则找 aria-label / title 整串匹配 SEND_LABEL_RE 的按钮（不做子串匹配）；
   * 4. 同一策略命中多个候选时：若输入框可得且宽 ≥100，优先取「落在输入框右下角
   *    邻近区域」（与工具栏同一套几何规则）的最后一个；没有邻近候选时，取可见候选
   *    中 DOM 顺序的最后一个（页面主按钮通常位于输入区一侧、DOM 靠后）。
   *
   * @param {Document} doc
   * @param {Window} win
   * @param {{inputEl?: Element, excludeEl?: Element, rootId?: string}} opts
   */
  function findSendButtonDetailed(doc, win, opts) {
    const o = opts || {};
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return { el: null, strategy: null };
    const w = win || (typeof window !== 'undefined' ? window : null);
    if (!w) return { el: null, strategy: null };
    const rootId = o.rootId || DEFAULT_ROOT_ID;
    const all = Array.from(d.querySelectorAll('button, [role="button"]')).filter((el) => {
      if (isOwnUi(el, o.excludeEl, rootId)) return false;
      return isVisible(el, w);
    });

    let inputRect = null;
    const ta = o.inputEl || findEditable(d, w);
    if (ta) {
      const r = ta.getBoundingClientRect();
      if (r.width >= MIN_INPUT_WIDTH) inputRect = r;
    }

    const pick = (list) => {
      if (!list.length) return null;
      if (inputRect) {
        const near = list.filter((el) => isNearInput(el, inputRect));
        if (near.length) return near[near.length - 1];
      }
      return list[list.length - 1];
    };

    const primary = all.filter((el) => /ds-button--primary/.test(classString(el)));
    const hitPrimary = pick(primary);
    if (hitPrimary) return { el: hitPrimary, strategy: 'ds-primary-button' };

    const labeled = all.filter((el) => {
      const label = (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || '';
      return SEND_LABEL_RE.test(label.trim());
    });
    const hitLabel = pick(labeled);
    if (hitLabel) return { el: hitLabel, strategy: 'aria-label-send' };
    return { el: null, strategy: null };
  }

  return {
    TARGETS,
    INPUT_PLACEHOLDER_RE,
    SEND_LABEL_RE,
    EDITABLE_SELECTOR,
    TEXTBOX_SELECTOR,
    isVisible,
    isVisibleShape,
    bottomMost,
    chooseInput,
    isToolbarCandidateShape,
    findEditable,
    findEditableDetailed,
    findInlineContainer,
    findInlineContainerDetailed,
    findSendButtonDetailed,
  };
});
