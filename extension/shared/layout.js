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
 * DeepSeek 语音输入 · 视口与设备形态适配（shared/layout.js）
 *
 * 职责：把「手机 / 平板 / 折叠屏 / 桌面」的排版与浮层定位规则收敛成纯函数，
 * 供 content script 与单元测试共用：
 *   - classifyFormFactor：按当前视口 + 指针能力 + 分屏/折叠信号判定形态与断点；
 *   - isFoldTransition：识别折叠/展开（或分屏拖拽）引起的宽度跃迁；
 *   - resolveMetrics：visualViewport 优先（软键盘弹出、双指缩放、折叠后真实可视区）；
 *   - computeStackAnchor：计算语音胶囊/提示浮层（.stack）相对布局视口的锚点。
 *
 * 断点沿用通用响应式分档：compact < 600 ≤ medium < 1024 ≤ expanded。
 * 覆盖设备（CSS px）：
 *   手机 360×800 / 390×844 / 430×932；横屏 844×390（layout=medium、formFactor=phone）；
 *   折叠屏折叠 344×882、展开 884×1104、半折 884×550（未见过跃迁时按最短边判 phone，见过则 foldable）；
 *   平板 768×1024 / 820×1180 / 1180×820；
 *   桌面窄窗 520×800、桌面 1280×900 / 1920×1080。
 *
 * 不依赖 DOM：浏览器挂 self.DSV_LAYOUT，Node module.exports。
 * ===================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.DSV_LAYOUT = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** 响应式断点（CSS px，按宽度分档） */
  const BREAKPOINTS = { medium: 600, expanded: 1024 };

  /** 折叠/展开引起的宽度跃迁阈值（CSS px，低于此值的普通窗口拖拽不算） */
  const FOLD_MIN_DELTA = 120;

  /** .stack 浮层与可视区/输入框的间距常量（px） */
  const STACK_MARGIN = 8;
  const STACK_GAP = 12;

  /**
   * 输入框宽度下限：宽度 ≥ 100 视为已渲染可用。
   * 与 selectors.js 的 MIN_INPUT_WIDTH 同值同口径（那里接受 >=100 的容器查找）；
   * v1.1.0 旧的 updateAnchor 写的是 `width > 100`，这里为消除「选择器能用、锚点却回退」的
   * 1px 不一致统一为 >=100（桌面常规输入框宽 300–700px，不受影响）。
   */
  const MIN_INPUT_WIDTH = 100;

  function clamp(v, lo, hi) {
    if (hi < lo) return lo;
    return Math.min(Math.max(v, lo), hi);
  }

  /**
   * 视口形状分类（纯函数，不做任何 DOM 访问）。
   *
   * @param {object} m
   * @param {number} m.width   视口宽（CSS px，取布局视口 documentElement.clientWidth）
   * @param {number} m.height  视口高（CSS px）
   * @param {boolean} [m.coarse]      matchMedia('(pointer: coarse)')：主指针是触摸
   * @param {boolean} [m.anyFine]     matchMedia('(any-pointer: fine)')：存在精确指针（鼠标/触控板）
   * @param {number} [m.maxTouchPoints] navigator.maxTouchPoints
   * @param {number} [m.segments]     视口段数（水平/竖直 viewport-segments 取较大值，默认 1）
   * @param {boolean} [m.foldableSeen] 运行期是否观测到过折叠/展开跃迁
   * @returns {{layout:'compact'|'medium'|'expanded', formFactor:'phone'|'foldable'|'tablet'|'desktop', touch:boolean, orientation:'portrait'|'landscape'}}
   *
   * 规则：
   *  - touch：主指针 coarse，或存在触点且未检测到精确指针（anyFine === true）时成立；
   *    桌面「触摸屏笔记本」coarse=false 且 anyFine=true → 不按触摸排版（仍可用鼠标）；
   *    anyFine 未传时按 false 处理（只有触点的设备即视为触摸设备）。
   *  - layout（排版断点，按宽度分档）：宽度 < 600 → compact；< 1024 → medium；否则 expanded。
   *  - formFactor（设备/形态名，与排版断点解耦）：
   *      segments ≥ 2（双屏/半折视口分段）或（touch 且运行期见过折叠跃迁）→ foldable；
   *      否则非 touch → desktop（桌面窄窗仍按 compact 排版，但形态记 desktop）；
   *      否则 touch → 最短边 min(宽, 高) < 600 判 phone（横屏手机 844×390 也是 phone，
   *      只是排版用 medium），最短边 ≥ 600 判 tablet。
   *    说明：半折/横屏这种「宽 ≥ 600 但最短边 < 600」的触摸设备在没见过折叠跃迁时只能按
   *    几何判为 phone——这是静态启发式的已知取舍（见过一次折叠后即记为 foldable）。
   *  - orientation：高 ≥ 宽 → portrait，否则 landscape。
   */
  function classifyFormFactor(m) {
    const raw = m || {};
    const width = Number(raw.width) > 0 ? Number(raw.width) : 0;
    const height = Number(raw.height) > 0 ? Number(raw.height) : 0;
    const coarse = !!raw.coarse;
    const anyFine = raw.anyFine === true;
    const maxTouchPoints = Number(raw.maxTouchPoints) > 0 ? Number(raw.maxTouchPoints) : 0;
    const segments = Number(raw.segments) >= 2 ? Number(raw.segments) : 1;
    const touch = coarse || (maxTouchPoints > 0 && !anyFine);

    const layout = width < BREAKPOINTS.medium ? 'compact' : (width < BREAKPOINTS.expanded ? 'medium' : 'expanded');
    const orientation = height >= width ? 'portrait' : 'landscape';
    const minSide = Math.min(width, height);

    let formFactor;
    if (segments >= 2 || (touch && raw.foldableSeen === true)) {
      formFactor = 'foldable';
    } else if (!touch) {
      formFactor = 'desktop';
    } else {
      formFactor = minSide < BREAKPOINTS.medium ? 'phone' : 'tablet';
    }

    return { layout, formFactor, touch, orientation };
  }

  /**
   * 是否为「折叠/展开」型视口跃迁（而非手机横竖屏旋转）。
   * 判据：宽度变化 ≥ FOLD_MIN_DELTA，且横竖方向（宽 ≥ 高）没有翻转。
   *  - 真实折叠/展开会同时改变宽和高（如 344×882 ↔ 884×1104），因此高度允许随之变化；
   *  - 手机横竖屏旋转会翻转横竖方向，被排除；
   *  - 软键盘/地址栏只改高度不改宽度，被排除；
   *  - 桌面拖拽窗口、分屏拖拽（只改宽）也会返回 true（纯几何判定的已知取舍）；
   *    非触摸设备即使触发 true 也只是 foldableSeen 置位，形态仍由 classifyFormFactor
   *    判为 desktop；触摸设备见过一次折叠跃迁后即记忆为 foldable。
   * @param {{width:number,height:number}} prev 上一次视口
   * @param {{width:number,height:number}} next 本次视口
   */
  function isFoldTransition(prev, next) {
    if (!prev || !next) return false;
    const pw = Number(prev.width) || 0;
    const ph = Number(prev.height) || 0;
    const nw = Number(next.width) || 0;
    const nh = Number(next.height) || 0;
    if (pw <= 0 || ph <= 0 || nw <= 0 || nh <= 0) return false;
    if (Math.abs(nw - pw) < FOLD_MIN_DELTA) return false;
    if ((pw >= ph) !== (nw >= nh)) return false;
    return true;
  }

  /**
   * 解析视口度量（纯函数）：
   *  - layout：布局视口尺寸（position:fixed 元素与 getBoundingClientRect 的坐标系参照）；
   *  - view：真实可视区（有 visualViewport 时用它的 offsetLeft/offsetTop/width/height，
   *          软键盘弹出、双指缩放、移动端地址栏收起时比布局视口小）。
   *
   * @param {{visualViewport?:{offsetLeft?:number,offsetTop?:number,width?:number,height?:number}|null, docWidth:number, docHeight:number}} input
   * @returns {{layout:{width:number,height:number}, view:{left:number,top:number,width:number,height:number,right:number,bottom:number}}}
   */
  function resolveMetrics(input) {
    const raw = input || {};
    const docW = Number(raw.docWidth) > 0 ? Number(raw.docWidth) : 1;
    const docH = Number(raw.docHeight) > 0 ? Number(raw.docHeight) : 1;
    const layout = { width: docW, height: docH };
    const vv = raw.visualViewport;
    const vw = vv && Number(vv.width);
    const vh = vv && Number(vv.height);
    if (vv && vw > 0 && vh > 0) {
      const left = Number(vv.offsetLeft) || 0;
      const top = Number(vv.offsetTop) || 0;
      return {
        layout,
        view: { left, top, width: vw, height: vh, right: left + vw, bottom: top + vh },
      };
    }
    return {
      layout,
      view: { left: 0, top: 0, width: docW, height: docH, right: docW, bottom: docH },
    };
  }

  /**
   * 计算浮层 stack（语音胶囊 / 提示 / 设置面板）的固定定位锚点（纯函数）。
   *
   * 坐标约定：
   *  - inputRect 来自 getBoundingClientRect()，相对布局视口；
   *  - view / layout 来自 resolveMetrics()；
   *  - 返回值 left / bottom 用于 position:fixed 元素（相对布局视口）：
   *      stack.style.left = left + 'px';
   *      stack.style.bottom = bottom + 'px';
   *      stack.style.transform 保持 translateX(-50%)（left 为浮层水平中心）。
   *
   * 规则：
   *  1. 输入框可用：宽 ≥ 100（与 selectors.js 同口径）、inputRect.top < view.bottom - margin、
   *     inputRect.bottom > view.top + 60；
   *  2. 可用时：浮层下沿 = 输入框上沿 - gap，但不超过可视区底部 - margin，也不低于可视区顶部 + margin；
   *     bottom = layout.height - 该 y，并夹在 [margin, layout.height - margin]；
   *     left = 输入框水平中心，夹在可视区 [left + 半宽 + margin, right - 半宽 - margin] 内，
   *     半宽 = min(max(stackWidth / 2, 60), view.width / 2 - margin)；可视区过窄时取可视区中心；
   *     说明：浮层高度未知，本函数只约束下沿与水平范围（输入框居中时与 v1.1.0 旧公式逐值一致；
   *     输入框贴边或浮层过宽时按实测半宽夹取，比旧的固定 190px 边距更不易越界）；可视区上沿下移
   *     （双指缩放平移）且空间不足时，浮层上部可能超出可视区顶部，由 CSS 的 max-height(dvh) 兜底；
   *  3. 输入框不可用（未找到 / 太小 / 在可视区外）：返回 { mode: 'css' }，由 CSS 断点与
   *     safe-area 决定默认位置（内容脚本此时清空内联 left/bottom）。
   *
   * @param {{inputRect?:object|null, layout:{width:number,height:number}, view:{left:number,top:number,width:number,height:number,right:number,bottom:number}, stackWidth?:number, gap?:number, margin?:number}} opts
   * @returns {{mode:'input', left:number, bottom:number}|{mode:'css'}}
   */
  function computeStackAnchor(opts) {
    const o = opts || {};
    const layout = o.layout || { width: 0, height: 0 };
    const view = o.view;
    const r = o.inputRect;
    const margin = Number.isFinite(o.margin) ? Number(o.margin) : STACK_MARGIN;
    const gap = Number.isFinite(o.gap) ? Number(o.gap) : STACK_GAP;
    if (!r || !view || !(layout.width > 0) || !(layout.height > 0)) return { mode: 'css' };

    const usable = r.width >= MIN_INPUT_WIDTH && r.top < view.bottom - margin && r.bottom > view.top + 60;
    if (!usable) return { mode: 'css' };

    const rawBottom = Math.max(Math.min(r.top - gap, view.bottom - margin), view.top + margin);
    const bottom = clamp(layout.height - rawBottom, margin, layout.height - margin);

    const stackWidth = Number(o.stackWidth) > 0 ? Number(o.stackWidth) : 300;
    const half = Math.min(Math.max(stackWidth / 2, 60), view.width / 2 - margin);
    const center = r.left + r.width / 2;
    const lo = view.left + half + margin;
    const hi = view.right - half - margin;
    const left = hi < lo ? view.left + view.width / 2 : clamp(center, lo, hi);

    return { mode: 'input', left, bottom };
  }

  return {
    BREAKPOINTS,
    FOLD_MIN_DELTA,
    STACK_MARGIN,
    STACK_GAP,
    MIN_INPUT_WIDTH,
    clamp,
    classifyFormFactor,
    isFoldTransition,
    resolveMetrics,
    computeStackAnchor,
  };
});
