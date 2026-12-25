// "My goals" screen: every goal as a tree branch with its steps underneath.

const navRail = document.getElementById("navRail");
const goalsEl = document.getElementById("goalsView");
const goalsPanel = goalsEl.querySelector(".goals-panel");
const expandedGoals = new Set();
// the constellation is too small to read on a phone; there the list is the way in
let goalsMode = "overview";
let goalsSection = "goals"; // "day" | "goals" | "plan" | "study" | "settings" — the nav-rail tabs

// section is optional: pass it to jump straight to a tab, or omit to keep the current one
// the tab you were last in is remembered on this device, so the next start can open right there
const LAST_TAB_KEY = "roadtogoal_last_tab";
function rememberTab(name) {
  if (name === "settings") return; // a window you step into, not a place to start from
  try {
    localStorage.setItem(LAST_TAB_KEY, name);
  } catch (e) {}
}

function openGoals(section) {
  if (!lastData) return;
  if (navRail.classList.contains("open")) setMenu(false);
  const changed=section!==goalsSection;
  if (section) goalsSection = section;
  rememberTab(goalsSection);
  goalsEl.classList.add("open");
  renderGoals(!changed);
}

function closeGoals() {
  if (lastData?.workspace==="start-v1" && !lastData.goals.length) {
    openGoals("goals");
    Planner.flash("Создай первую цель, чтобы открыть дорожку");
    return;
  }
  Board.leave();
  goalsEl.classList.remove("open");
  rememberTab("road");
  Graph.stop();
  updateNavRail();
}

// highlights whichever nav-rail item matches what's on screen right now
function updateNavRail() {
  const active = goalsEl.classList.contains("open") ? goalsSection : "road";
  for (const b of document.querySelectorAll("[data-nav], [data-shortcut]")) {
    const selected = (b.dataset.nav || b.dataset.shortcut) === active;
    if (!selected && !b.classList.contains("on") && !b.hasAttribute("aria-current")) continue;
    b.classList.toggle("on",selected);
    if (selected) {
      b.setAttribute("aria-current","page");
      const parent=b.closest("details");
      if (parent) parent.open=true;
    } else b.removeAttribute("aria-current");
  }
  if (lastData) Planner.paintFolders(active);
  // the rail dot flags work waiting in "Планирование": red once a past day was
  // left unfinished, plain sky while it's only today's list that's still open
  const dot = document.getElementById("planNavDot");
  if (dot && lastData) {
    const overdue = overdueInfo().items > 0;
    const todayLeft = agendaItems(todayISO()).some((it) => !it.done);
    dot.hidden = !overdue && !todayLeft;
    dot.classList.toggle("alert", overdue);
  }
  // the study tab shows a red dot while a task is past its date
  const studyDot = document.getElementById("studyNavDot");
  if (studyDot && lastData) {
    const c = studyCounts();
    studyDot.hidden = c.late + c.soon === 0;
  }
}

navRail.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-nav]");
  if (!btn) return;
  setMenu(false);
  if (btn.dataset.nav === "settings") {
    const open = goalsEl.classList.contains("open");
    if (open && goalsSection === "settings") closeSettings();
    else {
      settingsFrom = open ? goalsSection : "road";
      openGoals("settings");
    }
  } else if (btn.dataset.nav === "road") closeGoals();
  else openGoals(btn.dataset.nav);
});

const compactNav = window.matchMedia("(max-width: 700px)");
const collapseButton = document.getElementById("navCollapse");
function setRailCollapsed(collapsed) {
  document.body.classList.toggle("rail-collapsed", collapsed);
  collapseButton.setAttribute("aria-expanded", String(!collapsed));
  collapseButton.title = collapsed ? "Развернуть меню" : "Свернуть меню";
  collapseButton.setAttribute("aria-label", collapseButton.title);
}
try { setRailCollapsed(localStorage.getItem("rtg.railCollapsed")==="1"); } catch {}
collapseButton.addEventListener("click", () => {
  const collapsed = !document.body.classList.contains("rail-collapsed");
  setRailCollapsed(collapsed);
  try { localStorage.setItem("rtg.railCollapsed",collapsed?"1":"0"); } catch {}
});
const menuButton = document.getElementById("navHandle");
const navShade = document.getElementById("navShade");
const navTree = document.getElementById("navTree");
function setMenu(open) {
  if (!open) openedAtEdge = false;
  navRail.classList.toggle("open", open);
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.title = open ? "Закрыть меню" : "Открыть меню";
  menuButton.setAttribute("aria-label", menuButton.title);
  document.querySelector('[data-shortcut=menu]').setAttribute("aria-expanded", String(open));
  navShade.hidden = !open || !compactNav.matches;
  if (open && compactNav.matches) document.getElementById("navDismiss").focus();
}
compactNav.addEventListener("change",()=>setMenu(false));
menuButton.addEventListener("click", e => {
  setMenu(!navRail.classList.contains("open"));
  if (!e.detail && navRail.classList.contains("open")) navTree.querySelector("[data-nav]").focus();
});
document.getElementById("navDismiss").addEventListener("click",()=>setMenu(false));
navShade.addEventListener("click",()=>setMenu(false));
navRail.addEventListener("click",e=>{
  if(e.target.closest("[data-rt]")) setMenu(false);
});
// Keep the edge shortcut without moving the button out from under the pointer.
let openedAtEdge = false;
navRail.addEventListener("pointermove", e => {
  if (e.pointerType === "mouse" && !e.buttons && e.clientX <= 5 && !compactNav.matches &&
      !goalsEl.classList.contains("open") && !navRail.classList.contains("open")) {
    setMenu(true);
    openedAtEdge = true;
  }
});
navRail.addEventListener("pointerleave", () => {
  if (openedAtEdge) setMenu(false);
});
document.addEventListener("pointerdown", e => {
  if (!compactNav.matches && navRail.classList.contains("open") && !navRail.contains(e.target)) setMenu(false);
}, true);
for (const shortcut of document.querySelectorAll("[data-shortcut]")) {
  const name=shortcut.dataset.shortcut;
  if (name==="menu") {
    shortcut.addEventListener("click",()=>setMenu(!navRail.classList.contains("open")));
    continue;
  }
  const link=navTree.querySelector(`[data-nav="${name}"]`);
  shortcut.prepend(link.querySelector("svg").cloneNode(true));
  shortcut.addEventListener("click",()=>link.click());
}
window.addEventListener("keydown",e=>{
  if(e.key==="Escape" && navRail.classList.contains("open")){
    e.stopImmediatePropagation();
    setMenu(false);
    if(compactNav.matches)document.querySelector("[data-shortcut=menu]").focus();
    else menuButton.focus();
  }
},true);

function goalDeadlineText(g) {
  if (!g.deadline) return "";
  const left = daysBetween(todayISO(), g.deadline);
  if (left < 0) return "срок прошёл";
  if (left === 0) return "срок сегодня";
  return `${left} ${plural(left, "день", "дня", "дней")}`;
}

function goalRow(g, isFirst, isLast) {
  const total = g.steps.length;
  const done = g.steps.filter((s) => s.done).length;
  const current = g.steps.findIndex((s) => !s.done);
  const finished = total > 0 && done === total;
  const classes = [
    "tree-goal",
    expandedGoals.has(g.id) ? "open" : "",
    g.id === lastData.activeGoalId ? "active" : "",
    finished ? "finished" : "",
  ].join(" ");

  const steps = total
    ? g.steps
        .map((s, i) => {
          const state = s.done ? "done" : i === current ? "current" : "locked";
          const isFinish = !!s.finish;
          return `
          <div class="tree-row step-row ${state}${isFinish ? " finish" : ""}" data-act="step" data-step="${s.id}">
            <span class="tree-dot">${s.done ? "✓" : ""}</span>
            <span class="tree-step-icon">${escapeHtml(s.reward)}</span>
            <span class="tree-name">${escapeHtml(s.title)}</span>
            ${state === "current" ? '<span class="tree-now">сейчас</span>' : ""}
          </div>`;
        })
        .join("")
    : '<div class="tree-empty">Шагов пока нет — добавь их на дорожке</div>';

  return `
    <div class="${classes}" data-goal="${g.id}">
      <div class="tree-row goal-row" data-act="goto">
        <button type="button" class="tree-caret" data-act="toggle" title="Показать шаги">
          <svg viewBox="0 0 10 10" width="10" height="10"><path d="M3 1.5 L7 5 L3 8.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <span class="tree-icon">${escapeHtml(g.icon)}</span>
        <span class="tree-name">${escapeHtml(upperFirst(g.mainGoal || "Без названия"))}</span>
        <span class="tree-stats">
          <span class="tree-meta">${goalDeadlineText(g)}</span>
          <span class="tree-bar"><i style="transform: scaleX(${total ? done / total : 0})"></i></span>
          <span class="tree-count">${done}/${total}</span>
        </span>
        <span class="goal-grip" title="Зажми и перетащи, чтобы поменять порядок">⠿</span>
        <button type="button" class="tree-del" data-act="delete" title="Удалить цель">✕</button>
      </div>
      <div class="tree-children"><div class="tree-children-inner">${steps}</div></div>
    </div>`;
}

// "Настройки" is a window of its own: sections on the left, the rows of the chosen one on the right.
// The gear at the bottom of the side menu opens it; the cross (or Esc) puts you back where you were.
let settingsTab = "general";
let settingsFrom = "road"; // the tab to go back to

function settingsTabs() {
  const tabs = [];
  if (!LOCAL_MODE) tabs.push({ id: "general", name: "Общие", icon: '<circle cx="10" cy="10" r="2.8"/><circle cx="10" cy="10" r="5.6"/><path d="M10 1.8v2.2M10 16v2.2M1.8 10H4M16 10h2.2"/>' });
  const acct = typeof Auth !== "undefined" && Auth.enabled();
  tabs.push({ id: "sync", name: acct ? "Аккаунт" : "Синхронизация", icon: '<path d="M16.5 8A6.5 6.5 0 0 0 4.4 6.2M3.5 12a6.5 6.5 0 0 0 12.1 1.8"/><path d="M4 2.8v3.7h3.7M16 17.2v-3.7h-3.7"/>' });
  tabs.push({ id: "look", name: "Внешний вид", icon: '<path d="M3 15l4-5 3 3 3-6 4 8"/><circle cx="14.5" cy="5" r="1.6"/>' });
  tabs.push({id:"data",name:"Копии данных",icon:'<path d="M3 4h14v12H3zM6 8h8"/>'});
  tabs.push({ id: "about", name: "О приложении", icon: '<circle cx="10" cy="10" r="7"/><path d="M10 9v5M10 6.2v.1"/>' });
  return tabs;
}

const ROAD_PREVIEW = '<svg viewBox="0 0 160 86" fill="none" stroke="currentColor" stroke-linecap="round"><path d="M10 52 C 40 52, 40 30, 70 30 S 100 64, 130 56 S 150 40, 152 38" stroke-width="2" stroke-dasharray="1 6"/><circle cx="10" cy="52" r="6" fill="currentColor" stroke="none"/><circle cx="70" cy="30" r="6" stroke-width="2"/><circle cx="130" cy="56" r="6" stroke-width="2"/></svg>';
const STAIRS_PREVIEW = '<svg viewBox="0 0 160 86" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M10 76 H44 V58 H78 V40 H112 V22 H150" stroke-width="3.5"/><circle cx="62" cy="30" r="3.6" fill="currentColor" stroke="none"/><path d="M61 36 L60 46 M60 46 L56 56 M60 46 L65 52 L65 57 M61 38 L56 44 M61 38 L66 42" stroke-width="3"/></svg>';

function settingsRowHtml(title, note, control) {
  return `
    <div class="settings-row">
      <div class="settings-text"><div class="settings-name">${title}</div><div class="settings-note">${note}</div></div>
      ${control}
    </div>`;
}

function settingsBodyHtml(tab) {
  if (tab==="data") return Planner.backups();

  if (tab === "general") {
    return `<div class="set-block">
      ${settingsRowHtml("Напоминание", "Раз в день напомнит открыть приложение", reminderControl())}
      ${settingsRowHtml("Запуск с Windows", "Приложение само откроется при включении компьютера", autostartControl())}
    </div>`;
  }
  if (tab === "look") {
    const cur = roadTheme();
    const card = (id, name, note, preview) => `
      <button type="button" class="look-card${cur === id ? " on" : ""}" data-act="road-theme" data-theme="${id}">
        ${preview}
        <span class="look-name">${name}</span>
        <span class="look-note">${note}</span>
      </button>`;
    return `<div class="set-block">${Finance.setting()}<div class="settings-row"><div class="settings-text"><div class="settings-name">Дорожка к цели</div><div class="settings-note">Как выглядит путь на главном экране</div></div></div>
      <div class="look-choices">
        ${card("road", "Дорога", "Извилистая линия, по которой идёшь шаг за шагом", ROAD_PREVIEW)}
        ${card("stairs", "Лестница", "Человечек поднимается на ступеньку с каждым выполненным шагом", STAIRS_PREVIEW)}
      </div><div style="height:12px"></div></div>
      <div class="set-block" style="margin-top:12px">${settingsRowHtml(
        "Камера",
        "Дорожка плавно едет за человечком. Выключите, чтобы двигать её только рукой",
        `<button type="button" class="switch${cameraOn() ? " on" : ""}" data-act="camera-switch" aria-label="Камера следует за человечком"><i></i></button>`
      )}</div>`;
  }
  if (tab === "sync") {
    const acct = typeof Auth !== "undefined" && Auth.enabled();
    const row = acct
      ? settingsRowHtml("Аккаунт", "Вход и синхронизация", Auth.controlHtml())
      : typeof Sync !== "undefined"
        ? settingsRowHtml("Синхронизация", "Телефон и компьютер", Sync.controlHtml())
        : "";
    const space = LOCAL_MODE && !PREVIEW
      ? settingsRowHtml("Пространство", "Данные хранятся отдельно",
          `<a class="btn" href="./index.html?start=${START_WEB ? 0 : 1}">${START_WEB ? "Прежняя версия" : "Новый старт"}</a>`)
      : "";
    return `<div class="set-block">${row}${space}</div>`;
  }
  return `<div class="set-block">
    ${settingsRowHtml("RoadToGoal", "Дорожка к цели: шаг за шагом, без спешки", "")}
    ${settingsRowHtml("Где лежат данные", LOCAL_MODE ? "В этом браузере, на этом устройстве" : "На этом компьютере, в папке приложения", "")}
  </div>`;
}

function settingsPageHtml() {
  const tabs = settingsTabs();
  if (!tabs.some((t) => t.id === settingsTab)) settingsTab = tabs[0].id;
  const cur = tabs.find((t) => t.id === settingsTab);
  return `
    <div class="set-win">
      <button type="button" class="set-x" data-act="settings-close" aria-label="Закрыть">✕</button>
      <aside class="set-side">
        <div class="set-head">Настройки</div>
        ${tabs
          .map(
            (t) => `<button type="button" class="set-tab${t.id === settingsTab ? " on" : ""}" data-act="settings-tab" data-tab="${t.id}">
          <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${t.icon}</svg>${t.name}</button>`
          )
          .join("")}
      </aside>
      <section class="set-main">
        <div class="set-title">${cur.name}</div>
        ${settingsBodyHtml(settingsTab)}
      </section>
    </div>`;
}

function closeSettings() {
  goalsSection = settingsFrom;
  if (settingsFrom === "road") closeGoals();
  else openGoals(settingsFrom);
}

function goalsMainHtml() {
  const goals = lastData.goals;
  const body =
    goalsMode === "graph"
      ? `<div class="graph-wrap">
           <svg class="graph"></svg>
           <div class="graph-legend">
             <span><i class="lg-goal"></i>цель</span><span><i class="lg-done"></i>пройден</span>
             <span><i class="lg-cur"></i>сейчас</span><span><i class="lg-lock"></i>впереди</span>
           </div>
         </div>`
      : `<div class="goals-list">
           <div class="tree">${goals.map((g, i) => goalRow(g, i === 0, i === goals.length - 1)).join("")}</div>
         </div>`;
  return `
    <div class="goals-top">
      <div>
        <div class="goals-title">Мои цели</div>
        <div class="goals-sub">${goals.length} ${plural(goals.length, "цель", "цели", "целей")}</div>
      </div>
      <div class="goals-tools">
        <div class="seg">
          <button type="button" data-act="mode" data-mode="overview">Обзор</button>
          <button type="button" data-act="mode" data-mode="graph" class="${goalsMode === "graph" ? "on" : ""}">Граф</button>
          <button type="button" data-act="mode" data-mode="list" class="${goalsMode === "list" ? "on" : ""}">Список</button>
        </div>
        <button type="button" class="goals-new-btn" data-act="new" title="Новая цель">+<span class="new-txt"> Новая цель</span></button>
      </div>
    </div>
    ${body}`;
}

function renderGoals(keepScroll = true) {
  // rebuilding the panel replaces its scrollable body with a fresh element, which
  // starts at scrollTop 0 — that read as the screen "jumping to the top" on every
  // click inside it. Carry the scroll position across the rebuild.
  const oldScroller = keepScroll && goalsPanel.querySelector(".rt-scroll, .an-body, .agenda-body, .goals-list");
  const scrollTop = oldScroller ? oldScroller.scrollTop : 0;

  if (goalsSection!=="canvas") Board.leave();
  if (goalsSection==="canvas" && Board.active()) {
    Board.refresh();
    updateNavRail();
    return;
  }
  goalsPanel.innerHTML = Planner.page(goalsSection) ?? (
    goalsSection === "plan" ? agendaMainHtml() : goalsSection === "study" ? studyMainHtml() : goalsSection === "day" ? dayMainHtml() : goalsSection === "settings" ? settingsPageHtml() : goalsMainHtml());
  if (goalsSection === "study") studyFit();
  addSectionBar();
  Planner.decorate();
  if(goalsSection==="canvas")Board.mount(goalsPanel.querySelector(".bc"));
  if (goalsSection === "goals" && goalsMode === "graph") Graph.mount(goalsPanel.querySelector(".graph"), lastData);
  else Graph.stop();
  updateNavRail();

  // A new section already starts at zero. Avoid forcing layout just to reset it.
  if (scrollTop) {
    const newScroller = goalsPanel.querySelector(".rt-scroll, .an-body, .agenda-body, .goals-list");
    if (newScroller) newScroller.scrollTop = scrollTop;
  }
}

// the name of the tab you are in, centred and plain, so it is always clear where you are
function addSectionBar() {
  goalsPanel.classList.remove("has-sec-bar");
  const title = goalsPanel.querySelector(".goals-title");
  if (!title) return;
  const sub = goalsPanel.querySelector(".goals-sub");
  const bar = document.createElement("div");
  bar.className = "sec-bar";
  bar.dataset.sec = goalsSection; // each tab has its own colour
  bar.innerHTML = `<div class="sec-name">${escapeHtml(title.textContent)}</div>${sub ? `<div class="sec-sub">${escapeHtml(sub.textContent)}</div>` : ""}`;
  goalsPanel.prepend(bar);
  goalsPanel.classList.add("has-sec-bar");
}

function reminderControl() {
  const r = (lastData.settings && lastData.settings.reminder) || { enabled: false, time: "20:00" };
  return `
    <div class="remind-wrap">
      <button type="button" class="remind-btn${r.enabled ? " on" : ""}" data-act="remind-open" title="Напоминание">
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M5 8a5 5 0 0 1 10 0c0 5 2 6 2 6H3s2-1 2-6"/><path d="M8.5 17a1.6 1.6 0 0 0 3 0"/>
        </svg>
        ${r.enabled ? r.time : "Напоминание"}
      </button>
      <div class="remind-pop">
        <div class="remind-row">
          <span>Напоминать каждый день</span>
          <button type="button" class="switch${r.enabled ? " on" : ""}" data-act="remind-switch" aria-label="Включить напоминание"><i></i></button>
        </div>
        <label class="remind-row">
          <span>Во сколько</span>
          <input type="time" class="remind-time" value="${r.time}" />
        </label>
        <p class="remind-note">Если в этот день по цели ещё не было шага, придёт уведомление Windows с подсказкой, что сделать. Работает, даже когда приложение закрыто.</p>
        <p class="remind-error" hidden>Не получилось включить напоминание в Windows. Попробуй ещё раз.</p>
      </div>
    </div>`;
}

async function applyReminder(enabled) {
  const time = goalsPanel.querySelector(".remind-time").value || "20:00";
  const data = await api.set_reminder(enabled, time);
  lastData = data;
  const wrap = goalsPanel.querySelector(".remind-wrap");
  const wasOpen = wrap.classList.contains("open");
  wrap.outerHTML = reminderControl();
  const fresh = goalsPanel.querySelector(".remind-wrap");
  if (wasOpen) fresh.classList.add("open");
  if (data.reminderError) fresh.querySelector(".remind-error").hidden = false;
}

function autostartControl() {
  const on = !!(lastData.settings && lastData.settings.autostart);
  const fs = !lastData.settings || lastData.settings.autostartFullscreen !== false;
  return `
    <div class="remind-wrap autostart-wrap">
      <button type="button" class="remind-btn${on ? " on" : ""}" data-act="autostart-open" title="Запуск с Windows">
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="10" cy="10" r="7"/><path d="M10 6.3v4l2.6 1.8"/>
        </svg>
        Автозапуск
      </button>
      <div class="remind-pop">
        <div class="remind-row">
          <span>Запускать при входе в Windows</span>
          <button type="button" class="switch${on ? " on" : ""}" data-act="autostart-switch" aria-label="Включить автозапуск"><i></i></button>
        </div>
        <p class="remind-note">Приложение само откроется, когда ты включишь компьютер и войдёшь в Windows.</p>
        <div class="remind-row">
          <span>На весь экран при запуске</span>
          <button type="button" class="switch${fs ? " on" : ""}" data-act="autostart-fs-switch" aria-label="Открывать на весь экран"><i></i></button>
        </div>
        <p class="remind-error" hidden>Не получилось включить автозапуск в Windows. Попробуй ещё раз.</p>
      </div>
    </div>`;
}

async function applyAutostart(enabled) {
  const data = await api.set_autostart(enabled);
  lastData = data;
  const wrap = goalsPanel.querySelector(".autostart-wrap");
  const wasOpen = wrap.classList.contains("open");
  wrap.outerHTML = autostartControl();
  const fresh = goalsPanel.querySelector(".autostart-wrap");
  if (wasOpen) fresh.classList.add("open");
  if (data.autostartError) fresh.querySelector(".remind-error").hidden = false;
}

async function switchGoal(id) {
  if (id !== lastData.activeGoalId) {
    const data = await api.select_goal(id);
    userScrolled = false;
    fillLen = 0;
    render(data, { scrollToCurrent: true });
  }
  closeGoals();
}

goalsPanel.addEventListener("click", async (e) => {
  if (e.target.closest(".goal-grip")) return; // the handle only drags; it must not open the goal
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  const goalEl = el.closest(".tree-goal");
  const goalId = goalEl ? +goalEl.dataset.goal : null;

  if (act === "settings-close") {
    closeSettings();
    return;
  }
  if (act === "camera-switch") {
    setCamera(!cameraOn());
    renderGoals();
    return;
  }
  if (act === "road-theme") {
    setRoadTheme(el.dataset.theme);
    renderGoals();
    return;
  }
  if (act === "settings-tab") {
    settingsTab = el.dataset.tab;
    renderGoals();
    return;
  }
  if (act === "theme-switch") {
    toggleTheme();
    renderGoals();
    return;
  }
  if (act === "remind-open") {
    el.closest(".remind-wrap").classList.toggle("open");
    return;
  }
  if (act === "remind-switch") {
    applyReminder(!el.classList.contains("on"));
    return;
  }
  if (act === "autostart-open") {
    el.closest(".remind-wrap").classList.toggle("open");
    return;
  }
  if (act === "autostart-fs-switch") {
    lastData = await api.set_autostart_fullscreen(!el.classList.contains("on"));
    el.classList.toggle("on");
    return;
  }
  if (act === "autostart-switch") {
    applyAutostart(!el.classList.contains("on"));
    return;
  }
  if (act === "mode") {
    goalsMode = el.dataset.mode;
    renderGoals();
  }
  else if (act === "toggle") {
    e.stopPropagation();
    goalEl.classList.toggle("open");
    if (goalEl.classList.contains("open")) expandedGoals.add(goalId);
    else expandedGoals.delete(goalId);
  } else if (act === "goto") switchGoal(goalId);
  else if (act === "step") {
    await switchGoal(goalId);
    openStepCard(+el.dataset.step);
  } else if (act === "move-up" || act === "move-down") {
    e.stopPropagation();
    lastData = await api.move_goal(goalId, act === "move-up" ? -1 : 1);
    renderGoals();
  } else if (act === "delete") {
    e.stopPropagation();
    const g = lastData.goals.find((x) => x.id === goalId);
    const ok = await confirmDialog({
      title: `Удалить цель «${escapeHtml(upperFirst(g.mainGoal))}»?`,
      text: "Вместе с ней удалятся все её шаги, план и серия дней. Это нельзя отменить.",
      yes: "Удалить",
      no: "Оставить",
    });
    if (!ok) return;
    const wasActive = goalId === lastData.activeGoalId;
    const data = await api.delete_goal(goalId);
    if (wasActive) {
      userScrolled = false;
      fillLen = 0;
    }
    render(data, { scrollToCurrent: wasActive });
    renderGoals();
  } else if (act === "new") {
    const data = await api.create_goal();
    userScrolled = false;
    fillLen = 0;
    render(data);
    closeGoals();
    setTimeout(() => openWizard(data), 250);
  }
});

goalsPanel.addEventListener("change", (e) => {
  if (!e.target.classList.contains("remind-time")) return;
  const r = lastData.settings && lastData.settings.reminder;
  if (r && r.enabled) applyReminder(true);
});

goalsPanel.addEventListener("mousedown", (e) => {
  // a press on the dim space around the settings window closes it
  if (goalsSection === "settings" && e.target === goalsPanel) closeSettings();
  goalsPanel.querySelectorAll(".remind-wrap.open").forEach((wrap) => {
    if (!wrap.contains(e.target)) wrap.classList.remove("open");
  });
});

window.addEventListener("resize", () => {
  if (goalsEl.classList.contains("open") && goalsMode === "graph") Graph.refit();
});

// Esc toggles between the road and "My goals". It runs in the capture phase so it sees
// what was open *before* other Esc handlers (step card, wizard, pickers) close things.
document.addEventListener(
  "keydown",
  (e) => {
    if (e.key !== "Escape" || document.querySelector("dialog.hb[open],dialog.fn-modal[open]")) return;
    const isOpen = (el) => el && el.classList.contains("open");
    if (isOpen(goalsEl)) {
      if (goalsSection === "settings" && !isOpen(confirmEl) && !document.querySelector(".remind-wrap.open")) closeSettings();
      else if (!isOpen(confirmEl) && !document.querySelector(".remind-wrap.open")) closeGoals();
      return;
    }
    if (isOpen(whereMenu)) {
      whereMenu.classList.remove("open");
      return;
    }
    const layerOpen =
      card ||
      wiz ||
      [confirmEl, reviewEl, backEl, iconPicker].some(isOpen) ||
      document.querySelector(".plan-wrap.open");
    if (layerOpen) return;
    const active = document.activeElement;
    if (active && active.matches("input, textarea")) {
      active.blur();
      return;
    }
    openGoals();
  },
  true
);

updateNavRail();


/* ---------- hold the ⠿ handle and drag a goal to a new place in the list ---------- */

let goalDrag = null; // { id, el, pointerId, targetId, before, scroller, y }
let goalDragRaf = 0;

function clearGoalDragMarks() {
  goalsPanel
    .querySelectorAll(".tree-goal.drag-over-top, .tree-goal.drag-over-bottom")
    .forEach((el) => el.classList.remove("drag-over-top", "drag-over-bottom"));
}

function goalDragMark(clientY) {
  clearGoalDragMarks();
  const over = document.elementFromPoint(goalDrag.x, clientY);
  const row = over && over.closest(".tree-goal");
  if (!row || +row.dataset.goal === goalDrag.id) {
    goalDrag.targetId = null;
    return;
  }
  const r = row.getBoundingClientRect();
  goalDrag.targetId = +row.dataset.goal;
  goalDrag.before = clientY < r.top + Math.min(r.height, 56) / 2;
  row.classList.add(goalDrag.before ? "drag-over-top" : "drag-over-bottom");
}

// near the top/bottom edge of the list a held finger keeps scrolling it
function goalDragScroll() {
  goalDragRaf = 0;
  if (!goalDrag || !goalDrag.scroller) return;
  const r = goalDrag.scroller.getBoundingClientRect();
  const edge = 56;
  let dy = 0;
  if (goalDrag.y < r.top + edge) dy = -Math.ceil((r.top + edge - goalDrag.y) / 4);
  else if (goalDrag.y > r.bottom - edge) dy = Math.ceil((goalDrag.y - (r.bottom - edge)) / 4);
  if (dy) {
    goalDrag.scroller.scrollTop += dy;
    goalDragMark(goalDrag.y);
    goalDragRaf = requestAnimationFrame(goalDragScroll);
  }
}

goalsPanel.addEventListener("pointerdown", (e) => {
  const grip = e.target.closest(".goal-grip");
  if (!grip || (e.pointerType === "mouse" && e.button !== 0)) return;
  const el = grip.closest(".tree-goal");
  goalDrag = {
    id: +el.dataset.goal,
    el,
    pointerId: e.pointerId,
    targetId: null,
    before: true,
    scroller: goalsPanel.querySelector(".goals-list"),
    x: e.clientX,
    y: e.clientY,
  };
  el.classList.add("dragging");
  try {
    grip.setPointerCapture(e.pointerId);
  } catch {
    /* the pointer is already gone; the drag simply ends on the next event */
  }
  e.preventDefault();
});

goalsPanel.addEventListener("pointermove", (e) => {
  if (!goalDrag || e.pointerId !== goalDrag.pointerId) return;
  goalDrag.x = e.clientX;
  goalDrag.y = e.clientY;
  goalDragMark(e.clientY);
  if (!goalDragRaf) goalDragRaf = requestAnimationFrame(goalDragScroll);
});

async function endGoalDrag(e, commit) {
  if (!goalDrag || e.pointerId !== goalDrag.pointerId) return;
  const { id, el, targetId, before } = goalDrag;
  goalDrag = null;
  el.classList.remove("dragging");
  clearGoalDragMarks();
  if (!commit || targetId === null) return;
  const ids = lastData.goals.map((g) => g.id).filter((x) => x !== id);
  let at = ids.indexOf(targetId);
  if (at === -1) return;
  if (!before) at += 1;
  ids.splice(at, 0, id);
  lastData = await api.reorder_goals(ids);
  renderGoals();
}
goalsPanel.addEventListener("pointerup", (e) => endGoalDrag(e, true));
goalsPanel.addEventListener("pointercancel", (e) => endGoalDrag(e, false));
