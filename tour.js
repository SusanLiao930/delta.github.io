// ============ 展场自动导览（轮播） ============
// 城市总览（cover.html／index.html）、高端商办与政务公建主画面和五个楼层页都载入这支（放在页面自己的 <script> 後面，
// 才读得到页面的 zoneData、productData、enterFrontView、exitFrontView、frontActive 这些变数）。
//
// 流程：城市总览 → 点「高端商办与政务公建」→ 主画面（大楼）→ 地下停车场 → 大楼 → 大厅 → 大楼 → 会议室/企业机房 → 大楼
//   → 办公室 → 大楼 → 屋顶 → 大楼 → 点「返回城市总览」一直循环（每层播完都先回大楼，由大楼上的手指点下一层）；
//   每层楼依序进入每个解决方案，画面上出现一只「导览手指」移到设备上点一下，播完那个设备的互动再换下一个；
//   需要拖曳的（大厅读卡机的识别证、停车场的充电枪）由导览手指自己拖过去。
//   换页时网址带 ?tour=1，下一页一载入就接着播。
//
// 操作：
//   画面正上方中间的小胶囊（「自动导览中｜位置」）：▶ 播放（从这一层目前的位置开始，播完接着播下一层）／❚❚ 暂停（停在原地，再按 ▶ 从刚刚的设备继续）
//   轮播中有民众点画面（控制钮以外的地方）→ 轮播停止、画面停在原地，让民众从这里自己操作
//   不管停在哪一页，IDLE_MS 内都没人碰 → 自动回城市总览从头轮播（暂停中的话就从暂停的地方继续）
//
// 每个设备播多久：依动画长短自动估（dwellMs）；某个设备想自己指定的话，在页面资料的 screen 上加 tourMs（毫秒）
(() => {
  // 城市总览（轮播的起点；index.html 跟 cover.html 是同一个画面）、高端商办与政务公建主画面
  const CITY = "cover.html";
  const CITY_PAGES = ["cover.html", "index.html"];
  const HOME = "commercial.html";
  // 由下往上；order 是这层楼解决方案的播放顺序（页面 productData 的代号，没列到的接在最後）
  const FLOORS = [
    { page: "commercial-parking.html", name: "地下冷源机房",
      // 制冷系统AI节能 → 能源管理
      order: ["chillerAI", "energyManagement"] },
    { page: "commercial-floor1.html", name: "大厅",
      // 中央监控 → 空调能效 → 室内空气 → 智能照明
      order: ["centralMonitoring", "hvacOptimization", "airQualitySolution", "energyLightingSolution"] },
    { page: "commercial-floor2.html", name: "多功能会议室",
      // 房间区域控制 → 室内空气品质管理
      order: ["hvac", "airQualityDetection"] },
    { page: "commercial-floor3.html", name: "办公室",
      // VAV 变风量空调 → 智能照明 → 室内空气质量 → LoRaWAN 无线改造
      order: ["hvacOptimization", "smartLighting", "airQuality", "lorawan"] },
    { page: "commercial-roof.html", name: "屋顶" }
  ];
  // 没人操作多久之後自动回主画面重新轮播
  const IDLE_MS = 5 * 60 * 1000;
  // 自动轮播到城市总览时，先停几秒让人看城市，再点进高端商办与政务公建
  const HOME_HOLD_MS = 5000;
  // 按播放键之後、或自动轮播进到主画面（大楼）时，导览手指多久出来
  const MANUAL_START_MS = 500;
  // 进到一个解决方案後，先停一下让人看画面和右侧说明，再开始点设备
  const SOLUTION_INTRO_MS = 1800;

  // 网址只到资料夹（例如 http://…/）时开的是 index.html
  const pageName = decodeURIComponent(location.pathname.split("/").pop() || "") || "index.html";
  const isCity = CITY_PAGES.includes(pageName);
  const isHome = pageName === HOME;
  const floorIndex = FLOORS.findIndex((f) => f.page === pageName);
  if (!isCity && !isHome && floorIndex < 0) return;

  // ---------- 状态 ----------
  // state："idle"（没在导览）／"playing"／"paused"
  let state = "idle";
  // 每次播放、暂停都换一个新的 token，旧的流程等到下一步发现 token 不对就自己停掉
  let runToken = 0;
  const CANCEL = { cancelled: true };
  // 楼层页目前播到哪：第几个解决方案、这个方案里点过哪些设备、正在播哪一个
  const pos = { sol: 0, visited: new Set(), current: null };

  const alive = (tk) => { if (tk !== runToken || state !== "playing") throw CANCEL; };
  const sleep = (ms, tk) => new Promise((r) => setTimeout(r, ms)).then(() => alive(tk));
  async function waitFor(fn, tk, timeout = 8000) {
    const end = performance.now() + timeout;
    while (!fn()) {
      if (performance.now() > end) return false;
      await sleep(100, tk);
    }
    return true;
  }

  // ---------- 样式（只用到这支程式的元素，写在这里不动各页的 CSS） ----------
  const css = `
  /* 小小的胶囊，固定在画面正上方中间：播放键＋「自动导览中｜位置」 */
  #tourCtrl {
    position: fixed;
    left: 50%;
    top: clamp(10px, 3vmin, 26px);
    transform: translateX(-50%);
    z-index: 9;
    display: flex;
    align-items: center;
    gap: clamp(6px, 1vmin, 8px);
    max-width: calc(100vw - 2 * clamp(120px, 26vmin, 220px));
    padding: 3px clamp(10px, 1.8vmin, 14px) 3px 3px;
    color: #eaf2ff;
    background: rgba(8, 16, 30, 0.72);
    /* 白色：跟画面上其他蓝色的标签、按钮区分开来 */
    border: 1px solid rgba(255, 255, 255, 0.7);
    border-radius: 999px;
    backdrop-filter: blur(10px);
    font-family: "Segoe UI", "Microsoft JhengHei", "PingFang TC", sans-serif;
    box-sizing: border-box;
  }
  #tourBtn {
    flex-shrink: 0;
    width: clamp(24px, 4vmin, 30px);
    height: clamp(24px, 4vmin, 30px);
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #06131f;
    background: #ffffff;
    border: none;
    border-radius: 50%;
    cursor: pointer;
    transition: background 0.25s ease, transform 0.2s ease;
  }
  #tourBtn:hover { background: #dfe7f0; }
  #tourBtn:active { transform: scale(0.94); }
  #tourBtn svg { width: 46%; height: 46%; }
  /* 没在播放时播放键慢慢一亮一暗，吸引人按 */
  #tourCtrl.idle #tourBtn { animation: tourBtnPulse 2s ease-in-out infinite; }
  @keyframes tourBtnPulse {
    0%, 100% { box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.6); }
    50% { box-shadow: 0 0 0 7px rgba(255, 255, 255, 0); }
  }
  #tourTitle {
    min-width: 0;
    font-size: clamp(10.5px, 1.7vmin, 13px);
    font-weight: 600;
    letter-spacing: 0.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  #tourCtrl.playing #tourTitle { color: #ffffff; }

  /* 导览手指：移到设备上、点一下（跟画面上提示用的手指同一个外形，大一点、白色发光） */
  #tourCursor {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 9;
    width: 56px;
    height: 56px;
    margin: -16.6px 0 0 -23.3px; /* 让食指指尖（图示座标 10, 7.1）刚好对在 left/top 那一点 */
    pointer-events: none;
    opacity: 0;
    transition: left 0.75s cubic-bezier(0.45, 0, 0.2, 1), top 0.75s cubic-bezier(0.45, 0, 0.2, 1), opacity 0.4s ease;
  }
  #tourCursor.show { opacity: 1; }
  #tourCursor svg {
    width: 100%;
    height: 100%;
    fill: #ffffff;
    filter: drop-shadow(0 0 1px rgba(6, 19, 31, 0.95)) drop-shadow(0 0 8px rgba(79, 209, 255, 0.95));
    transform-origin: 42% 30%;
    transition: transform 0.15s ease;
  }
  #tourCursor.tap svg { transform: scale(0.82); }
  /* 点下去时指尖冒出一圈波纹 */
  #tourCursor::after {
    content: "";
    position: absolute;
    left: 23.3px;
    top: 16.6px;
    width: 12px;
    height: 12px;
    margin: -6px 0 0 -6px;
    border: 2px solid #7fe6ff;
    border-radius: 50%;
    opacity: 0;
  }
  #tourCursor.tap::after { animation: tourRipple 0.6s ease-out; }
  @keyframes tourRipple {
    0% { opacity: 1; transform: scale(0.5); }
    100% { opacity: 0; transform: scale(4); }
  }`;
  const styleEl = document.createElement("style");
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  // ---------- 控制钮 ----------
  const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1.2"/><rect x="14" y="4" width="5" height="16" rx="1.2"/></svg>';
  const ctrl = document.createElement("div");
  ctrl.id = "tourCtrl";
  ctrl.innerHTML = `<button id="tourBtn" type="button"></button><span id="tourTitle"></span>`;
  document.body.appendChild(ctrl);
  const tourBtn = ctrl.querySelector("#tourBtn");
  const tourTitle = ctrl.querySelector("#tourTitle");

  // 导览手指（食指指尖在图示座标 10, 7.1）
  const HAND_PATH = "M8.5 16V8.6A1.5 1.5 0 0 1 11.5 8.6V12.9A1.4 1.4 0 0 1 14.3 12.9V13.6A1.35 1.35 0 0 1 17 13.6V14.6A1.2 1.2 0 0 1 19.4 14.6V17.6C19.4 20.6 17.6 22.6 14.6 22.6H12.6C10.9 22.6 9.8 21.9 8.9 20.9L5 16.7A1.35 1.35 0 0 1 6.95 14.9L8.5 16Z";
  const cursor = document.createElement("div");
  cursor.id = "tourCursor";
  cursor.innerHTML = `<svg viewBox="0 0 24 24"><path d="${HAND_PATH}"/></svg>`;
  document.body.appendChild(cursor);

  function updateUI() {
    ctrl.className = state;
    tourBtn.innerHTML = state === "playing" ? ICON_PAUSE : ICON_PLAY;
    tourBtn.title = state === "playing" ? "暂停自动导览" : "播放自动导览";
    tourBtn.setAttribute("aria-label", tourBtn.title);
    // 只写状态和位置，例如「自动导览中｜办公室」
    const where = isCity ? "城市总览" : isHome ? "高端商办与政务公建" : FLOORS[floorIndex].name;
    tourTitle.textContent = state === "playing" ? `自动导览中｜${where}`
      : state === "paused" ? `已暂停｜${where}` : "自动导览";
    if (state !== "playing") cursor.classList.remove("show");
  }

  // 按控制钮：播放 ↔ 暂停（控制钮本身不算「民众打断」，见下面 onUserInput）
  tourBtn.addEventListener("click", () => {
    if (state === "playing") pause();
    else play(true);
  });

  // byButton：按播放键开始的，手指马上（MANUAL_START_MS）出来；
  // 换页进来自动接着播的，城市总览、主画面先停 HOME_HOLD_MS 让人看一下画面
  function play(byButton = false) {
    state = "playing";
    runToken++;
    updateUI();
    const tk = runToken;
    // 主画面（大楼）只是往楼层走的过渡，不管怎麽进来手指都马上出来
    const hold = byButton || isHome ? MANUAL_START_MS : HOME_HOLD_MS;
    (isCity ? runCity(tk, hold) : isHome ? runHome(tk, hold) : runFloor(tk)).catch((e) => {
      if (e !== CANCEL) console.error("自动导览发生错误：", e);
    });
  }
  function pause() {
    state = "paused";
    runToken++;
    // 正在播的那个设备，继续播时从头再播一次
    if (pos.current) pos.visited.delete(pos.current);
    updateUI();
  }

  // ---------- 民众操作：轮播中点画面 → 停止、停在原地让民众自己点；任何操作都重新计算闲置时间 ----------
  let idleTimer = null;
  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(onIdle, IDLE_MS);
  }
  function onIdle() {
    if (state === "playing") return resetIdle();
    // 暂停中：从暂停的地方继续；没在导览：回城市总览从头轮播
    if (state === "paused") return play();
    if (isCity) play();
    else goTo(CITY, true);
  }
  // 只看真的使用者操作（isTrusted）：导览手指自己送出的点击、拖曳都是程式产生的，不算
  function onUserInput(event) {
    if (!event.isTrusted) return;
    resetIdle();
    if (state !== "playing" || event.target.closest("#tourCtrl")) return;
    // 轮播中被点：这一下不要再触发页面上的动作（例如刚好点到图标），只是停止轮播；
    // 画面停在原地（正在看的楼层、方案都不动），民众觉得有趣可以直接接着点；闲置 IDLE_MS 後才回城市总览重新轮播
    event.preventDefault();
    event.stopPropagation();
    blockNextClick();
    state = "idle";
    runToken++;
    updateUI();
  }
  function blockNextClick() {
    const block = (e) => { e.preventDefault(); e.stopPropagation(); };
    document.addEventListener("click", block, { capture: true, once: true });
    setTimeout(() => document.removeEventListener("click", block, { capture: true }), 600);
  }
  document.addEventListener("pointerdown", onUserInput, true);
  ["keydown", "wheel", "mousemove", "touchstart"].forEach((type) =>
    document.addEventListener(type, (e) => { if (e.isTrusted) resetIdle(); }, { capture: true, passive: true }));

  // 换页（黑幕淡入後换，跟各页自己的换页一样）；tour：下一页一载入就接着播；
  // next：回到主画面（大楼）时要接着去的楼层（FLOORS 的第几个，等於 FLOORS.length 表示全部播完、回城市总览）
  let leaving = false;
  function goTo(page, tour, next) {
    if (leaving) return;
    leaving = true;
    const overlay = document.getElementById("transitionOverlay");
    if (overlay) overlay.classList.add("active");
    const query = tour ? "?tour=1" + (next != null ? "&next=" + next : "") : "";
    setTimeout(() => location.replace(page + query), 550);
  }

  // ---------- 导览手指 ----------
  // 移到画面座标 (x, y)；超出视窗的话夹回画面里
  async function moveCursor(x, y, tk) {
    x = Math.max(12, Math.min(innerWidth - 12, x));
    y = Math.max(12, Math.min(innerHeight - 12, y));
    const wasShown = cursor.classList.contains("show");
    if (!wasShown) {
      // 第一次出现：直接放在目标旁边再淡入，不要从左上角飞过来
      cursor.style.transition = "none";
      cursor.style.left = x + 40 + "px";
      cursor.style.top = y + 60 + "px";
      void cursor.offsetWidth;
      cursor.style.transition = "";
      cursor.classList.add("show");
      await sleep(80, tk);
    }
    cursor.style.left = x + "px";
    cursor.style.top = y + "px";
    await sleep(800, tk);
  }
  async function tapCursor(tk) {
    cursor.classList.remove("tap");
    void cursor.offsetWidth;
    cursor.classList.add("tap");
    await sleep(180, tk);
    cursor.classList.remove("tap");
  }
  // 点完设备後手指淡出，不要挡住动画
  const hideCursor = () => cursor.classList.remove("show");
  const centerOf = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const moveCursorTo = (el, tk) => {
    const c = centerOf(el);
    return moveCursor(c.x, c.y, tk);
  };
  // SVG 座标（原图像素）→ 画面座标
  function svgToScreen(svg, x, y) {
    const p = svg.createSVGPoint();
    p.x = x;
    p.y = y;
    return p.matrixTransform(svg.getScreenCTM());
  }

  // ---------- 城市总览：看一下城市 → 手指点「高端商办与政务公建」→ 进主画面 ----------
  async function runCity(tk, hold) {
    await sleep(hold, tk);
    const zone = typeof zoneData !== "undefined" && zoneData.find((z) => z.id === "commercial");
    if (zone && zone.btnEl) {
      await moveCursorTo(zone.btnEl, tk);
      await tapCursor(tk);
      await sleep(300, tk);
    }
    goTo(HOME, true);
  }

  // ---------- 主画面（大楼）：手指点下一层楼的标签 → 进那一层；全部播完就点「返回城市总览」----------
  // 网址的 next 是要去第几层（楼层页播完会带着回来）；没有 next（从城市总览进来、或按播放键）就从第一层开始
  async function runHome(tk, hold) {
    await sleep(hold, tk);
    // 主画面的说明栏进页面 0.7 秒後才滑出来，会被盖到的楼层按钮那时才换到楼层左边；
    // 等说明栏打开（按钮已经在新位置）再读位置，手指直接移到按钮现在的地方
    const panel = document.getElementById("infoPanel");
    if (panel) await waitFor(() => panel.classList.contains("open"), tk, 1500);
    const nextParam = new URLSearchParams(location.search).get("next");
    const next = nextParam == null ? 0 : Math.max(0, Math.min(FLOORS.length, +nextParam || 0));
    let target = null;
    if (next < FLOORS.length) {
      const spot = typeof hotspots !== "undefined" && hotspots.find((h) => h.target === FLOORS[next].page);
      target = spot && spot.btnEl;
    } else {
      target = document.getElementById("backBtn");
    }
    if (target) {
      await moveCursorTo(target, tk);
      await tapCursor(tk);
      await sleep(300, tk);
    }
    if (next < FLOORS.length) goTo(FLOORS[next].page, true);
    else goTo(CITY, true);
  }

  // ---------- 楼层页 ----------
  // 这层楼的解决方案（照页面资料的顺序；有正面图的才进得去；hideIcon 隐藏图标的方案跳过）
  function solutionIds() {
    if (typeof productData === "undefined") return [];
    const ids = Object.keys(productData).filter((id) =>
      typeof sceneIconEls !== "undefined" && sceneIconEls[id] && !productData[id].hideIcon &&
      (productData[id].frontImage || productData[id].splitView));
    // 照 FLOORS 里指定的顺序排，没列到的照页面资料的顺序接在後面
    const order = FLOORS[floorIndex].order || [];
    const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length + ids.indexOf(id));
    return ids.sort((a, b) => rank(a) - rank(b));
  }
  const pageEl = () => document.getElementById("page");
  const frontReady = () => pageEl().classList.contains("front-ready");

  async function runFloor(tk) {
    const ids = solutionIds();
    // 从主画面以外的地方按 ▶、而且正在看某个方案：从那个方案开始
    if (frontActive && ids.includes(frontProductId) && ids[pos.sol] !== frontProductId) {
      pos.sol = ids.indexOf(frontProductId);
      pos.visited = new Set();
    }
    for (; pos.sol < ids.length; pos.sol++) {
      const id = ids[pos.sol];
      updateUI();
      if (!(frontActive && frontProductId === id)) {
        await leaveSolution(tk);
        await enterSolution(id, tk);
        pos.visited = new Set();
        await sleep(SOLUTION_INTRO_MS, tk);
      }
      // 一个一个点设备：每次挑「现在看得到、还没点过」的第一个
      // （例如会议室平板：情境页的按钮点完 → 点 Manual 换到手动页 → 手动页的按钮才出现）
      for (let g = nextHotspot(); g; g = nextHotspot()) {
        pos.current = g._screen;
        pos.visited.add(g._screen);
        try {
          await playHotspot(g, tk);
        } catch (e) {
          if (e === CANCEL) throw e;
          console.error("自动导览：这个设备播放失败，跳过", e);
        }
        pos.current = null;
      }
      await sleep(600, tk);
      hideCursor();
    }
    // 这层播完：回到楼层画面 → 回主画面（大楼），由大楼上的手指点下一层
    // （屋顶播完一样回大楼，再点「返回城市总览」从头循环）
    await leaveSolution(tk);
    await sleep(800, tk);
    goTo(HOME, true, floorIndex + 1);
  }

  async function enterSolution(id, tk) {
    // 刚离开上一个方案时页面有冷却时间（frontCooldownUntil），等过了再点图标
    await waitFor(() => !frontBusy && performance.now() > frontCooldownUntil, tk);
    await moveCursorTo(sceneIconEls[id], tk);
    await tapCursor(tk);
    hideCursor();
    for (let attempt = 0; attempt < 2; attempt++) {
      enterFrontView(id);
      if (await waitFor(() => frontReady() && frontProductId === id, tk, 9000)) return;
    }
    throw new Error("进不去方案：" + id);
  }
  async function leaveSolution(tk) {
    if (!frontActive) return;
    await waitFor(() => !frontBusy, tk);
    exitFrontView();
    await waitFor(() => !frontActive && !frontBusy, tk, 6000);
    await sleep(1000, tk);
  }

  // 现在可以点、还没点过的下一个设备（照画面上的顺序）
  // 页面资料的 screen 可以加 tourAfter（另一个 screen 的 label）：等那一个点过才点，而且紧接在它後面
  // （例如会议室平板情境页的 UNO 读数，等手动页全部点完、回到情境页之後才点）
  function nextHotspot() {
    const list = Array.from(document.querySelectorAll("#frontStage .screen-hotspot"));
    const screens = list.map((g) => g._screen);
    const indexOfLabel = (label) => screens.findIndex((s) => s && s.label === label);
    const order = (g, i) => (g._screen.tourAfter ? indexOfLabel(g._screen.tourAfter) + 0.5 : i);
    const candidates = list.map((g, i) => ({ g, i })).filter(({ g }) => {
      const s = g._screen;
      if (!s || pos.visited.has(s) || s.passive) return false;
      if (s.tourAfter && !pos.visited.has(screens[indexOfLabel(s.tourAfter)])) return false;
      // off：会议室平板另一页的按钮、投影机没开时布幕上的区域；fx-busy 的萤幕等一下还是会轮到
      if (g.classList.contains("off") || g.style.pointerEvents === "none") return false;
      return getComputedStyle(g).display !== "none";
    });
    candidates.sort((a, b) => order(a.g, a.i) - order(b.g, b.i));
    return candidates.length ? candidates[0].g : null;
  }

  // 手指要点的位置：画面上提示手指的指尖；平板按钮的手指放在按钮旁边，改点按钮正中间
  function hotspotPoint(g) {
    const hp = g.querySelector(".tapHandPos");
    const svg = g.ownerSVGElement;
    if (hp && !hp.dataset.beside && svg) return svgToScreen(svg, +hp.dataset.cx, +hp.dataset.cy);
    return centerOf(g.querySelector(".screenShape") || g);
  }

  async function playHotspot(g, tk) {
    // 被别的动画占用中的萤幕（fx-busy）等它播完
    await waitFor(() => !g.classList.contains("fx-busy"), tk, 8000);
    const s = g._screen;
    const p = hotspotPoint(g);
    await moveCursor(p.x, p.y, tk);
    // 先停一下显示产品名称（跟滑鼠移上去一样），再点下去
    g.dispatchEvent(new MouseEvent("mouseenter"));
    await sleep(700, tk);
    // 会议室平板手动页的按钮（showOn＋action）：能点几下就点几下，一直点到会议室的状态不再改变、或回到点过的状态为止
    // （例如灯光转一圈 4 下、窗帘降到底再升回去、温度调到上下限、风速调到最大或关闭）
    // （只比灯光、投影机、窗帘、空调这些实际的状态，不比「目前是哪个情境」「是不是手动」这类标记；情境按钮点一下就好）
    const roomState = () => {
      if (typeof roomFx === "undefined" || !roomFx || !roomFx.state) return null;
      const { scene, manual, idle, ...rest } = roomFx.state;
      return JSON.stringify(rest);
    };
    // （投影机 ON／OFF 这种开关点一下就到位，不用连点）
    const repeat = s.showOn && s.action && !s.action.scene && s.action.projector == null && roomState() != null;
    const seen = new Set([roomState()]);
    const click = () => (g.querySelector(".screenShape") || g).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await tapCursor(tk);
    click();
    await sleep(900, tk);
    // tourStop（例如 { front: 40 }）：会议室状态到了这个值就不再连点（灯光开到 40% 就停，不要全关）
    const reached = () => s.tourStop && roomFx && roomFx.state &&
      Object.entries(s.tourStop).every(([k, v]) => roomFx.state[k] === v);
    for (let n = 1; repeat && n < 14; n++) {
      const now = roomState();
      if (seen.has(now) || reached()) break;
      seen.add(now);
      await tapCursor(tk);
      click();
      await sleep(900, tk);
    }
    g.dispatchEvent(new MouseEvent("mouseleave"));

    // 需要拖曳的设备：导览手指自己把识别证拖到读卡机、把充电枪拖到车子的充电口
    const e = s.effect || {};
    if (e.type === "cardTap") {
      const card = g.querySelector(".idCard");
      const r = e.reader;
      if (card) await dragTo(card, g.ownerSVGElement, (r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2, tk);
    } else if (e.type === "evCharge") {
      const gun = g.querySelector(".evGunPos");
      if (gun) await dragTo(gun, g.ownerSVGElement, e.port.x, e.port.y, tk);
    } else {
      hideCursor();
    }
    await sleep(dwellMs(s), tk);
  }

  // 拖曳物件的定位点（页面用 style.transform 的 translate 摆位置，判断有没有碰到目标也是用这一点，
  // 例如充电枪是枪口）：从这一点按下去、拖到目标，放开时定位点才会刚好落在目标上
  function anchorOf(handle, svg) {
    for (let el = handle; el && el !== svg; el = el.parentNode) {
      const m = /translate\(\s*([-\d.]+)px,\s*([-\d.]+)px\s*\)/.exec(el.style && el.style.transform || "");
      if (m) return svgToScreen(svg, +m[1], +m[2]);
    }
    return centerOf(handle);
  }

  // 模拟拖曳：在 handle 上按下 → 一路移动到 SVG 座标 (tx, ty) → 放开（页面上的拖曳程式照样接得到）
  async function dragTo(handle, svg, tx, ty, tk) {
    const from = anchorOf(handle, svg);
    const to = svgToScreen(svg, tx, ty);
    await moveCursor(from.x, from.y, tk);
    const opts = (x, y, buttons) => ({ bubbles: true, cancelable: true, clientX: x, clientY: y,
      pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons });
    handle.dispatchEvent(new PointerEvent("pointerdown", opts(from.x, from.y, 1)));
    // 手指跟着卡片／枪一起移动（不用 CSS 的移动动画，每一格直接放到位）
    cursor.style.transition = "opacity 0.4s ease";
    const STEPS = 30;
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS, e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const x = from.x + (to.x - from.x) * e, y = from.y + (to.y - from.y) * e;
      cursor.style.left = x + "px";
      cursor.style.top = y + "px";
      handle.dispatchEvent(new PointerEvent("pointermove", opts(x, y, 1)));
      await sleep(1100 / STEPS, tk);
    }
    handle.dispatchEvent(new PointerEvent("pointerup", opts(to.x, to.y, 0)));
    cursor.style.transition = "";
    await sleep(500, tk);
    hideCursor();
  }

  // 设备点下去之後要停多久（毫秒）：依各种互动动画的长度估，播完再多留一点时间看结果
  function dwellMs(s) {
    if (s.tourMs) return s.tourMs;
    const e = s.effect || {};
    const extra = s.imageDelay || 0;
    switch (e.type) {
      case "demo": {
        // 最後一个步骤、讯号线、数值跳完、换图的时间
        const ends = [0];
        (e.steps || []).forEach(([ms]) => ends.push(ms));
        (e.links || []).forEach((l) => ends.push(l.at || 0));
        (e.rows || []).forEach((r) => ends.push((r.at || 0) + (r.dur || 1500)));
        if (e.people && e.people.leaveAt) ends.push(e.people.leaveAt + 800);
        if (e.swapImage) ends.push(e.swapImage[0] + 600);
        if (e.screen) ends.push(2200);
        return Math.max(4500, Math.max(...ends) + 2000);
      }
      case "signage": return (e.slides || []).length * 2000 + 1500;
      case "faceScan": return 4500 + extra;
      case "cardTap": return 3500;
      case "evCharge": return 6000;
      case "airflow": case "ervFlow": case "erv": return 6000;
      case "aqLink": case "airQuality": return 11000;
      case "ventFan": return e.uno ? 12000 : 9000;
      case "thermal": return 8000;
      case "peopleCount": return 9000;
      case "cctv": return 6500;
      case "watchCam": return 8000;
      case "gateFlow": return 9000;
      case "lightSense": case "daliSense": return 10000;
      case "daliPanel": return 5000;
      case "chillerCool": return 10000;
      case "robotPatrol": return 10000;
      case "camWatch": return 7000;
      case "atmWatch": return 6500;
      case "searchlightCard": return 5000;
      case "elevatorRegen": return 7500;
      case "solarGen": return 9000;
      case "facadeText": return 7000;
      case "flipCard": return 4000;
      default:
        // 没有动画效果的：会议室平板按钮（看会议室变化）、单纯换图、太阳能那一组
        // 平板手动页的按钮已经连点过、每一下都停 0.9 秒，最後再停一下就好
        if (s.action) return s.action.scene ? 3000 : 1500;
        if (s.group) return 8000;
        return 3500 + extra;
    }
  }

  // ---------- 开始 ----------
  updateUI();
  resetIdle();
  // 网址带 ?tour=1（上一页播完换过来、或闲置自动回主画面）：页面淡入、图标出现後接着播
  if (new URLSearchParams(location.search).get("tour") === "1") {
    // 主画面一载入就开始（手指 0.5 秒後出来）；城市总览、楼层页等画面淡入、图标出现後再开始
    setTimeout(() => play(), isHome ? 0 : isCity ? 800 : 1500);
  }
  // 用浏览器「上一页」回到这页时（页面从快取还原），换页旗标重设
  // （导览换页时也会盖上黑幕，一起拿掉，不然会一直黑屏）
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    leaving = false;
    const overlay = document.getElementById("transitionOverlay");
    if (overlay) overlay.classList.remove("active");
  });
})();
