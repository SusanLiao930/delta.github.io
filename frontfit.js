// ============ 正面特写：比较高的画面也看得到所有设备 ============
// 进到解决方案（正面特写）时，左半边的图片要填满高度；画面比较高（例如 16:10 全萤幕、笔电缩放）时左右会被裁掉，
// 靠边的设备、小卡、标签就被切到。这支帮各楼层页：
//   frontKeepRange(p, pane)：算出这个方案「一定要看得到」的左右范围（设备、小卡、讯号线标签、外墙灯光字）
//   frontKeepScale / frontKeepOx：画面不够宽时把图片缩小到范围刚好放得下，并把范围移进画面
//   updateFrontBand：图片缩小後比左半边矮，图片贴齐下方，上面空出来那条用深色渐层补（.frontBand）
// 某个方案想自己指定范围的话，在页面资料加 keepX: [左, 右]（原图座标）；不想要这个功能就写 keepX: null
// 要放在各楼层页自己的 <script> 前面（页面会用到这里的函式和 frontKeep 变数）
// 缩小图片＋深色顶栏只有 <script src="frontfit.js" data-band> 的页面才开（目前没有页面开）；
// 其他页面图片一律填满，只做水平移动让设备尽量留在画面里，上面不会出现黑条
// 另外所有页面：画面比 16:9 高时，分割模式左边的正面图加宽（最多 58%），左右就不会比 16:9 时裁得更多
const FRONT_BAND = !!(document.currentScript && document.currentScript.hasAttribute("data-band"));

// ============ 伸缩视窗时不卡 ============
// 拖拉视窗大小时 resize 事件一秒来几十次，每次都要重算版面；这时画面上常驻的动画（手指轻点、外框脉动、讯号线流动…）
// 也一直在重画，两边抢效能就会卡。伸缩期间先暂停所有 CSS 动画、关掉过渡，停手 200ms 後自动恢复。
// onResizeFrame(fn)：resize 时要做的事改用这个注册，一个画面最多做一次（合并连续的 resize 事件）
(() => {
  const st = document.createElement("style");
  st.textContent = `
  html.is-resizing *, html.is-resizing *::before, html.is-resizing *::after {
    animation-play-state: paused !important;
    transition: none !important;
  }`;
  document.head.appendChild(st);
  let idle = 0;
  window.addEventListener("resize", () => {
    document.documentElement.classList.add("is-resizing");
    clearTimeout(idle);
    idle = setTimeout(() => document.documentElement.classList.remove("is-resizing"), 200);
  });
})();
function onResizeFrame(fn) {
  let raf = 0;
  window.addEventListener("resize", () => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; fn(); });
  });
}

// 目前方案（单格页面）的保留范围，enterFrontView 里设定、layoutFrontStage 里用
let frontKeep = null;

function frontKeepRange(p, pane = 0) {
  if (p.keepX !== undefined) return p.keepX;
  const xs = [];
  const add = (a, b) => xs.push(a, b);
  (p.screens || []).forEach((s) => {
    if ((s.pane || 0) !== pane) return;
    // points 也可能是字串阵列（同一组设备分散好几处）
    const pts = [].concat(s.points).join(" ").split(" ").map((q) => q.split(",").map(Number));
    const minX = Math.min(...pts.map((q) => q[0])), maxX = Math.max(...pts.map((q) => q[0]));
    if (maxX - minX <= 700) {
      add(minX, maxX);
    } else {
      // 很大一片的区域（整面外墙、整排嵌灯）只保留手指那一带
      const hx = s.handAt ? +s.handAt.split(",")[0] : s.hand ? s.hand.x : (minX + maxX) / 2;
      add(hx - 120, hx + 120);
    }
    const e = s.effect || {};
    // 状态小卡、讯号线终点的标签、外墙的灯光字
    if (e.card && e.card.x != null) add(e.card.x, e.card.x + (e.card.w || 280) * (e.card.scale || 1));
    (e.links || []).forEach((l) => { if (l.x != null) add(l.x - 70, l.x + 70); });
    if (e.origin && e.w) add(e.origin.x, e.origin.x + e.w);
    (e.sideFaces || []).forEach((f) => add(f.origin.x, f.origin.x + f.w));
  });
  if (!xs.length) return null;
  return [Math.min(...xs) - 30, Math.max(...xs) + 30];
}

// 缩放倍率不能大到让保留范围超出画面（keep 是原图像素）
function frontKeepScale(scale, cw, keep) {
  return keep && FRONT_BAND ? Math.min(scale, cw / Math.max(1, keep[1] - keep[0])) : scale;
}

// 水平位置：保留范围有一部分在画面外的话往内移（图片边缘一样不能露出空白）
function frontKeepOx(ox, scale, cw, dispW, keep) {
  if (keep) {
    const vx0 = -ox / scale, vw = cw / scale;
    if (keep[0] < vx0) ox = -keep[0] * scale;
    else if (keep[1] > vx0 + vw) ox = cw - keep[1] * scale;
  }
  return Math.round(Math.min(0, Math.max(cw - dispW, ox)));
}

// 图片比容器矮（oy > 0）时：上面那条填深色，下缘 40px 渐层跟图片接起来
function updateFrontBand(container, oy) {
  const band = container && container.querySelector(":scope > .frontBand");
  if (!band) return;
  if (oy > 0) band.style.height = oy + 40 + "px";
  band.classList.toggle("on", oy > 0);
}

(() => {
  // 分割模式左边正面图的宽度：88.89vh 刚好让左边维持 16:9 画面时的比例（960x1080），
  // 所以 16:9 以上的宽萤幕还是 50%，16:10 全萤幕约 55.6%；最多 58%，右边说明栏才不会太窄。
  // 直式画面（手机）各页自己改成上下分，这里不管（排在各页样式後面，要用 media 避开，不然会盖掉）
  const split = document.createElement("style");
  split.textContent = `
  @media (min-aspect-ratio: 1001/1000) {
    #page { --split-w: clamp(50vw, 88.89vh, 58vw); }
    #page.split-mode #frontStage { right: calc(100% - var(--split-w)); }
    #page.split-mode #infoPanel { padding-left: calc(var(--split-w) + var(--panel-pad-l)); }
  }`;
  document.head.appendChild(split);

  if (!FRONT_BAND) return;
  const style = document.createElement("style");
  style.textContent = `
  /* 正面特写上方的深色顶栏（见 frontfit.js）：跟正面图（z-index 1）同一层、排在它後面才叠得到图片上，
     可点区域的 svg（z-index 2）还是在最上面；只是一层渐层，不做模糊，不吃效能 */
  .frontBand {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: 0;
    z-index: 1;
    background: linear-gradient(to bottom, #070b12 0, #070b12 calc(100% - 40px), rgba(7, 11, 18, 0) 100%);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.5s ease;
    /* 自己独立一层：正面图推近／模糊淡入时，顶栏不用跟着每一格重画（以前就是这条在卡） */
    will-change: opacity;
    transform: translateZ(0);
  }
  #page.front-mode .frontBand.on { opacity: 1; }
  /* 离开正面特写：一开始就跟正面图一起淡出，不要等整个转场结束才消失 */
  #page.front-leaving .frontBand { opacity: 0; }`;
  document.head.appendChild(style);

  // 每张正面图後面放一条顶栏
  ["frontView", "frontView2"].forEach((id) => {
    const img = document.getElementById(id);
    if (!img || (img.nextElementSibling && img.nextElementSibling.classList.contains("frontBand"))) return;
    const band = document.createElement("div");
    band.className = "frontBand";
    img.after(band);
  });

  // 侦测「正在离开正面特写」：front-ready 被拿掉、但 front-mode 还在的那段时间
  const page = document.getElementById("page");
  if (!page) return;
  let wasReady = false;
  new MutationObserver(() => {
    const ready = page.classList.contains("front-ready");
    const mode = page.classList.contains("front-mode");
    const leaving = page.classList.contains("front-leaving");
    // 只在真的要改的时候才动 class（改 class 本身又会触发这里，没判断的话会一直循环）
    if (wasReady && !ready && mode && !leaving) page.classList.add("front-leaving");
    else if (leaving && (!mode || ready)) page.classList.remove("front-leaving");
    wasReady = ready;
  }).observe(page, { attributes: true, attributeFilter: ["class"] });
})();

// ============ 资讯卡（深色、有数值的小方框）统一大小 ============
// 各页面的状态卡原本用原图像素画，图放大多少倍卡片就跟着变多大，所以每个方案的卡片大小都不一样、而且偏大。
// 这里把所有浮在画面上的资讯卡，依卡片标题（第一行文字）的字级反推缩放：标题在萤幕上一律 CARD_TITLE_PX 像素，
// 卡片其他部分等比例缩放，所以每张卡片看起来差不多大、不管视窗或图片放大倍率。
// 卡片以左上角为基准缩小（位置不变，只是变小）。
// 不处理：固定在萤幕／设备框里的（屋顶监测萤幕里的卡片 .inScreen、萤幕上的仪表板 demoScrBg 不在清单里）
(() => {
  const CARD_TITLE_PX = 15;
  const CARD_BG = ["demoCardBg", "aqCardBg", "daliCardBg", "slCardBg", "pcCardBg", "fxCardBg", "rbCardBg",
    "gfCardBg", "thCardBg", "vtCardBg", "vtAqCardBg", "solarCardBg", "sceneCardBg"].map((c) => "." + c).join(",");
  const SKIP = ".inScreen";
  const NS = "http://www.w3.org/2000/svg";

  // 原图座标 1 单位 = 几个萤幕像素（可点区域 svg 是 viewBox＋slice 铺满，跟手指大小同一套算法）；
  // 再乘上卡片到 svg 之间每一层 transform 属性的缩放（不含 CSS 动画，卡片弹出动画进行中也量得准）
  function unitPx(el, svg, skip) {
    const vb = svg.viewBox && svg.viewBox.baseVal;
    if (!vb || !vb.width || !svg.clientWidth) return 0;
    let s = Math.max(svg.clientWidth / vb.width, svg.clientHeight / vb.height);
    for (let n = el.parentNode; n && n !== svg; n = n.parentNode) {
      if (n === skip || !n.transform) continue;
      const t = n.transform.baseVal.consolidate();
      if (t) s *= Math.hypot(t.matrix.a, t.matrix.b);
    }
    return s;
  }

  function fitCards() {
    document.querySelectorAll(CARD_BG).forEach((rect) => {
      if (rect.closest(SKIP)) return;
      const svg = rect.ownerSVGElement;
      // 底框已经被包进 cardFit 那层的话，卡片本身是再上一层（2026-11-30 修：以前把 cardFit 当成卡片又包一层，
      // 包完触发 MutationObserver 再跑一次又再包一层，每个画面格都在包、越包越深，停在正面画面越久越卡）
      let host = rect.parentNode;
      if (host && host.classList && host.classList.contains("cardFit")) host = host.parentNode;
      if (!svg || !host) return;
      // 只处理底框画在卡片原点（左上角）的卡片
      if (!host.__cardFit && (+rect.getAttribute("x") || +rect.getAttribute("y"))) return;
      // 卡片内容包一层，缩放放在这层（不动卡片本身的 transform，也不会跟卡片的 CSS 动画打架）
      let wrap = host.__cardFit;
      if (!wrap) {
        wrap = document.createElementNS(NS, "g");
        wrap.setAttribute("class", "cardFit");
        while (host.firstChild) wrap.appendChild(host.firstChild);
        host.appendChild(wrap);
        host.__cardFit = wrap;
      } else {
        // 卡片建好後才加进来的东西（例如之後才出现的一行）也收进这层，一起缩放
        [...host.childNodes].forEach((n) => { if (n !== wrap) wrap.appendChild(n); });
      }
      const title = wrap.querySelector("text");
      // 靠左对齐的文字（标题、标签）比卡片宽的话，底框加宽到包得住（右边留 14）
      if (!rect.__baseW) rect.__baseW = +rect.getAttribute("width") || 0;
      let need = rect.__baseW;
      wrap.querySelectorAll("text").forEach((t) => {
        if (getComputedStyle(t).textAnchor !== "start") return;
        try { const b = t.getBBox(); if (b.width) need = Math.max(need, b.x + b.width + 14); } catch (e) {}
      });
      if (need > rect.__baseW) {
        const grow = Math.ceil(need) - rect.__baseW;
        rect.setAttribute("width", rect.__baseW + grow);
        // 靠右对齐的数值跟着右边框一起往右移（原本的 x 记在 __baseX，重复套用不会越移越远）
        wrap.querySelectorAll("text").forEach((t) => {
          if (getComputedStyle(t).textAnchor !== "end") return;
          if (t.__baseX == null) t.__baseX = +t.getAttribute("x") || 0;
          t.setAttribute("x", t.__baseX + grow);
        });
      }
      const fs = title ? parseFloat(getComputedStyle(title).fontSize) : 0;
      const px = unitPx(rect, svg, wrap);
      if (!fs || !px) return;
      const s = CARD_TITLE_PX / (fs * px);
      // 对齐点（卡片 g 上的 data-anchor／data-ax，见各页 createDemoEffect 的 card.anchor）：
      //   预设以左上角为准缩放（往右下长）；"right" 右缘固定在 data-ax（放在产品左边的卡片，放大时不会往右盖到产品）；
      //   "center" 上缘中点固定在 data-ax（放在产品正下方的卡片，左右对称）
      const anchor = host.getAttribute && host.getAttribute("data-anchor");
      const ax = +(host.getAttribute && host.getAttribute("data-ax")) || 0;
      const wNow = +rect.getAttribute("width") || 0;
      const tx = anchor === "right" ? ax - wNow * s : anchor === "center" ? ax - wNow * s / 2 : 0;
      // 上下：data-anchor-y="middle" ＝ 卡片垂直置中在 data-ay（例如放在产品左边、跟产品同一水平线）
      const ay = +(host.getAttribute && host.getAttribute("data-ay")) || 0;
      const ty = host.getAttribute && host.getAttribute("data-anchor-y") === "middle" ? ay - (+rect.getAttribute("height") || 0) * s / 2 : 0;
      wrap.setAttribute("transform", `${tx || ty ? `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) ` : ""}scale(${s.toFixed(4)})`);
    });
  }

  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fitCards(); });
  };
  const start = () => {
    // 卡片建立（加入元素）、版面重算（viewBox 改变）、视窗大小改变、卡片里的文字换内容（状态列变长要加宽）时重新套用；
    // 一个画面最多跑一次（requestAnimationFrame 合并）
    const mo = new MutationObserver((list) => {
      if (list.some((m) => m.type === "attributes" || m.target.nodeName === "text" ||
          [...m.addedNodes].some((n) => n.nodeType === 1))) schedule();
    });
    document.querySelectorAll('svg[id^="frontHotspots"]').forEach((svg) =>
      mo.observe(svg, { childList: true, subtree: true, attributes: true, attributeFilter: ["viewBox"] }));
    window.addEventListener("resize", schedule);
    schedule();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
