const Habits = (() => {
  const S = HabitStats,
    { day, shift, weekday, midnight, duration } = S;
  const modes = {
    manual: "Отметка вручную",
    auto: "Автоматическая серия",
    number: "Количество",
    time: "Длительность",
  };
  const schedules = {
    daily: "Ежедневно",
    days: "По дням недели",
    week: "Раз в неделю",
    dates: "Свой календарь",
  };
  const icons = { check: "Галочка", sun: "Солнце", book: "Книга", star: "Звезда", pulse: "Пульс" };
  const paths = {
    check: "M4 12l5 5L20 6",
    book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
    star: "M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z",
    pulse: "M2 12h5l3-9 4 18 3-9h5",
    sun: "M12 7a5 5 0 1 0 .1 0M12 2v2m0 16v2M2 12h2m16 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  };
  const e = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const select = (key, obj, value) =>
    '<select name="' +
    key +
    '">' +
    Object.entries(obj)
      .map(
        ([k, v]) =>
          '<option value="' + e(k) + '" ' + (k == value ? "selected" : "") + ">" + e(v) + "</option>",
      )
      .join("") +
    "</select>";
  const field = (name, label, value = "", type = "text", extra = "") =>
    `<label>${label}<input type="${type}" name="${name}" value="${e(value)}" ${extra}></label>`;
  const button = (act, label, id = "", cls = "") =>
    `<button type="button" class="${cls}" data-hb="${act}" data-key="${e(id)}">${label}</button>`;
  const dateTime = (t) => day(t) + "T" + new Date(t).toTimeString().slice(0, 5);
  const fmt = (t) => dateTime(t).replace("T", " ");
  const records = (kind) => Planning.records(lastData, kind);
  const list = () => records("habit");
  const get = (id) => list().find((x) => x.id === id);
  const entries = (h) =>
    records("habitLog")
      .filter((r) => r.owner === h.id && !r.deleted)
      .sort((a, b) => b.start - a.start);
  // Two offline clients can restart the same series. Keep both events but
  // never count overlapping time twice or leave two running counters.
  const runs = (h) => {
    const sorted = entries(h).filter((r) => r.mode === "auto");
    return sorted.map((r, i) =>
      i && (!r.end || r.end > sorted[i - 1].start) ? { ...r, end: sorted[i - 1].start } : r,
    );
  };
  const open = (h) => runs(h).find((r) => !r.end);
  const marks = (h) =>
    Object.fromEntries(
      entries(h)
        .filter((r) => r.mode === h.mode && r.unit === h.unit)
        .map((r) => [r.date, r.value]),
    );
  const unit = (h) => (h.mode === "time" ? "мин" : h.mode === "number" ? h.unit : "раз");
  const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  let selected = "",
    tab = "active",
    period = 30,
    month = "",
    saving = false;
  const dialog = document.createElement("dialog");
  dialog.className = "rt rt-dialog hb";
  document.body.append(dialog);
  const icon = (h) =>
    `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="${/^#[\da-f]{6}$/i.test(h.color) ? h.color : "#ff9133"}" stroke-linejoin="round" stroke-width="1.8"><path d="${paths[h.icon] || paths.check}"/></svg>`;
  function modal(title, body, save) {
    dialog.innerHTML = `<form><h2>${title}</h2>${body}<p role="alert"></p><footer>${button("cancel", "Отмена")}<button class="primary">Сохранить</button></footer></form>`;
    dialog.querySelector("form").onsubmit = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      guard(() => save(Object.fromEntries(new FormData(ev.target)), ev.target));
    };
    dialog.showModal();
  }
  async function guard(fn) {
    if (saving) return;
    saving = true;
    try {
      await fn();
    } catch (err) {
      const msg = /[а-я]/i.test(err.message) ? err.message : "Ошибка сохранения";
      if (dialog.open) dialog.querySelector("[role=alert]").textContent = msg;
      else Planner.flash(msg);
    } finally {
      saving = false;
    }
  }
  async function write(...items) {
    await Planning.commit("replay", (data) => {
      const planner = { ...data.planner };
      for (const x of items) {
        const key = x.kind + "-" + x.id,
          old = planner[key];
        if (old && old.updatedAt !== x.updatedAt) throw Error("Запись изменилась. Откройте её заново.");
        planner[key] = { ...x, updatedAt: Math.max(Date.now(), (old?.updatedAt || 0) + 1) };
      }
      return { planner, days: {}, revision: data.revision };
    });
    dialog.close();
    renderGoals(true);
    Planner.flash("Сохранено");
  }
  const run = (h, start) => ({
    kind: "habitLog",
    id: h.id + "-run-" + start,
    owner: h.id,
    start,
    mode: "auto",
  });
  function edit(old) {
    const h = old || {
      start: Date.now(),
      color: "#ff903c",
      amount: 1,
      mode: "manual",
      schedule: "daily",
      stats: true,
    };
    const goals = Object.fromEntries(
      Planner.all()
        .filter((x) => ["project", "goal"].includes(x.kind))
        .map((x) => [x.kind + "-" + x.id, (x.kind === "goal" ? "Цель · " : "Проект · ") + x.text]),
    );
    if (h.link && !goals[h.link]) goals[h.link] = "Связь недоступна";
    const presets = [0, 7, 14, 30, 60, 90, 365];
    modal(
      old ? "Настройки привычки" : "Новая привычка",
      `
 ${field("name", "Название", h.name, "text", 'required maxlength="120"')}
 <label>Отслеживание${select("mode", modes, h.mode)}</label><small class="hg-hint" aria-live="polite"></small>
 ${field("date", "Начало", day(h.start), "date", 'required min="1900-01-01"')}
 <div data-part="auto">${field("clock", "Время начала", dateTime(h.start).slice(11), "time", "required")}<small>После паузы новая серия начинается при возобновлении.</small></div>
 <div data-part="amount">${field("amount", "Цель на день", h.amount, "number", 'min="0.001" step="any" required')}</div>
 <div data-part="number">${field("unit", "Единица измерения", h.unit, "text", 'required maxlength="30"')}</div>
 <div data-part="time">Указывать в ${select("scale", { 1: "минутах", 60: "часах" }, h.scale)}</div>
 <div data-part="schedule"><label>График${select("schedule", schedules, h.schedule)}</label></div>
 <div data-part="days">${weekdays.map((x, i) => `<label class="hb-check"><input type="checkbox" name="days" value="${i}" ${h.days?.includes(i) ? "checked" : ""}>${x}</label>`).join("")}</div>
 <div data-part="week">${field("times", "Сколько дней в неделю", h.times || 3, "number", 'min="1" max="7" required')}</div>
 <div data-part="dates">${field("pick", "Выбрать дату", "", "date")}${button("append", "Добавить дату")}<label>Даты через запятую<textarea name="dates" placeholder="ГГГГ-ММ-ДД">${e(h.dates?.join(", "))}</textarea></label></div>
 <label>Срок${select("term", Object.fromEntries([...presets.map((n) => [n, n ? n + " дн." : "Бессрочно"]), ["other", "Свой срок"]]), presets.includes(h.term || 0) ? h.term || 0 : "other")}</label>
 <div data-part="other">${field("custom", "Дней", h.term || 21, "number", 'min="1" max="365000" required')}</div>
 <details><summary>Описание, оформление и связь с целью</summary>
 <label>Описание<textarea name="description">${e(h.description)}</textarea></label>
 <div class="hb-grid"><label>Значок${select("icon", icons, h.icon)}</label>${field("color", "Цвет", h.color, "color")}</div>
 <label>Связь${select("link", { "": "Без связи", ...goals }, h.link)}</label>
 ${field("direction", "Направление", h.direction)}
 </details>
 <label class="hb-check"><input name="stats" type="checkbox" ${h.stats ? "checked" : ""}>Показывать статистику</label>`,
      async (f, form) => {
        const auto = f.mode === "auto",
          now = Date.now(),
          stamp = f.date + "T" + (f.clock || "00:00");
        const start = old && dateTime(h.start) === stamp ? h.start : +new Date(stamp);
        const next = {
          ...h,
          id: h.id || String(Planning.id()),
          kind: "habit",
          state: h.state || "active",
          name: f.name.trim(),
          description: f.description,
          color: f.color,
          icon: f.icon,
          link: f.link,
          direction: f.direction,
          start,
          mode: f.mode,
          stats: !!f.stats,
          term: +(f.custom || f.term),
          schedule: f.schedule || "daily",
          times: +f.times || 1,
          amount: +f.amount || 1,
          unit: f.unit?.trim() || "",
          scale: +f.scale || 1,
          days: new FormData(form).getAll("days").map(Number),
          dates: [
            ...new Set(
              (f.dates || "")
                .split(",")
                .map((d) => d.trim())
                .filter(Boolean),
            ),
          ].sort(),
        };
        if (!Number.isFinite(start) || day(start) !== f.date || f.date.length !== 10)
          throw Error("Проверьте дату начала");
        if (
          old &&
          start !== h.start &&
          entries(h).some((r) => r.start < start && !(h.mode === "auto" && r.start === h.start && !r.end))
        )
          throw Error("Начало позже одной из записей. Сначала исправьте её в истории.");
        if (!next.name || (f.unit && !next.unit)) throw Error("Заполните обязательные поля");
        if (next.schedule === "days" && !next.days.length) throw Error("Выберите дни недели");
        if (
          next.schedule === "dates" &&
          (!next.dates.length ||
            next.dates.some((d) => !/^\d{4}-\d\d-\d\d$/.test(d) || day(midnight(d)) !== d || d < f.date))
        )
          throw Error("Проверьте даты графика");
        if (!/^#[0-9a-f]{6}$/i.test(next.color)) throw Error("Выберите цвет в формате #ff903c");
        const changes = [],
          active = open(h);
        if (active && !auto) changes.push({ ...active, end: now, deleted: active.start >= now });
        if (auto && next.state === "active") {
          if (!old || h.mode !== "auto") changes.push(run(next, old ? Math.max(now, start) : start));
          else if (active && active.start === h.start && start !== h.start)
            changes.push({ ...active, start });
        }
        await write(next, ...changes);
      },
    );
    const form = dialog.querySelector("form");
    function update() {
      const { mode, schedule, term } = form.elements,
        a = mode.value === "auto";
      form.querySelector(".hg-hint").textContent = HabitGuide.hints[mode.value];
      for (const block of form.querySelectorAll("[data-part]")) {
        const k = block.dataset.part;
        block.hidden = !(k === "other"
          ? term.value === "other"
          : a
            ? k === "auto"
            : k === mode.value ||
              k === "schedule" ||
              k === schedule.value ||
              (k === "amount" && ["number", "time"].includes(mode.value)));
        for (const input of block.querySelectorAll("input,select,textarea")) input.disabled = block.hidden;
      }
    }
    form.onchange = update;
    update();
  }
  function record(h, old) {
    const mode = old?.mode || h.mode,
      scale = mode === "time" ? h.scale : 1;
    const manual = mode === "manual";
    modal(
      modes[mode],
      field(
        "date",
        "Дата",
        old?.date || day(Date.now()),
        "date",
        `required min="${day(h.start)}" max="${day(Date.now())}"`,
      ) +
        (manual
          ? "Отметить выполнение"
          : field(
              "value",
              "Итого за день · " + e(mode === "time" ? (scale === 60 ? "ч" : "мин") : old?.unit || h.unit),
              old ? old.value / scale : "",
              "number",
              'required min="0.001" step="any"',
            )) +
        (old ? '<label class="hb-check"><input type="checkbox" name="remove">Снять отметку</label>' : ""),
      async (f) => {
        if (!S.due(h, f.date) && !old) throw Error("Дата вне графика. Измените график в настройках.");
        const u = old?.unit ?? h.unit,
          id = [h.id, mode, u, f.date].join(":");
        const existed = records("habitLog").find((x) => x.id === id);
        if (existed && !existed.deleted && old?.id !== id)
          throw Error("На эту дату уже есть запись. Измените её в истории.");
        const row = {
          ...existed,
          kind: "habitLog",
          owner: h.id,
          id,
          mode,
          unit: u,
          start: midnight(f.date),
          date: f.date,
          value: manual ? 1 : +f.value * scale,
          deleted: !!f.remove,
        };
        await write(row, ...(old && id !== old.id ? [{ ...old, deleted: true }] : []));
      },
    );
  }
  function eventForm(h, r, action) {
    const starting = !r,
      finish = action === "stop",
      now = Date.now();
    modal(
      starting ? "Начало серии" : finish ? "Завершить серию" : "Исправить серию",
      field("start", "Начало", dateTime(r?.start ?? now), "datetime-local", "required") +
        (finish || r?.end
          ? field("end", "Фактическое завершение", dateTime(r.end || now), "datetime-local", "required") +
            field("reason", "Причина", r.reason) +
            `<label>Комментарий<textarea name="comment">${e(r.comment)}</textarea></label>` +
            (finish
              ? '<label class="hb-check"><input type="checkbox" name="again">Начать новую серию с этого момента</label>'
              : '<label class="hb-check"><input type="checkbox" name="undo">Отменить завершение</label>')
          : ""),
      async (f) => {
        const time = (s, old) => (old && dateTime(old) === s ? old : +new Date(s));
        const start = time(f.start, r?.start),
          end = f.end && !f.undo ? time(f.end, r?.end) : null;
        if (
          !Number.isFinite(start) ||
          Number.isNaN(end) ||
          start > now ||
          end > now ||
          (end && end < start) ||
          start < midnight(day(h.start))
        )
          throw Error("Проверьте начало и конец серии");
        if (!end && (h.state !== "active" || h.mode !== "auto"))
          throw Error("Сначала верните автоматический режим и возобновите привычку");
        const others = runs(h).filter((x) => x.id !== r?.id),
          changes = [];
        for (const x of others) {
          if (f.undo && x.start === r.end && !x.end) {
            changes.push({ ...x, deleted: true });
            continue;
          }
          if (start < (x.end ?? Infinity) && (f.again || !end || end > x.start))
            throw Error("Серии не должны пересекаться");
        }
        if (!r && records("habitLog").some((x) => x.id === run(h, start).id))
          throw Error("Это время уже использовано. Уточните начало.");
        const next = {
          ...(r || run(h, start)),
          start,
          end,
          reason: f.reason || "",
          comment: f.comment || "",
        };
        if (f.again) {
          if (start === end) throw Error("Укажите более позднее завершение");
          const previous = records("habitLog").find((x) => x.id === run(h, end).id);
          changes.push({ ...previous, ...run(h, end), end: null, deleted: false });
        }
        await write(next, ...changes);
      },
    );
  }
  function summary(h) {
    const now = Date.now(),
      a = open(h);
    if (h.state !== "active")
      return { pause: "На паузе", archive: "В архиве", deleted: "В корзине" }[h.state];
    if (h.start > now) return "С " + fmt(h.start);
    if (h.mode === "auto") return a ? duration(Math.max(0, now - a.start)) : "Серия завершена";
    const v = marks(h)[day(now)] || 0;
    if (!S.due(h, day(now))) return "Сегодня выходной";
    return h.mode === "manual"
      ? v
        ? "Выполнено"
        : "Сегодня"
      : `${+(v / h.scale).toFixed(3)} / ${h.amount} ${e(h.scale === 60 ? "ч" : unit(h))}`;
  }
  function quick(h) {
    if (h.state !== "active" || h.start > Date.now()) return "";
    if (h.mode !== "auto" && !S.due(h, day(Date.now()))) return "";
    if (h.mode === "auto")
      return open(h) ? button("stop", "Завершить", h.id) : button("start", "Начать", h.id);
    return button(
      "mark",
      h.mode === "manual" ? (marks(h)[day(Date.now())] ? "Снять" : "Готово") : "Записать",
      h.id,
      "primary",
    );
  }
  const row = (h) =>
    `<div class="hb-row">${icon(h)}<button data-hb="view" data-key="${e(h.id)}">${e(h.name)}<small data-counter="${e(h.id)}">${summary(h)}</small></button>${quick(h)}</div>`;
  function today() {
    const items = list().filter(
      (h) =>
        h.state === "active" && h.start <= Date.now() && (h.mode === "auto" || S.due(h, day(Date.now()))),
    );
    return items.length ? "<h2>Привычки</h2>" + items.map(row).join("") : "";
  }
  function stats(h) {
    const now = Date.now(),
      today = day(now),
      from = shift(today, 1 - period),
      auto = h.mode === "auto",
      rs = runs(h),
      values = marks(h);
    const data = auto
      ? S.auto(rs, now, Math.max(h.start, midnight(from)), now)
      : S.days({ ...h, amount: h.amount * h.scale }, values, now, from, today);
    const weekly = h.schedule === "week",
      display = (n) => (auto ? duration(n) : n + (weekly ? " нед." : " дн."));
    const total = auto ? duration(data.total) : +data.total.toFixed(3) + " " + e(unit(h));
    const elapsed = auto ? data.current / 86400000 : data.completed;
    const first = (month || today.slice(0, 7)) + "-01";
    let cells = weekdays.map((x) => "<small>" + x + "</small>").join("") + "<i></i>".repeat(weekday(first));
    for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = shift(d, 1)) {
      const a = midnight(d),
        b = midnight(shift(d, 1)),
        v = auto ? S.auto(rs, now, a, b).percent : values[d] ? (100 * values[d]) / (h.amount * h.scale) : 0;
      const cls = v >= 100 ? "full" : v > 0 ? "some" : !auto && !S.due(h, d) ? "off" : "";
      cells += `<span class="${cls}" title="${e(auto ? (v || 0) + "%" : values[d] || 0)}">${+d.slice(8)}</span>`;
    }
    return `<h2>Статистика · ${modes[h.mode]}</h2><div class="rt-tabs">${[7, 30, 90, 365].map((n) => button("period", n + " дн.", n, n === period ? "primary" : "")).join("")}</div>
 <p>${auto ? "Активное время" : "Выполнение плана"} за период · <b>${data.percent === null ? "—" : data.percent + "%"}</b></p>
 <div class="hb-metrics"><div>Серия<b>${display(data.current)}</b></div><div>Рекорд<b>${display(data.best)}</b></div><div>Всего<b>${total}</b></div></div>
 ${h.term ? `<p>${auto ? "Текущая серия" : "Дней выполнения"} · ${Math.floor(elapsed)} из ${h.term} дн. ${elapsed >= h.term ? " · Срок достигнут" : ""}</p><progress max="${h.term}" value="${elapsed}"></progress>` : ""}
 <div class="hb-month">${button("prev", "←")}${new Date(midnight(first)).toLocaleDateString("ru", { month: "long", year: "numeric" })}${button("next", "→")}</div>
 <div class="hb-calendar">${cells}</div><small>Оранжевый — полностью, светлая заливка — частично.</small>`;
  }
  function page() {
    const h = get(selected);
    if (!h)
      return `<header class="hg-head"><div><h1>Привычки</h1>${HabitGuide.link}</div>${button("new", "+ Привычка", "", "primary")}</header>${HabitGuide.invite()}
 <div class="rt-tabs">${Object.entries({
   active: "Активные",
   pause: "Пауза",
   archive: "Архив",
   deleted: "Корзина",
 })
   .map(([k, v]) => button("tab", v, k, tab === k ? "primary" : ""))
   .join("")}</div>
 ${
   list()
     .filter((x) => x.state === tab)
     .map(row)
     .join("") || "<p>Здесь пока нет привычек.</p>"
 }`;
    const linked = h.link && Planner.all().find((x) => x.kind + "-" + x.id === h.link);
    return `<div class="hg-top">${button("back", "← Привычки")}${HabitGuide.link}</div><div class="hb-detail">
 <header>${icon(h)}<h1>${e(h.name)}</h1>${quick(h)}</header>
 <p>${e(h.description)}</p><small>${e([linked?.text, h.direction, modes[h.mode], h.mode !== "auto" && schedules[h.schedule], h.term ? h.term + " дн." : "Бессрочно"].filter(Boolean).join(" · "))}</small>
 <h2 data-counter="${e(h.id)}">${summary(h)}</h2>
 ${h.mode === "auto" ? "<small>Время считается по вашим записям. Приложение не определяет события самостоятельно.</small>" : h.state === "active" ? button("record", "Запись за другую дату", h.id) : ""}
 <div class="rt-actions">${button("edit", "Настроить")}${button(h.state === "active" ? "pause" : "active", h.state === "active" ? "Пауза" : "Возобновить")}${h.state !== "archive" ? button("archive", "В архив") : ""}${h.state !== "deleted" ? button("deleted", "Удалить", "", "late") : ""}</div>
 ${h.stats ? stats(h) : ""}
 <h2>История</h2>${
   entries(h)
     .map(
       (r) =>
         `<div class="hb-row"><div>${r.mode === "auto" ? fmt(r.start) + " — " + (r.end ? fmt(r.end) : "сейчас") + " · " + duration(Math.max(0, (r.end || Date.now()) - r.start)) : r.date + " · " + e(r.mode === "manual" ? "Выполнено" : +r.value.toFixed(3) + " " + unit(r))}<small>${e([r.reason, r.comment].filter(Boolean).join(" · "))}</small></div>${button("correct", "Изменить", r.id)}</div>`,
     )
     .join("") || "<small>Записей пока нет</small>"
 }</div>`;
  }
  async function act(action, id) {
    const h = get(id) || get(selected),
      now = Date.now();
    switch (action) {
      case "cancel":
        return dialog.close();
      case "append": {
        const { dates, pick } = dialog.querySelector("form").elements;
        if (pick.value) dates.value = [dates.value, pick.value].filter(Boolean).join(", ");
        return;
      }
      case "new":
        return edit();
      case "edit":
        return edit(h);
      case "tab":
        tab = id;
        selected = "";
        break;
      case "back":
        selected = "";
        break;
      case "view":
        selected = id;
        month = "";
        if (goalsSection !== "habits") return openGoals("habits");
        break;
      case "period":
        period = +id;
        break;
      case "prev":
      case "next":
        month = shift((month || day(now).slice(0, 7)) + "-01", action === "prev" ? -1 : 32).slice(0, 7);
        break;
      case "start":
        return eventForm(h);
      case "stop":
        return eventForm(h, open(h), "stop");
      case "correct": {
        const r = entries(h).find((x) => x.id === id);
        return r.mode === "auto" ? eventForm(h, r) : record(h, r);
      }
      case "record":
        return record(h);
      case "mark": {
        const date = day(now),
          key = [h.id, h.mode, h.unit, date].join(":");
        const old = records("habitLog").find((x) => x.id === key);
        if (h.mode !== "manual") return record(h, old?.deleted ? null : old);
        return write({
          ...old,
          kind: "habitLog",
          owner: h.id,
          id: key,
          mode: h.mode,
          unit: "",
          date,
          value: 1,
          start: midnight(date),
          deleted: !!old && !old.deleted,
        });
      }
      case "active":
      case "pause":
      case "archive":
      case "deleted": {
        if (action === "deleted" && !confirm("Переместить привычку и её историю в корзину?")) return;
        const changes = [],
          a = open(h),
          pauses = [...(h.pauses || [])];
        if (h.state === "active" && action !== "active") pauses.push({ from: day(now) });
        if (action === "active" && pauses.length) pauses.at(-1).to = day(now);
        if (a && action !== "active") changes.push({ ...a, end: now, deleted: a.start >= now });
        if (!a && action === "active" && h.mode === "auto") changes.push(run(h, Math.max(h.start, now)));
        tab = action;
        selected = "";
        return write({ ...h, state: action, pauses }, ...changes);
      }
      default:
        return;
    }
    renderGoals(action === "period" || action === "prev" || action === "next");
  }
  document.addEventListener(
    "click",
    (ev) => {
      const el = ev.target.closest("[data-hb]");
      if (el) guard(() => act(el.dataset.hb, el.dataset.key));
      if (ev.target.closest('[data-nav="habits"]')) selected = "";
    },
    true,
  );
  setInterval(() => {
    if (document.hidden) return;
    for (const el of document.querySelectorAll("[data-counter]")) {
      const h = get(el.dataset.counter);
      if (h?.mode === "auto") el.textContent = summary(h);
    }
  }, 10000);
  return { page, today };
})();
