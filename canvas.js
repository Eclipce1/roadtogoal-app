const Board = (() => {
  const M = BoardModel,
    P = Planning,
    { clamp, key, box, overlaps } = M,
    h = (v) => escapeHtml(String(v ?? ""));
  const names = { ...Planner.labels, note: "Заметка" },
    modes = {
      free: "Свободно",
      tree: "Дерево целей",
      projects: "По проектам",
      today: "Сегодня",
      grid: "По сетке",
    };
  const colors = {
    goal: "Фиолетовый",
    project: "Оранжевый",
    task: "Зелёный",
    idea: "Жёлтый",
    rose: "Розовый",
  };
  const defaultFilters = {
    goal: true,
    project: true,
    task: true,
    idea: true,
    note: true,
    done: true,
    archive: false,
    lines: true,
  };
  const base = () => ({
    kind: "canvas",
    id: "main",
    coords: {},
    labels: {},
    anchors: {},
    groups: [],
    links: [],
    notes: [],
    hidden: [],
    fresh: [],
    filters: { ...defaultFilters },
    camera: null,
  });
  const clone = (value) => structuredClone(value);
  const button = (act, txt, id = "", title = txt) =>
    `<button type="button" data-b="${act}" data-id="${h(id)}" title="${h(title)}">${txt}</button>`;
  const options = (obj, value) =>
    Object.entries(obj)
      .map(([v, l]) => `<option value="${h(v)}"${v === value ? " selected" : ""}>${h(l)}</option>`)
      .join("");
  const html = () => `<section class="bc" aria-label="Доска" tabindex="0">
 <div class="bc-world"><div class="bc-regions"></div><svg class="bc-lines" width="1" height="1" overflow="visible"><defs>${["regular", "bright"].map((id) => `<marker id="arrow-${id}" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path fill="${id === "bright" ? "var(--accent)" : "var(--text-2)"}" d="M0 0L10 5 0 10Z"/></marker>`).join("")}</defs><g></g><path class="bc-preview" marker-end="url(#arrow-bright)"/></svg><div class="bc-nodes"></div></div>
 <div class="bc-rect" hidden></div>
 <div class="bc-tools bc-ui">
 ${button("add", "+ Создать")}<select aria-label="Расположение" data-mode>${options(modes, "free")}</select>
 ${button("filters", "Фильтры")}${button("search", "Поиск")}${button("new", "Новые")}${button("today", "Фокус дня")}
 ${button("more", "•••", "", "Упорядочить, отменить или скрыть меню")}</div>
 <div class="bc-choice bc-ui" hidden></div>
 <div class="bc-info bc-ui" hidden></div>
 <div class="bc-zoom bc-ui">${button("minus", "−", "", "Уменьшить")}${button("reset", "100%", "", "Масштаб 100%")}${button("plus", "+", "", "Увеличить")}${button("fit", "Показать всё")}${button("full", "⛶", "", "На весь экран")}</div>
 <canvas class="bc-map bc-ui" width="352" height="216" title="Перейти на мини-карте"></canvas>
 <div class="bc-pop bc-ui" hidden></div><div class="bc-empty" hidden></div>
 </section>`;
  let root,
    world,
    model,
    state,
    rects,
    ids,
    edges,
    regions,
    focus,
    cam,
    selected = new Set(),
    drag,
    space = false,
    mode = "free",
    chain = true,
    hide = false;
  let frame,
    animation,
    observer,
    saveTimer,
    version = 0,
    dirty = false,
    saving = false,
    stamp,
    knownRevision,
    creation,
    undo = [],
    redo = [],
    historyBusy = false;
  const active = () => !!root,
    busy = () => !!(pinch || drag || dirty || saving || historyBusy);
  const $ = (s) => root.querySelector(s);
  const modal = document.createElement("dialog");
  modal.className = "bc-modal";
  document.body.appendChild(modal);
  const groupOf = (id) => state.groups.find((g) => g.keys.includes(id));
  const current = () => selected.values().next().value;
  const allIds = () => [...model.data.keys()];
  function error(e) {
    alert(
      /[А-Яа-я]/.test(e?.message)
        ? e.message
        : "Не удалось сохранить изменения доски. Проверьте доступ к данным.",
    );
  }
  function save(delay = 0) {
    dirty = true;
    version++;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, delay);
  }
  async function flush() {
    clearTimeout(saveTimer);
    if (!dirty || saving) return;
    // A previous wheel event must never persist an unfinished drag.
    if (drag?.before) {
      saveTimer = setTimeout(flush, 100);
      return;
    }
    saving = true;
    const v = version;
    try {
      const result = await P.commit("save", clone(state));
      knownRevision = result.revision;
      stamp = result.planner["canvas-main"].updatedAt;
      state.changes = result.planner["canvas-main"].changes;
      if (v === version) dirty = false;
    } catch (e) {
      error(e);
    } finally {
      saving = false;
      if (dirty && v !== version) save(0);
    }
  }
  function mount(el) {
    knownRevision = lastData.revision;
    root = el;
    world = $(".bc-world");
    const stored = lastData.planner["canvas-main"];
    if (!state || !busy()) {
      state = { ...base(), ...clone(stored || {}) };
      stamp = stored?.updatedAt;
      undo = [];
      redo = [];
    }
    cam = clone(state.camera) || { x: 0, y: 0, k: 1 };
    selected.clear();
    focus = null;
    mode = "free";
    space = false;
    refresh();
    if (!state.camera) {
      if (ids.length || regions.length) fit(ids, false);
      else keepCamera();
    }
    observer = new ResizeObserver(() => {
      if (root) {
        if (focus) focusFit(false);
        schedule();
      }
    });
    observer.observe(root);
    root.addEventListener("touchstart", beginPinch, { passive: false });
    root.addEventListener("touchmove", movePinch, { passive: false });
    root.addEventListener("touchend", endPinch);
    root.addEventListener("touchcancel", endPinch);
    root.addEventListener("pointerdown", down);
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerup", up);
    root.addEventListener("pointercancel", cancel);
    root.addEventListener("dblclick", double);
    root.addEventListener("contextmenu", context);
    root.addEventListener("click", dispatch);
    root.addEventListener("change", (e) => {
      if (e.target.matches("[data-mode]")) setMode(e.target.value);
    });
    root.addEventListener("wheel", wheel, { passive: false });
  }
  function leave() {
    if (!root) return;
    endPinch();
    cancel();
    flush();
    cancelAnimationFrame(frame);
    frame = null;
    stopAnimation();
    observer?.disconnect();
    painted.clear();
    root = null;
    undo = [];
    redo = [];
    focus = null;
    creation = null;
    document.body.classList.remove("board-full");
  }
  // Extra space around the members belongs to the frame, never to a card.
  function frameBounds(group, members, folded = false) {
    const r = box(members.map((k) => state.coords[k]));
    return {
      x: r.x - 22,
      y: r.y - 54,
      w: r.w + 44 + (group.extraW || 0),
      h: folded ? 42 : r.h + 76 + (group.extraH || 0),
    };
  }
  function updateFrames() {
    for (const [i, region] of regions.entries()) {
      const group = state.groups.find((g) => g.id === region.id);
      Object.assign(region, frameBounds(group, region.members, region.folded));
      $(".bc-regions").children[i].style.cssText = geometry(region);
    }
  }
  function allocate() {
    const missing = allIds().filter((k) => !state.coords[k]);
    if (!missing.length) return;
    const existing = Object.values(state.coords);
    for (const group of state.groups) {
      const members = group.keys.filter((k) => state.coords[k]);
      if (members.length) existing.push(frameBounds(group, members));
    }
    if (!existing.length && !creation) {
      Object.assign(state.coords, M.layout(model, missing, missing.length > 18 ? "grid" : "tree", {}));
      if (state.camera) state.fresh.push(...missing);
    } else {
      const area = box(existing);
      const cols = Math.ceil(Math.sqrt(missing.length));
      missing.forEach((k, i) => {
        const r = {
          ...M.size,
          x: area.x + area.w + 85 + (i % cols) * 310,
          y: area.y + Math.floor(i / cols) * 206,
        };
        if (creation?.key === k) {
          Object.assign(r, creation.pt);
          while (
            existing.some((x) => overlaps({ ...r, x: r.x - 18, y: r.y - 18, w: r.w + 36, h: r.h + 36 }, x))
          )
            r.x += 280;
          selected = new Set([k]);
        } else state.fresh.push(k);
        state.coords[k] = r;
        existing.push(r);
      });
    }
    save();
  }
  function refresh() {
    if (!root) return;
    const stored = lastData.planner["canvas-main"];
    // A restore or an incoming sync invalidates day snapshots held for undo.
    const externalChange = !busy() && knownRevision !== lastData.revision;
    if (externalChange) {
      knownRevision = lastData.revision;
      undo = [];
      redo = [];
    }
    if (externalChange || (!busy() && stored?.updatedAt !== stamp)) {
      state = { ...base(), ...clone(stored || {}) };
      stamp = stored?.updatedAt;
      undo = [];
      redo = [];
    }
    model = M.model([...Planner.all(), ...state.notes], state, todayISO());
    allocate();
    if (focus && focus.id !== "today" && (!model.get(focus.id) || state.hidden.includes(focus.id)))
      exitFocus(false);
    arrange();
  }
  function arrange() {
    const exclude = new Set(state.hidden);
    let scope = mode === "today" ? model.related("today", true) : null;
    if (focus) focus.keys = model.related(focus.id, chain);
    const available = allIds().filter((k) => {
      const x = model.get(k),
        f = state.filters;
      if (exclude.has(k)) return false;
      if (focus?.keys.has(k)) return true;
      if ((focus && hide) || (scope && !scope.has(k))) return false;
      return (
        f[x.kind] &&
        (f.done || (!x.done && x.status !== "done")) &&
        (f.archive || (!x.archived && x.status !== "archive"))
      );
    });
    const grouped = new Set();
    regions = [];
    if (mode === "free") {
      const pool = new Set(available);
      for (const g of state.groups) {
        const members = g.keys.filter((k) => pool.has(k));
        if (!members.length) continue;
        const folded = g.folded && !members.some((k) => focus?.keys.has(k));
        if (folded) members.forEach((k) => grouped.add(k));
        regions.push({ ...g, members, folded, ...frameBounds(g, members, folded) });
      }
    }
    ids = available.filter((k) => !grouped.has(k));
    rects = mode === "free" ? state.coords : M.layout(model, ids, mode, state.coords);
    const visible = new Set(ids);
    edges = [...model.edges.values()].filter((e) => visible.has(e.a) && visible.has(e.b));
    for (const k of selected) if (!visible.has(k)) selected.delete(k);
    $(".bc-nodes").replaceChildren();
    $(".bc-regions").innerHTML = regions
      .map(
        (g) =>
          `<div data-region="${h(g.id)}" class="bc-region ${focus && !g.keys.some((k) => focus.keys.has(k)) ? "dim" : ""}" style="${geometry(g)}"><header>${button("fold", g.folded ? "▸" : "▾", g.id, "Свернуть или раскрыть")}<strong>${h(g.text)}</strong>${button("groupEdit", "•••", g.id, "Изменить область")}</header>${g.folded ? "" : '<i class="bc-frame-grip" title="Изменить размер области"></i>'}</div>`,
      )
      .join("");
    const news = state.fresh.filter((k) => model.get(k));
    $('[data-b="new"]').textContent = news.length ? `Новые · ${news.length}` : "Новые";
    $('[data-b="new"]').hidden = !news.length;
    $("[data-mode]").value = mode;
    $(".bc-empty").hidden = !!(ids.length || regions.length);
    $(".bc-empty").textContent =
      focus?.id === "today" || mode === "today"
        ? "На сегодня нет видимых задач"
        : model.data.size
          ? "Нет видимых карточек. Проверьте фильтры."
          : "Дважды нажмите на фон, чтобы создать карточку";
    selectionUI();
    schedule();
  }
  function geometry(r) {
    return `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
  }
  function bounds(keys) {
    const cards = keys.map((k) => rects[k]).filter(Boolean);
    return box(keys === ids ? cards.concat(regions) : cards);
  }
  function target(keys) {
    const r = bounds(keys);
    const side = focus && window.innerWidth > 960 ? 272 : 0,
      top = Math.max(90, $(".bc-tools").offsetHeight + 20),
      bottom = focus && !side ? Math.max(226, $(".bc-info").offsetHeight + 78) : 96;
    const width = root.clientWidth - side,
      height = root.clientHeight - top - bottom;
    const k = clamp(Math.min((width - 66) / r.w, (height - 28) / r.h), 0.1, 1.3);
    return { x: width / 2 - (r.x + r.w / 2) * k, y: top + height / 2 - (r.y + r.h / 2) * k, k };
  }
  function keepCamera(delay = 0) {
    if (mode === "free" && !focus) {
      state.camera = { ...cam };
      save(delay);
    }
  }
  function stopAnimation() {
    cancelAnimationFrame(animation);
    animation = null;
  }
  function fly(to, smooth = true) {
    stopAnimation();
    const start = performance.now(),
      from = { ...cam };
    function tick(now) {
      const n =
        smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches
          ? clamp((now - start) / 300, 0, 1)
          : 1;
      for (const a of ["x", "y", "k"])
        cam[a] = n === 1 ? to[a] : from[a] + (to[a] - from[a]) * (1 - (1 - n) ** 3);
      schedule();
      if (n < 1) animation = requestAnimationFrame(tick);
      else {
        animation = null;
        keepCamera();
      }
    }
    tick(start);
  }
  function fit(keys, smooth = true) {
    if (keys.length || regions.length) fly(target(keys), smooth);
  }
  function toWorld(p) {
    return { x: (p.x - cam.x) / cam.k, y: (p.y - cam.y) / cam.k };
  }
  function point(e) {
    const r = root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function center() {
    return { x: root.clientWidth / 2, y: root.clientHeight / 2 };
  }
  function zoom(value, p = center()) {
    stopAnimation();
    const origin = toWorld(p),
      k = clamp(value, 0.1, 3);
    cam = { x: p.x - origin.x * k, y: p.y - origin.y * k, k };
    keepCamera(180);
    schedule();
  }
  function wheel(e) {
    if (e.target.closest(".bc-info,.bc-pop,.bc-tools")) return;
    e.preventDefault();
    if (!drag && !pinch) zoom(cam.k * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.035 : 0.0015)), point(e));
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function card(x) {
    const type = x.kind,
      k = key(x),
      t = type === "task";
    const tag = type === "note" && Object.hasOwn(colors, x.color) ? x.color : type;
    const btn = t ? button("toggle", x.done ? "✓" : "", k, x.done ? "Отменить выполнение" : "Выполнить") : "";
    let extra = "",
      foot = "";
    if (t) {
      const checks = x.checks || [];
      extra = checks.map((c) => (c.done ? "✓ " : "○ ") + c.text).join(" · ") || x.description;
      foot = [
        model.isBlocked(x) && !x.done ? "Заблокирована" : x.doing ? "В процессе" : "",
        Planner.priority[x.priority || "medium"],
        x.day ? fmtDate(x.day) : "Без даты",
        x.time,
        checks.length ? `${checks.filter((c) => c.done).length}/${checks.length}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    } else if (type === "goal" || type === "project") {
      const tasks = model.ownTasks(k),
        p = P.progress(x.steps, tasks);
      const done = tasks.filter((v) => v.done).length;
      extra =
        type === "goal"
          ? x.description || x.motive
          : `${Planner.states[x.status] || "В работе"} · ${done} готово · ${tasks.length - done} осталось`;
      foot = `<progress max="100" value="${p.percent}"></progress> ${p.percent}% ${x.deadline ? " · " + h(fmtDate(x.deadline)) : ""}`;
    } else if (type === "idea") {
      extra = x.description;
      foot = h(x.tags);
    }
    return `<article data-card="${h(k)}" data-tone="${tag}" class="bc-card ${x.done ? "finished" : ""}" style="${geometry(rects[k])}"><header>${btn}${type === "note" ? "Заметка" : Planner.labels[type]}${t && x.deadline ? `<span>до ${h(fmtDate(x.deadline))}</span>` : ""}</header><strong>${h(x.text)}</strong><p>${h(extra)}</p><footer>${t ? h(foot) : foot}</footer>${["left", "right", "top", "bottom"].map((side) => `<i class="bc-port ${side}" data-side="${side}" title="Потяните к другой карточке"></i>`).join("")}<i class="bc-grip" title="Изменить размер"></i></article>`;
  }

  let mapView,
    painted = new Map();
  // Prefer the facing sides so moving a card across the board re-routes the line.
  const normals = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
  function curve(a, b, from, to) {
    const dx = b.x + b.w / 2 - a.x - a.w / 2,
      dy = b.y + b.h / 2 - a.y - a.h / 2;
    const horizontal = Math.abs(dx) - (a.w + b.w) / 2 >= Math.abs(dy) - (a.h + b.h) / 2;
    // A card can cross its neighbour after a drag. Avoid routing through either card.
    if (b.w) {
      const faces = (side, sign) => {
        const [u, v] = normals[side] || [0, 0];
        return sign * (u * dx + v * dy) > (Math.abs(u) * (a.w + b.w) + Math.abs(v) * (a.h + b.h)) / 2;
      };
      if (!faces(from, 1)) from = null;
      if (!faces(to, -1)) to = null;
    }
    const [nx, ny] = normals[from] || (horizontal ? [dx >= 0 ? 1 : -1, 0] : [0, dy >= 0 ? 1 : -1]);
    const [mx, my] =
      normals[to] || (b.w ? (horizontal ? [dx >= 0 ? -1 : 1, 0] : [0, dy >= 0 ? -1 : 1]) : [-nx, -ny]);
    const x = a.x + (a.w * (1 + nx)) / 2,
      y = a.y + (a.h * (1 + ny)) / 2;
    const xx = b.x + (b.w * (1 + mx)) / 2,
      yy = b.y + (b.h * (1 + my)) / 2;
    const bend = Math.max(32, Math.min(360, Math.hypot(xx - x, yy - y) * 0.42));
    return {
      path: `M${x} ${y} C${x + nx * bend} ${y + ny * bend} ${xx + mx * bend} ${yy + my * bend} ${xx} ${yy}`,
      x: (x + xx) / 2 + ((nx + mx) * bend * 3) / 8,
      y: (y + yy) / 2 + ((ny + my) * bend * 3) / 8,
    };
  }
  function linkTarget(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const card = el?.closest("[data-card]");
    if (!card || card.dataset.card === drag.source) return null;
    return { card, id: card.dataset.card, side: el.closest(".bc-port")?.dataset.side };
  }
  function draw() {
    frame = null;
    if (!root) return;
    const { x, y, k } = cam,
      width = root.clientWidth,
      height = root.clientHeight;
    // Read sizes before mutating the world, once per frame.
    const choice = $(".bc-choice");
    const choiceWidth = selected.size ? choice.offsetWidth : 0;
    const choiceTop = selected.size ? $(".bc-tools").offsetHeight + 18 : 0;
    const visible = { x: -x / k - 60, y: -y / k - 60, w: width / k + 120, h: height / k + 120 };
    world.style.transform = `translate(${x}px,${y}px) scale(${k})`;
    root.style.setProperty("--port-scale", clamp(1 / k, 0.75, 2.4));
    const step = 24 * k * (k < 0.32 ? 4 : k < 0.6 ? 2 : 1);
    root.style.backgroundSize = `${step}px ${step}px`;
    root.style.backgroundPosition = `${x}px ${y}px`;
    root.classList.toggle("far", k < 0.52);
    root.classList.toggle("tiny", k < 0.24);
    root.classList.toggle("locked", !!focus || mode !== "free");
    root.classList.toggle("focused", !!focus);
    const reset = $('[data-b="reset"]');
    const percent = Math.round(k * 100) + "%";
    if (reset.textContent !== percent) reset.textContent = percent;
    const layer = $(".bc-nodes");
    if (!layer.firstChild) painted.clear();
    const shown = new Set(),
      highlight = focus?.keys || model.collect(selected, model.near, false);
    for (const id of ids) {
      const r = rects[id];
      if (!overlaps(r, visible)) continue;
      shown.add(id);
      let el = painted.get(id);
      if (!el) {
        layer.insertAdjacentHTML("beforeend", card(model.get(id)));
        el = layer.lastElementChild;
        painted.set(id, el);
      }
      const style = geometry(r);
      if (el.dataset.geometry !== style) {
        el.style.cssText = style;
        el.dataset.geometry = style;
      }
      el.classList.toggle("selected", selected.has(id) || focus?.id === id);
      el.classList.toggle("related", highlight.has(id));
      el.classList.toggle("dim", !!focus && !highlight.has(id));
    }
    for (const [id, el] of painted)
      if (!shown.has(id)) {
        el.remove();
        painted.delete(id);
      }
    const paths = [];
    if (state.filters.lines)
      for (const edge of edges) {
        const { a, b, id, label } = edge,
          u = rects[a],
          v = rects[b];
        if (!shown.has(a) && !shown.has(b) && !overlaps(box([u, v]), visible)) continue;
        const lit = highlight.has(a) && highlight.has(b),
          { path, x, y } = curve(u, v, edge.anchors?.from, edge.anchors?.to);
        paths.push(
          `<g data-edge="${h(id)}" class="${lit ? "lit" : focus ? "dim" : ""} ${edge.visual ? "visual" : ""}"><path class="wire" d="${path}" marker-end="url(#arrow-${lit ? "bright" : "regular"})"/><path class="hit" d="${path}"/>${label && k > 0.4 ? `<text x="${x}" y="${y - 5}" text-anchor="middle">${h(label)}</text>` : ""}</g>`,
        );
      }
    const lines = $(".bc-lines g");
    const content = paths.join("");
    if (lines._last !== content) {
      lines.innerHTML = content;
      lines._last = content;
    }
    if (selected.size) {
      const r = bounds([...selected]);
      const left = clamp(x + (r.x + r.w / 2) * k - choiceWidth / 2, 8, width - choiceWidth - 8);
      choice.style.left = left + "px";
      choice.style.top = clamp(y + r.y * k - 52, choiceTop, height - 108) + "px";
    }
    const canvas = $(".bc-map"),
      ctx = canvas.getContext("2d");
    const view = { x: -cam.x / k, y: -cam.y / k, w: width / k, h: height / k },
      total = box([bounds(ids), view]);
    const scale = Math.min(330 / total.w, 194 / total.h);
    mapView = { scale, x: 176 - (total.x + total.w / 2) * scale, y: 108 - (total.y + total.h / 2) * scale };
    const mx = (z) => mapView.x + z * scale,
      my = (z) => mapView.y + z * scale;
    ctx.clearRect(0, 0, 352, 216);
    for (const id of ids) {
      const r = rects[id];
      ctx.fillStyle = highlight.has(id) ? "#ff922f" : "#808b9d";
      ctx.globalAlpha = focus && !highlight.has(id) ? 0.12 : 0.85;
      ctx.fillRect(mx(r.x), my(r.y), Math.max(3, r.w * scale), Math.max(2, r.h * scale));
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#ff963d";
    ctx.lineWidth = 3;
    ctx.strokeRect(mx(view.x), my(view.y), view.w * scale, view.h * scale);
  }
  function selectionUI() {
    const choice = $(".bc-choice"),
      id = current();
    choice.hidden = !selected.size;
    choice.innerHTML =
      selected.size > 1
        ? `<small>Выбрано ${selected.size}</small>${button("group", "В область")}${button("hide", "Скрыть")}`
        : `${button("focus", "Фокус", id)}${button("edit", "Изменить", id)}${button("options", "•••", id, "Действия")}`;
    const info = $(".bc-info");
    info.hidden = !focus;
    if (!focus) return;
    const x = model.get(focus.id);
    let stats = "";
    if (x && ["goal", "project"].includes(x.kind)) {
      const tasks = model.ownTasks(focus.id),
        progress = P.progress(x.steps, tasks);
      const projects = [...(model.children.get(focus.id) || [])]
        .map(model.get)
        .filter((x) => x.kind === "project");
      const dates = [x, ...tasks, ...projects]
        .filter((o) => !o.done && o.status !== "done" && o.deadline)
        .map((y) => y.deadline)
        .sort();
      const next =
        progress.next?.title ||
        (x.steps?.length && progress.next?.text) ||
        model.recommend(tasks.map(key))?.text ||
        (tasks.some((t) => !t.done) ? "Проверьте заблокированные задачи" : "");
      stats = `<div class="bc-score"><progress max="100" value="${progress.percent}"></progress> ${progress.percent}%</div>
    <p>Осталось задач · ${tasks.filter((t) => !t.done).length}</p><p>Ближайший срок · ${dates.length ? h(fmtDate(dates[0], { day: "numeric", month: "short", year: "numeric" })) : "не указан"}</p>
    <small>Следующий шаг</small><p>${h(next || "Нет незавершённых шагов")}</p>
    ${x.kind === "goal" ? `<small>Зачем</small><p>${h(x.motive || "Мотивация не указана")}</p><small>Проекты</small><div>${projects.map((y) => button("focus", h(y.text), key(y), "Фокус на проекте")).join("") || "Пока нет"}</div>` : ""}`;
    }
    info.scrollTop = 0;
    info.innerHTML = `<header><small>Фокус · ${x ? names[x.kind] : "сегодня"}</small>${button("exit", "×", "", "Вернуться · Esc")}</header><strong>${h(x?.text || "Дела на сегодня")}</strong>
   <div>${button("chain", chain ? "Вся цепочка" : "Прямые связи", "", "Переключить глубину связей")}${button("dim", hide ? "Остальные скрыты" : "Остальные затемнены", "", "Скрыть или затемнить остальные")}</div>
   ${stats}${button("next", "Что делать дальше?")}<div class="bc-suggestion"></div>`;
  }
  function focusFit(smooth = true) {
    fit(
      ids.filter((k) => focus.keys.has(k)),
      smooth,
    );
  }
  function startFocus(id) {
    if (id === "today" && !model.daily.length) {
      Planner.flash("На сегодня нет запланированных задач");
      return;
    }
    if (!focus) focus = { previous: { ...cam }, selection: [...selected] };
    focus.id = id;
    selected.clear();
    arrange();
    focusFit();
  }
  function exitFocus(smooth = true) {
    if (!focus) return;
    const prev = focus;
    focus = null;
    selected = new Set(prev.selection);
    arrange();
    fly(prev.previous, smooth);
  }
  function suggest() {
    const scope = focus ? model.focusCandidates(focus.id, focus.keys) : new Set(ids);
    const item = model.recommend([...scope].filter((k) => !state.hidden.includes(k)));
    const body = item
      ? `<p>${h(item.text)}</p><small>${h(Planner.priority[item.priority || "medium"])} приоритет${item.deadline ? " · срок " + h(fmtDate(item.deadline)) : ""}</small><div>${button("locate", "Показать", key(item))}${button("edit", "Изменить", key(item))}${button("toggle", "Готово", key(item))}</div>`
      : "Нет доступных задач";
    if (focus) {
      $(".bc-suggestion").innerHTML = body;
      const info = $(".bc-info");
      info.scrollTop = info.scrollHeight;
    } else pop(body, center());
  }
  function setMode(name) {
    if (focus) exitFocus(false);
    mode = name;
    selected.clear();
    arrange();
    if (mode === "free" && state.camera) fly(state.camera);
    else fit(ids);
  }
  function go(keys) {
    const valid = keys.filter((k) => model.get(k));
    if (!valid.length) return;
    if (focus && valid.some((k) => !focus.keys.has(k))) exitFocus(false);
    if (valid.some((k) => !ids.includes(k))) {
      mode = "free";
      for (const k of valid) {
        const x = model.get(k);
        state.filters[x.kind] = true;
        if (x.done || x.status === "done") state.filters.done = true;
        if (x.archived || x.status === "archive") state.filters.archive = true;
        const g = groupOf(k);
        if (g) g.folded = false;
      }
      state.hidden = state.hidden.filter((k) => !valid.includes(k));
      save();
    }
    selected = new Set(valid);
    arrange();
    fit(valid);
  }
  // History is session-local. A patch stores only touched days and changed
  // records, so reversing a card edit cannot replace another section's store.
  function push(entry) {
    undo.push(entry);
    if (undo.length > 48) undo.shift();
    redo = [];
  }
  const visual = () => ({
    coords: state.coords,
    notes: state.notes,
    hidden: state.hidden,
    groups: state.groups,
    links: state.links,
    labels: state.labels,
    anchors: state.anchors,
  });
  function change(fn, before = clone(visual())) {
    fn();
    push({ old: before, next: clone(visual()) });
    save();
    refresh();
  }
  function record(before, patch, item) {
    if (!root || historyBusy) return;
    knownRevision = lastData.revision;
    const id = key(item);
    if (creation && !creation.key && creation.kind === item.kind) creation.key = id;
    const days = Object.keys(patch.days);
    const fields = Object.keys(patch.planner).filter(
      (k) => patch.planner[k] !== before.planner[k] && k !== "canvas-main",
    );
    function snapshot(data) {
      const records = Object.fromEntries(fields.map((k) => [k, data.planner[k]]));
      const goal = patch.goal ? data.goals.find((g) => g.id === patch.goal.id) : null;
      return { days: Object.fromEntries(days.map((day) => [day, data.plans[day] || []])), records, goal };
    }
    push({
      data: true,
      old: snapshot(before),
      next: snapshot(lastData),
      id,
      createdGoal: !!patch.goal?.create,
    });
  }
  async function replay(back) {
    const from = back ? undo : redo,
      to = back ? redo : undo;
    if (historyBusy || drag || !from.length) return;
    const entry = from.at(-1),
      value = back ? entry.old : entry.next;
    historyBusy = true;
    try {
      if (entry.data) {
        if (entry.createdGoal && back) {
          const g = entry.next.goal;
          if (!confirm("Отменить создание цели и удалить её из приложения?")) return;
          if (lastData.goals.find((x) => x.id === g.id)?.steps.length)
            throw Error("У цели появились этапы. Удаление отменено.");
          lastData = await api.delete_goal(g.id);
        } else
          await P.commit("replay", (data) => {
            const planner = { ...data.planner },
              now = Date.now();
            for (const [k, v] of Object.entries(value.records)) {
              if (v) planner[k] = { ...v, updatedAt: now };
              else {
                const other = (back ? entry.next : entry.old).records[k];
                planner[k] =
                  other.kind === "task"
                    ? { kind: "task", id: other.id, scheduled: true, cancelled: true, updatedAt: now }
                    : { ...other, deleted: true, updatedAt: now };
              }
            }
            const days = {};
            const before = (back ? entry.next : entry.old).days;
            const restored = new Set(
              Object.values(value.days)
                .flat()
                .map((x) => x.id),
            );
            for (const [d, items] of Object.entries(value.days)) {
              const previous = new Map(before[d].map((x) => [x.id, x]));
              days[d] = items.map((x) => {
                const marker = "task-" + x.id;
                if (planner[marker]?.cancelled)
                  planner[marker] = { kind: "task", id: x.id, scheduled: true, updatedAt: now };
                return JSON.stringify(previous.get(x.id)) === JSON.stringify(x)
                  ? x
                  : {
                      ...x,
                      ...(x.previous ? { generated: x.generated ?? x.updatedAt === x.createdAt } : {}),
                      updatedAt: now,
                    };
              });
              for (const x of before[d]) {
                const marker = "task-" + x.id;
                if (!restored.has(x.id) && !value.records[marker])
                  planner[marker] = {
                    kind: "task",
                    id: x.id,
                    scheduled: true,
                    cancelled: true,
                    updatedAt: now,
                  };
              }
            }
            const patch = { planner, days, revision: data.revision };
            if (value.goal) {
              const g = value.goal,
                existing = data.goals.find((x) => x.id === g.id);
              patch.goal = {
                id: g.id,
                mainGoal: g.mainGoal,
                deadline: g.deadline,
                details: g.details,
                create: !existing,
                updatedAt: existing?.updatedAt,
              };
            }
            return patch;
          });
        render(lastData, { scrollToCurrent: false });
      } else {
        const positions = state.coords;
        Object.assign(state, clone(value));
        state.coords = { ...positions, ...state.coords };
        save();
      }
      knownRevision = lastData.revision;
      to.push(from.pop());
      refresh();
      updateNavRail();
      Planner.flash(back ? "Отменено" : "Повторено");
    } finally {
      historyBusy = false;
    }
  }

  function dismiss() {
    if (root) $(".bc-pop").hidden = true;
  }
  function pop(body, p) {
    const el = $(".bc-pop");
    el.innerHTML = body;
    el.hidden = false;
    el.style.left = clamp(p.x, 6, root.clientWidth - el.offsetWidth - 6) + "px";
    el.style.top = clamp(p.y, 6, root.clientHeight - el.offsetHeight - 6) + "px";
  }
  function locked() {
    if (!focus && mode === "free") return false;
    Planner.flash("Для перемещения и группировки выберите «Свободно» и выйдите из фокуса");
    return true;
  }
  function mapJump(e) {
    const r = $(".bc-map").getBoundingClientRect();
    const x = (((e.clientX - r.left) * 352) / r.width - mapView.x) / mapView.scale;
    const y = (((e.clientY - r.top) * 216) / r.height - mapView.y) / mapView.scale;
    cam.x = center().x - x * cam.k;
    cam.y = center().y - y * cam.k;
    schedule();
  }
  // Two fingers temporarily take ownership of the camera. Roll back any
  // unfinished one-finger drag before measuring the midpoint in world space.
  let pinch = null;
  function fingers(touches) {
    const [a, b] = touches;
    const rect = root.getBoundingClientRect();
    return {
      x: (a.clientX + b.clientX) / 2 - rect.left,
      y: (a.clientY + b.clientY) / 2 - rect.top,
      distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
    };
  }
  function beginPinch(e) {
    if (
      historyBusy ||
      pinch ||
      e.touches.length !== 2 ||
      Array.from(e.touches).some((t) => t.target?.closest(".bc-ui,button"))
    )
      return;
    if (e.cancelable) e.preventDefault();
    stopAnimation();
    // Anchor a pinch at the current pan position, not at the first contact.
    if (drag?.type === "pan") finish();
    else cancel();
    dismiss();
    const p = fingers(e.touches);
    pinch = { anchor: toWorld(p), ratio: cam.k / p.distance };
  }
  function movePinch(e) {
    if (!pinch || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const p = fingers(e.touches);
    const k = clamp(p.distance * pinch.ratio, 0.1, 3);
    cam = { x: p.x - pinch.anchor.x * k, y: p.y - pinch.anchor.y * k, k };
    schedule();
  }
  function endPinch(e) {
    if (!pinch || (e && e.touches.length >= 2)) return;
    pinch = null;
    keepCamera();
  }
  function down(e) {
    if (pinch) return;
    if (e.button === 2 || drag || historyBusy) return;
    if (e.target.closest(".bc-pop")) return;
    dismiss();
    if (e.target.closest("button,select,.bc-info,.bc-tools,.bc-choice,.bc-zoom")) return;
    const p = point(e),
      id = e.target.closest("[data-card]")?.dataset.card,
      region = e.target.closest("[data-region]")?.dataset.region;
    const pan =
      e.button === 1 ||
      space ||
      (e.button === 0 && !e.shiftKey && !id && !region && !e.target.closest("[data-edge]"));
    if (!pan && e.target.closest("[data-edge]")) return;
    e.preventDefault();
    stopAnimation();
    const d = { p, pointer: e.pointerId, id, region, selected: new Set(selected), cam: { ...cam } };
    if (e.target.closest(".bc-map")) {
      d.type = "map";
      mapJump(e);
    } else if (pan) d.type = "pan";
    else if (id && e.target.matches(".bc-port")) {
      d.type = "link";
      d.source = id;
      d.side = e.target.dataset.side;
    } else if (id || region) {
      if (region) {
        const group = state.groups.find((g) => g.id === +region);
        d.members = group.keys.filter((k) => state.coords[k]);
        selected = new Set(d.members);
      } else {
        if (e.shiftKey) {
          if (selected.has(id)) selected.delete(id);
          else selected.add(id);
        } else if (!selected.has(id)) selected = new Set([id]);
        d.members = [...selected];
      }
      d.type = e.target.matches(".bc-frame-grip")
        ? "frame"
        : e.target.matches(".bc-grip")
          ? "resize"
          : "move";
      selectionUI();
      schedule();
    } else {
      d.type = "select";
      if (!e.shiftKey) selected.clear();
      d.keep = new Set(selected);
      selectionUI();
      schedule();
    }
    drag = d;
    if (d.type === "pan") root.classList.add("bc-panning");
    if (!["move", "resize", "frame"].includes(d.type)) root.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const d = drag;
    if (!d || e.pointerId !== d.pointer) return;
    const p = point(e),
      dx = p.x - d.p.x,
      dy = p.y - d.p.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    if (!d.moved) {
      if (["move", "resize", "frame"].includes(d.type)) {
        if (locked()) {
          drag = null;
          return;
        }
        d.before = clone(visual());
        root.setPointerCapture(d.pointer);
      }
      d.moved = true;
    }
    if (d.type === "pan") {
      cam.x = d.cam.x + dx;
      cam.y = d.cam.y + dy;
    }
    if (d.type === "map") mapJump(e);
    if (d.type === "select") {
      const r = { x: Math.min(p.x, d.p.x), y: Math.min(p.y, d.p.y), w: Math.abs(dx), h: Math.abs(dy) };
      const el = $(".bc-rect");
      el.hidden = false;
      el.style.cssText = geometry(r);
      const area = { ...toWorld(r), w: r.w / cam.k, h: r.h / cam.k };
      selected = new Set([...d.keep, ...ids.filter((k) => overlaps(area, rects[k]))]);
    }
    if (d.type === "move") {
      for (const k of d.members) {
        const old = d.before.coords[k],
          r = state.coords[k];
        r.x = old.x + dx / cam.k;
        r.y = old.y + dy / cam.k;
      }
    }
    if (d.type === "resize") {
      const r = state.coords[d.id],
        old = d.before.coords[d.id];
      r.w = clamp(old.w + dx / cam.k, 200, 1200);
      r.h = clamp(old.h + dy / cam.k, 136, 1000);
    }
    if (d.type === "frame") {
      const frame = state.groups.find((g) => g.id === +d.region);
      const old = d.before.groups.find((g) => g.id === frame.id);
      frame.extraW = Math.max(0, (old.extraW || 0) + dx / cam.k);
      frame.extraH = Math.max(0, (old.extraH || 0) + dy / cam.k);
    }
    if (d.before && regions.length) updateFrames();
    if (d.type === "link") {
      const target = linkTarget(e);
      $(".bc-target")?.classList.remove("bc-target");
      target?.card.classList.add("bc-target");
      const end = target ? rects[target.id] : { ...toWorld(p), w: 0, h: 0 };
      const route = curve(rects[d.source], end, d.side, target?.side);
      $(".bc-preview").setAttribute("d", route.path);
    }
    schedule();
  }
  function finish() {
    root.classList.remove("bc-panning");
    if (root.hasPointerCapture(drag.pointer)) root.releasePointerCapture(drag.pointer);
    drag = null;
    $(".bc-rect").hidden = true;
    $(".bc-preview").removeAttribute("d");
    $(".bc-target")?.classList.remove("bc-target");
  }
  function cancel() {
    if (!drag || !root) return;
    if (drag.before) Object.assign(state, drag.before);
    selected = drag.selected;
    cam = drag.cam;
    finish();
    arrange();
  }
  function up(e) {
    const d = drag;
    if (!d || d.pointer !== e.pointerId) return;
    const target = d.type === "link" ? linkTarget(e) : null;
    finish();
    if (d.type === "link") {
      if (target) connect(d.source, target.id, { from: d.side, to: target.side });
    } else if (d.before) change(() => {}, d.before);
    else if (d.type === "pan" || d.type === "map") {
      if (d.type === "pan" && !d.moved && (e.pointerType === "touch" || (!d.id && e.button === 0 && !space))) {
        selected = new Set(d.id ? [d.id] : []);
      }
      if (d.moved || d.type === "map") keepCamera();
    } else if (!d.moved && d.id && !e.shiftKey) selected = new Set([d.id]);
    selectionUI();
    schedule();
  }
  let menuPoint;
  function creationMenu(p) {
    menuPoint = toWorld(p);
    pop(
      Object.entries(names)
        .map(([v, l]) => button("create", l, v))
        .join(""),
      p,
    );
  }
  function context(e) {
    e.preventDefault();
    if (e.target.closest(".bc-ui")) return;
    const id = e.target.closest("[data-card]")?.dataset.card;
    if (id) {
      if (!selected.has(id)) selected = new Set([id]);
      selectionUI();
      schedule();
      cardMenu(id, point(e));
    } else if (e.target.closest("[data-edge]")) edgeEditor(e.target.closest("[data-edge]").dataset.edge);
    else creationMenu(point(e));
  }
  function double(e) {
    if (e.target.closest(".bc-ui,button,.bc-port,.bc-grip,[data-region],[data-edge]")) return;
    const id = e.target.closest("[data-card]")?.dataset.card;
    if (id) edit(id);
    else creationMenu(point(e));
  }
  function cardMenu(id, p) {
    pop(
      button("focus", "Фокус", id) +
        button("edit", "Изменить", id) +
        (selected.size > 1 ? button("group", "Создать область") : "") +
        button("hide", "Скрыть с доски") +
        button("delete", model.get(id).kind === "note" ? "Удалить заметку" : "Удалить из приложения", id),
      p,
    );
  }
  function form(title, body, submit, saveLabel = "Сохранить") {
    modal.innerHTML = `<form><header><strong>${title}</strong><button type="button" data-b="close" aria-label="Закрыть">×</button></header>${body}
  ${submit ? `<footer><button type="submit" class="primary">${saveLabel}</button></footer>` : ""}</form>`;
    const el = modal.firstChild;
    el.onsubmit = async (e) => {
      e.preventDefault();
      if (!submit || el.dataset.pending) return;
      el.dataset.pending = "1";
      try {
        if ((await submit(Object.fromEntries(new FormData(el)), el)) !== false) modal.close();
      } catch (err) {
        error(err);
      } finally {
        delete el.dataset.pending;
      }
    };
    if (!modal.open) modal.showModal();
    modal.querySelector("input,textarea,select")?.focus();
  }
  function edit(id) {
    const x = model.get(id);
    if (!x) return;
    if (x.kind === "note") noteForm(x);
    else Planner.editor({ ...x });
  }
  function noteForm(x) {
    form(
      "Заметка",
      `<label>Текст<textarea name="text" rows="5" required>${h(x?.text)}</textarea></label>
  <label>Цвет<select name="color">${options(colors, x?.color || "idea")}</select></label>`,
      (values) => {
        if (!values.text.trim()) throw Error("Введите текст заметки");
        const item = { kind: "note", id: x?.id || P.id(), ...values };
        if (!x) creation = { key: key(item), pt: menuPoint };
        change(() => {
          if (x) Object.assign(x, values);
          else state.notes.push(item);
        });
        if (!x) {
          creation = null;
          go([key(item)]);
        }
      },
    );
  }
  function groupForm(id) {
    if (locked()) return;
    const g = state.groups.find((y) => y.id === +id);
    if (!g && selected.size < 2) {
      Planner.flash("Удерживайте Shift и выделите рамкой или по одной");
      return;
    }
    form(
      "Область",
      `<label>Название<input name="text" maxlength="80" required value="${h(g?.text)}"></label>${g ? button("ungroup", "Разгруппировать", id) : ""}`,
      ({ text }) => {
        if (!text.trim()) throw Error("Введите название области");
        change(() => {
          if (g) g.text = text;
          else {
            for (const y of state.groups) y.keys = y.keys.filter((k) => !selected.has(k));
            state.groups = state.groups.filter((y) => y.keys.length);
            state.groups.push({ id: P.id(), text, keys: [...selected], folded: false });
          }
        });
      },
    );
  }
  const relations = {
    goal: "Связать с целью",
    project: "Связать с проектом",
    source: "Указать исходную идею",
    requires: "Вторая задача зависит от первой",
  };
  function connect(a, b, anchors) {
    const id = a + ":" + b;
    if (model.edges.has(id)) return edgeEditor(id);
    const x = model.get(a),
      y = model.get(b),
      field = M.relation(x, y);
    form(
      "Новая связь",
      `<p>${h(x.text)} → ${h(y.text)}</p><label>Тип связи<select name="type"><option value="visual">Только линия на доске</option>${field ? `<option value="meaning">${relations[field]}</option>` : ""}</select></label><label>Подпись<input name="label" maxlength="80"></label>`,
      async (v) => {
        if (v.type === "visual") {
          change(() => {
            state.links.push({ a, b, anchors });
            state.labels[id] = v.label;
          });
        } else {
          const reverse = field === "project" && x.kind === "idea";
          const dest = reverse ? x : y,
            src = reverse ? y : x;
          if (field === "requires" && model.collect([b], model.children).has(a))
            throw Error("Такая зависимость создаст цикл");
          if (
            dest[field] &&
            field !== "requires" &&
            dest[field] !== src.id &&
            !confirm("Заменить текущую связь в приложении?")
          )
            return false;
          await Planner.persist({
            ...dest,
            [field]: field === "requires" ? [...new Set([...(dest.requires || []), src.id])] : src.id,
          });
          state.labels[id] = v.label;
          (state.anchors ||= {})[id] = anchors;
          save();
          refresh();
          updateNavRail();
        }
      },
      "Соединить",
    );
  }
  function edgeEditor(id) {
    const edge = model.edges.get(id);
    if (!edge) return;
    form(
      "Связь",
      `<p>${h(model.get(edge.a).text)} → ${h(model.get(edge.b).text)}</p>
  <small>${edge.visual ? "Линия только на доске" : edge.field === "requires" ? "Зависимость задач" : "Связь в приложении"}</small>
  <label>Подпись<input name="label" maxlength="80" value="${h(edge.label)}"></label>${button("unlink", edge.visual ? "Удалить линию" : "Убрать связь в приложении", id)}`,
      (v) => change(() => (state.labels[id] = v.label)),
    );
  }
  async function unlink(id) {
    const edge = model.edges.get(id);
    if (edge.visual)
      change(() => {
        state.links = state.links.filter((l) => l.a !== edge.a || l.b !== edge.b);
        delete state.labels[id];
      });
    else {
      if (!confirm("Убрать связь во всех разделах приложения? Обе записи останутся.")) return;
      const a = model.get(edge.a),
        b = model.get(edge.b),
        f = edge.field;
      const dest = f === "project" && a.kind === "idea" ? a : b;
      await Planner.persist({
        ...dest,
        [f]: f === "requires" ? dest.requires.filter((i) => i !== a.id) : null,
      });
      refresh();
      updateNavRail();
    }
    modal.close();
  }
  function filters() {
    const fields = { ...names, done: "Выполненные", archive: "Архивные", lines: "Линии" };
    const hidden = state.hidden.filter((k) => model.get(k));
    form(
      "Видимость",
      `<div class="bc-fields">${Object.entries(fields)
        .map(
          ([k, l]) =>
            `<label><input type="checkbox" name="${k}" ${state.filters[k] ? "checked" : ""}>${l}</label>`,
        )
        .join("")}</div>
   ${hidden.length ? `<small>Вернуть на доску</small>${hidden.map((k) => `<label><input type="checkbox" name="unhide" value="${k}">${h(model.get(k).text)}</label>`).join("")}` : ""}`,
      (values, el) => {
        for (const k in fields) state.filters[k] = !!values[k];
        const restore = new FormData(el).getAll("unhide");
        state.hidden = state.hidden.filter((k) => !restore.includes(k));
        save();
        arrange();
      },
      "Применить",
    );
  }
  function search() {
    form(
      "Найти на доске",
      '<input type="search" placeholder="Название, текст или тег"><div class="bc-results"></div>',
    );
    const input = modal.querySelector("input");
    input.oninput = () => {
      const q = input.value.toLowerCase().trim();
      const matches = allIds().filter((k) => {
        const x = model.get(k);
        return [x.text, x.description, x.tags, x.motive].join(" ").toLowerCase().includes(q);
      });
      modal.querySelector(".bc-results").innerHTML =
        matches
          .slice(0, 100)
          .map((k) =>
            button(
              "locate",
              `${names[model.get(k).kind]} · ${h(model.get(k).text.slice(0, 90))}`,
              k,
              "Перейти",
            ),
          )
          .join("") || "Ничего не найдено";
    };
    input.oninput();
    input.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        modal.querySelector(".bc-results button")?.click();
      }
    };
  }

  async function remove(id) {
    const x = model.get(id);
    if (
      !confirm(
        x.kind === "goal"
          ? "Удалить цель со всеми этапами из приложения? Это необратимо."
          : x.kind === "note"
            ? "Удалить заметку?"
            : "Переместить запись в корзину приложения?",
      )
    )
      return;
    if (x.kind === "note") change(() => (state.notes = state.notes.filter((n) => n !== x)));
    else if (x.kind === "goal") {
      lastData = await api.delete_goal(x.id);
      undo = [];
      redo = [];
      render(lastData, { scrollToCurrent: false });
      refresh();
    } else {
      await Planner.persist({ ...x, deleted: true });
      refresh();
    }
    updateNavRail();
  }
  async function action(a, id, e) {
    dismiss();
    switch (a) {
      case "add":
        return creationMenu(center());
      case "create": {
        if (focus) exitFocus(false);
        if (mode !== "free") setMode("free");
        if (id === "note") return noteForm();
        creation = { kind: id, pt: menuPoint };
        Planner.editor({ kind: id, ...(id === "task" ? { day: todayISO() } : {}) });
        const editor = document.querySelector(".rt-dialog[open]");
        editor.addEventListener(
          "close",
          () => {
            const created = creation?.key;
            creation = null;
            if (created && active()) go([created]);
          },
          { once: true },
        );
        break;
      }
      case "more":
        return pop(
          button("sort", "Упорядочить по сетке") +
            button("group", "Создать область") +
            button("next", "Что делать дальше?") +
            button("undo", "Отменить · Ctrl Z") +
            button("redo", "Повторить · Ctrl Y") +
            button("help", "Как пользоваться"),
          point(e),
        );
      case "options":
        return cardMenu(id, point(e));
      case "close":
        return modal.close();
      case "group":
        return groupForm();
      case "groupEdit":
        return groupForm(id);
      case "fold":
        return change(() => {
          const g = state.groups.find((g) => g.id === +id);
          g.folded = !g.folded;
        });
      case "ungroup":
        modal.close();
        return change(() => (state.groups = state.groups.filter((g) => g.id !== +id)));
      case "edit":
        return edit(id);
      case "toggle":
        await P.commit("toggle", { kind: "task", id: model.get(id).id });
        refresh();
        updateNavRail();
        return;
      case "hide":
        return change(() => (state.hidden = [...new Set([...state.hidden, ...selected])]));
      case "delete":
        return remove(id);
      case "unlink":
        return unlink(id);
      case "sort":
        return setMode("grid");
      case "undo":
        return replay(true);
      case "redo":
        return replay(false);
      case "today":
        return startFocus("today");
      case "focus":
        return startFocus(id);
      case "chain":
        chain = !chain;
        arrange();
        return focusFit();
      case "dim":
        hide = !hide;
        arrange();
        return focusFit();
      case "exit":
        return exitFocus();
      case "next":
        return suggest();
      case "plus":
        return zoom(cam.k * 1.25);
      case "minus":
        return zoom(cam.k / 1.25);
      case "reset":
        return zoom(1);
      case "fit":
        return fit(ids);
      case "new": {
        go(state.fresh);
        state.fresh = [];
        save();
        arrange();
        return;
      }
      case "filters":
        return filters();
      case "search":
        return search();
      case "locate":
        modal.close();
        return go([id]);
      case "help":
        return form("Управление доской", HELP.canvas.map(([l, t]) => `<p><b>${l}</b> · ${t}</p>`).join(""));
      case "full": {
        const full = document.body.classList.toggle("board-full");
        const btn = document.querySelector(".fs-toggle");
        if (btn) {
          if (full !== btn.classList.contains("on")) btn.click();
        } else if (full) await document.documentElement.requestFullscreen?.().catch(() => {});
        else if (document.fullscreenElement) await document.exitFullscreen();
        return;
      }
    }
  }
  function dispatch(e) {
    const b = e.target.closest("[data-b]");
    if (b) action(b.dataset.b, b.dataset.id, e).catch(error);
    else if (e.target.closest("[data-edge]")) edgeEditor(e.target.closest("[data-edge]").dataset.edge);
  }
  modal.addEventListener("click", dispatch);
  window.addEventListener(
    "keydown",
    (e) => {
      if (!root) return;
      if (modal.open) {
        if (e.key === "Escape") {
          e.stopImmediatePropagation();
          e.preventDefault();
          modal.close();
        } else if (e.ctrlKey) e.stopImmediatePropagation();
        return;
      }
      if (
        document.querySelector("dialog[open],.overlay.open") ||
        e.target.matches("input,textarea,select,[contenteditable]")
      )
        return;
      const skip = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (e.code === "Space") {
        skip();
        space = true;
        root.classList.add("hand");
      } else if (e.key === "Escape") {
        if (drag) {
          skip();
          cancel();
        } else if (!$(".bc-pop").hidden) {
          skip();
          dismiss();
        } else if (focus) {
          skip();
          exitFocus();
        } else if (selected.size) {
          skip();
          selected.clear();
          selectionUI();
          schedule();
        } else if (document.body.classList.contains("board-full")) {
          skip();
          action("full").catch(error);
        }
      } else if (e.ctrlKey && ["KeyZ", "KeyY", "KeyF", "KeyG"].includes(e.code)) {
        skip();
        if (e.code === "KeyF") search();
        else if (e.code === "KeyG") groupForm();
        else replay(e.code === "KeyZ" && !e.shiftKey).catch(error);
      } else if (e.key === "Delete" && selected.size) {
        skip();
        action("hide").catch(error);
      }
    },
    true,
  );
  function release() {
    space = false;
    root?.classList.remove("hand");
  }
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") release();
  });
  window.addEventListener("blur", () => {
    release();
    endPinch();
    cancel();
    if (root) flush();
  });
  function saveBeforeSleep() {
    if (!root) return;
    endPinch();
    cancel();
    flush();
  }
  window.addEventListener("pagehide", saveBeforeSleep);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) saveBeforeSleep();
  });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) document.body.classList.remove("board-full");
  });
  return { html, mount, leave, active, busy, refresh, record };
})();
