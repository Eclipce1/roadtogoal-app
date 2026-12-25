const Planner = (() => {
  const P = Planning,
    h = (x) => escapeHtml(String(x ?? "")),
    today = todayISO;
  const labels = { task: "Задача", idea: "Идея", goal: "Цель", project: "Проект" };
  const priority = { high: "Высокий", medium: "Средний", low: "Низкий" };
  const states = {
    planned: "Запланирован",
    active: "В работе",
    paused: "Приостановлен",
    done: "Завершён",
    archive: "Архивирован",
  };
  const goalStates = {
    active: "Активная",
    paused: "Приостановлена",
    done: "Достигнута",
    archive: "В архиве",
  };
  const templates = [
    "Видеомонтаж",
    "Англоязычный YouTube",
    "Изучение английского языка",
    "Портфолио",
    "Поиск зарубежных заказчиков",
    "Университет",
  ];
  const colors = { sky: "Оранжевый", green: "Зелёный", amber: "Янтарный", "red-soft": "Красный" };
  const symbols = { "◇": "Ромб", "◯": "Круг", "△": "Треугольник", "□": "Квадрат", "▷": "Видео" };
  const views = {
    inbox: "Входящие",
    today: "Сегодня",
    tomorrow: "Завтра",
    week: "Ближайшие 7 дней",
    future: "Будущие",
    late: "Просроченные",
    none: "Без даты",
    done: "Выполненные",
    all: "Все",
    trash: "Корзина",
  };
  let filter = "today",
    category = "",
    ideaView = "active",
    projectView = "active",
    goalView = "active",
    projectId,
    goalId,
    board = false,
    cal = "month",
    period = "week",
    offset = 0;
  let indexed;
  function index() {
    if (indexed?.data !== lastData) {
      const items = Object.values(lastData.planner || {});
      indexed = {
        data: lastData,
        tasks: P.rows(lastData).map((t) => ({ ...t, kind: "task" })),
        projects: items.filter((x) => x.kind === "project" && !x.deleted),
        folders: items.filter((x) => x.kind === "folder").sort((a, b) => a.text.localeCompare(b.text, "ru")),
        ideas: items.filter((x) => x.kind === "idea" && !x.deleted),
      };
    }
    return indexed;
  }
  const tasks = () => index().tasks.slice();
  const records = (k) => P.records(lastData, k);
  const projects = () => index().projects;
  const ideas = () => index().ideas;
  const goals = () =>
    lastData.goals.map((g) => ({
      ...g.details,
      kind: "goal",
      id: g.id,
      text: g.mainGoal,
      steps: g.steps,
      createdAt: g.createdAt,
      deadline: g.deadline,
      updatedAt: g.updatedAt,
      status: g.details?.status || "active",
    }));
  const by = (list, id) => list.find((x) => x.id === +id);
  const all = () => [...tasks(), ...ideas(), ...projects(), ...goals()];
  const attr = (a, k = "") => `data-rt="${a}" data-key="${h(k)}"`;
  const btn = (a, label, k = "", cls = "", title = "") =>
    `<button type="button" class="${cls}" ${attr(a, k)} title="${h(title)}">${label}</button>`;
  const bar = (n) => `<progress max="100" value="${n}"></progress>`;
  const tabs = (a, entries, selected) =>
    `<div class="rt-tabs">${Object.entries(entries)
      .map(([v, l]) => btn(a, h(l), v, v === selected ? "selected" : ""))
      .join("")}</div>`;
  const opts = (entries, val) =>
    Object.entries(entries)
      .map(
        ([v, l]) => `<option value="${h(v)}" ${String(val ?? "") === v ? "selected" : ""}>${h(l)}</option>`,
      )
      .join("");
  const empty = (text) => `<p class="rt-empty">${text}</p>`;
  const date = (d) => (d ? fmtDate(d, { day: "numeric", month: "short", year: "numeric" }) : "");
  const timeLeft = (d) => {
    if (!d) return "";
    const n = daysBetween(today(), d);
    return n < 0 ? `Срок прошёл ${-n} дн. назад` : n === 0 ? "Срок сегодня" : `Осталось ${n} дн.`;
  };
  const late = (t) => !t.done && ((t.day && t.day < today()) || (t.deadline && t.deadline < today()));
  const quick = (
    kind = "task",
    day = today(),
    extra = "",
  ) => `<form class="rt-quick" data-day="${day}" ${extra}>
<select aria-label="Что добавить" name="kind">${opts(labels, kind)}</select>
<input name="text" required autocomplete="off" placeholder="Введите название" aria-label="Название">
<button class="primary" title="Добавить">Добавить</button>${btn("details", "Детали", "", "quick-more", "Заполнить подробности")}</form>`;
  const top = (title, note = "") =>
    `<header><div><small>${h(note)}</small><h1>${title}</h1></div><div class="rt-actions">${btn("search", "Поиск <kbd>Ctrl K</kbd>")}${btn("new", "+ Создать", { ideas: "idea", goals: "goal", projects: "project" }[goalsSection] || "task", "primary")}</div></header>`;
  const shell = (body) => `<div class="rt-scroll rt"><main>${body}</main></div>`;
  const check = (x, i, c) =>
    `<label class="rt-check"><input type="checkbox" ${attr("check", x.id)} data-kind="${x.kind}" data-index="${i}" ${c.done ? "checked" : ""}>${h(c.text)}</label>`;
  function row(t, kanban = false) {
    const p = by(projects(), t.project),
      g = by(goals(), t.goal || p?.goal);
    const info = [
      t.time,
      folderName(t),
      t.day && t.day !== today() ? date(t.day) : "",
      p?.text,
      g?.text,
      t.tags,
      t.priority === "high" ? "Высокий приоритет" : "",
      t.blocked ? "Заблокирована" : t.doing ? "В процессе" : "",
      t.repeat ? "Повтор" : "",
      t.deadline ? "Срок " + date(t.deadline) : "",
    ]
      .filter(Boolean)
      .map(h)
      .join(" · ");
    return `<div class="rt-row ${t.done ? "finished" : ""}" draggable="true" data-task="${t.id}">
    ${btn("toggle", t.done ? "✓" : "", t.id, "rt-tick", t.done ? "Отменить выполнение" : "Выполнить")}
    <div class="rt-grow">${btn("task", `${h(t.text)}<small class="${late(t) ? "late" : ""}">${info}</small>`, t.id, "rt-title")}
    ${t.checks?.length ? `<details><summary>Подзадачи · ${t.checks.filter((c) => c.done).length}/${t.checks.length}</summary>${t.checks.map((c, i) => check(t, i, c)).join("")}</details>` : ""}
    ${kanban ? `<select aria-label="Статус" data-state="${t.id}">${opts(columns, t.done ? "done" : t.doing ? "doing" : "todo")}</select>` : ""}</div>
    ${!kanban && t.day ? btn("top", t.top ? "★" : "☆", t.id, t.top ? "gold" : "", "Главная задача дня") : ""}
    ${kanban ? "" : btn("move", "↗", t.id, "", "Перенести")}</div>`;
  }
  function list(items, msg = "Здесь пока нет задач") {
    return items.length ? items.map((t) => row(t)).join("") : empty(msg);
  }
  function dueItems() {
    return all()
      .filter((x) => x.deadline && !x.done && !["done", "archive"].includes(x.status))
      .sort((a, b) => a.deadline.localeCompare(b.deadline));
  }
  const dueRow = (x) =>
    btn(x.kind, `${h(x.text)}<small>${date(x.deadline)} · ${timeLeft(x.deadline)}</small>`, x.id, "rt-title");
  const deadlines = (d) =>
    `<div class="rt rt-deadlines">${dueItems()
      .filter((x) => x.deadline === d)
      .map(dueRow)
      .join("")}</div>`;
  const deadlineDates = () => new Set(dueItems().map((x) => x.deadline));
  const linked = (x) =>
    tasks().filter((t) =>
      x.kind === "project" ? t.project === x.id : t.goal === x.id || by(projects(), t.project)?.goal === x.id,
    );
  function summary(x) {
    const score = P.progress(x.steps, linked(x)),
      project = x.kind === "project";
    return `<section class="rt-summary">${btn(project ? "project" : "goal", `${project ? `<span style="color:var(--${Object.hasOwn(colors, x.color) ? x.color : "sky"})">${h(x.icon || "◇")}</span> ` : ""}${h(x.text)}`, x.id, "rt-title")}
 <div class="rt-meter">${bar(score.percent)}<b>${score.percent}%</b></div>
 <small>${h([project ? states[x.status] : goalStates[x.status], x.category, x.term === "short" ? "Краткосрочная" : x.term === "long" ? "Долгосрочная" : "", score.total ? `${score.done} из ${score.total}` : "Нет этапов или задач", timeLeft(x.deadline)].filter(Boolean).join(" · "))}</small>
 ${score.next ? `<p>Далее · ${h(score.next.title || score.next.text)}</p>` : ""}</section>`;
  }
  function home() {
    const d = today(),
      items = tasks(),
      now = items.filter((t) => t.day === d).sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
    const focus = lastData.planner["focus-" + d]?.text || "",
      done = now.filter((t) => t.done).length;
    const main = now.filter((t) => t.top),
      other = now.filter((t) => !t.top),
      past = items.filter((t) => t.day !== d && late(t));
    const active = goals().filter((x) => x.status === "active"),
      study = myItems().shown.filter((x) => x.kind !== "plan");
    return (
      top(
        "Сегодня",
        upperFirst(
          new Date().toLocaleDateString("ru-RU", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          }),
        ),
      ) +
      `<div class="rt-layout"><div><form class="rt-focus" data-focus="${d}"><label>Фокус дня<input name="text" placeholder="Что сегодня важнее всего?" value="${h(focus)}"></label><button>Сохранить</button></form>
 ${lastData.workspace==="start-v1" ? `<div class="start-tip">
 <button type="button" data-start-sync>Новый старт · <span data-sync-state>${Sync.statusText()}</span></button>
 <details ${!tasks().length && !goals().length && !projects().length && !ideas().length ? "open" : ""}><summary>Как начать за минуту</summary>
 <p>Запиши одно конкретное дело в поле ниже. Звёздочкой выдели до трёх главных дел.</p>
 <p>Мысли отправляй в «Идеи». Когда понадобится несколько шагов, создай проект. Вечером отметь сделанное и перенеси остальное.</p></details></div>` :
   LOCAL_MODE && !PREVIEW ? `<div class="start-tip"><a data-open-start href="./index.html?start=1">Открыть «Новый старт» для синхронизации с ПК</a></div>` : ""}
 ${lastData.localCopy ? "<small>Отдельная локальная копия · без связи с основной папкой</small>" : ""}
 <div class="rt-meter">${bar(now.length ? (100 * done) / now.length : 0)}<b>${done} из ${now.length}</b></div>
 ${quick()}<h2>Главное <small>${main.length} / 3</small></h2>${list(main, "Выберите до трёх задач звёздочкой рядом с названием.")}
 <h2>Остальные задачи</h2>${list(other, now.length ? "Других дел на сегодня нет." : "Добавьте задачу выше или выберите дату в календаре.")}
 ${past.length ? `<details open><summary class="late">Просрочено · ${past.length}</summary>${list(past.slice(0, 5))}${past.length > 5 ? btn("late", "Показать все") : ""}</details>` : ""}
 ${Habits.today()}
 ${study.length ? `<h2>Учёба и следующий шаг</h2>${study.map(myItemHtml).join("")}` : ""}
 ${myMsg ? `<small>${h(myMsg)}</small>` : ""}
 ${lastData.mode === "steps" ? `<button data-act="my-checkin">${lastData.checkins.includes(d) ? "✓ День отмечен" : "Отметить день"} · ${streakInfo(lastData.checkins).count} дн.</button>` : ""}
 ${past.some((t) => t.day && t.day < d) ? '<button data-act="my-clear">В корзину все незавершённые дела прошлых дней</button>' : ""}
 </div><aside>${Finance.today()}<h2>Ближайшие сроки</h2>${dueItems().slice(0, 5).map(dueRow).join("") || empty("Сроков пока нет")}
 <h2>Активные цели</h2>${active.map(summary).join("") || empty("Создайте цель для следующего шага")}${btn("greet", "Цитата дня")}</aside></div>`
    );
  }
  function taskPage() {
    const d = today(),
      tom = shiftISO(d, 1),
      end = shiftISO(d, 6);
    const dates = { today: d, tomorrow: tom, week: d, future: shiftISO(end, 1), all: d };
    const items = tasks().filter(
      (t) =>
        ({
          inbox: !t.done && !t.day && !t.project && !t.goal,
          today: t.day === d,
          tomorrow: t.day === tom,
          week: t.day >= d && t.day <= end,
          future: t.day > end && !t.done,
          late: late(t),
          none: !t.day && !t.done,
          done: t.done,
          all: true,
        })[filter],
    );
    return (
      top("Задачи", "Планирование") +
      tabs("filter", views, filter) +
      quick("task", dates[filter] || "") +
      (filter === "trash"
        ? trash("task")
        : list(
            items.sort((a, b) =>
              filter === "done"
                ? (b.completedAt || 0) - (a.completedAt || 0)
                : ((a.day || "") + (a.time || "")).localeCompare((b.day || "") + (b.time || "")),
            ),
          ))
    );
  }
  const trash = (k) =>
    records(k)
      .filter((x) => x.deleted)
      .map(
        (x) => `<div class="rt-row">${h(x.text)}${btn("restore", "Восстановить", x.id, "primary", k)}</div>`,
      )
      .join("") || empty("Корзина пуста");
  const match = (x, q) =>
    [
      x.text,
      x.description,
      x.tags,
      x.category,
      x.motive,
      x.notes,
      x.objective,
      ...(x.steps || []).map((s) => s.title || s.text),
      ...(x.checks || []).map((s) => s.text),
    ]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  function ideaLine(x) {
    return `<div class="rt-row"><div class="rt-grow">${btn("idea", `${x.pin ? "★ " : ""}${h(x.text)}<small>${h([folderName(x), x.category, x.tags, by(projects(), x.project)?.text, new Date(x.createdAt).toLocaleDateString("ru-RU")].filter(Boolean).join(" · "))}</small>`, x.id, "rt-title")}</div>${btn("pin", x.pin ? "Открепить" : "Закрепить", x.id)}</div>`;
  }
  function ideaResults(q = "") {
    return (
      ideas()
        .filter(
          (x) =>
            !!x.archived === (ideaView === "archive") &&
            (!category || x.category === category) &&
            match(x, q),
        )
        .sort((a, b) => Number(!!b.pin) - Number(!!a.pin) || b.createdAt - a.createdAt)
        .map(ideaLine)
        .join("") || empty("Нет подходящих идей")
    );
  }
  function ideaPage() {
    return (
      top("Идеи", "Планирование") +
      tabs("ideas", { active: "Идеи", archive: "Архив", trash: "Корзина" }, ideaView) +
      quick("idea") +
      (ideaView === "trash"
        ? trash("idea")
        : `<div class="rt-actions"><input class="rt-grow" data-find placeholder="Поиск по тексту и тегам"><select aria-label="Категория" data-category>${opts(
            {
              "": "Все категории",
              ...Object.fromEntries(
                ideas()
                  .filter((x) => x.category)
                  .map((x) => [x.category, x.category]),
              ),
            },
            category,
          )}</select></div><section data-results>${ideaResults()}</section>`)
    );
  }

  const columns = { todo: "Нужно сделать", doing: "В процессе", done: "Выполнено" };
  function detail(x) {
    const project = x.kind === "project",
      items = linked(x),
      p = project ? x : by(projects(), x.project);
    const about = [
      x.description,
      x.objective,
      x.motive,
      x.notes,
      x.start ? "Начало · " + date(x.start) : "",
      priority[x.priority],
    ]
      .filter(Boolean)
      .map((s) => `<p>${h(s)}</p>`)
      .join("");
    const steps = project
      ? (x.steps || []).map((s, i) => check(x, i, s)).join("")
      : x.steps.map((s) => btn("step", (s.done ? "✓ " : "○ ") + h(s.title), s.id, "rt-title")).join("");
    return (
      btn("back", "‹ К списку", x.kind) +
      (folderName(x) ? btn("folder", "Папка · " + h(folderName(x)), x.folder) : "") +
      summary(x) +
      `<div class="rt-actions">${btn("edit", "Изменить", x.kind, "primary")}${project ? "" : btn("road", "Дорожка и этапы", x.id)}</div>${about}
 <h2>Этапы</h2>${steps || empty(project ? "Добавьте этапы через «Изменить»" : "Добавьте шаги на дорожке цели")}
 <h2>Задачи</h2>${quick("task", today(), `data-${x.kind}="${x.id}"`)}
 ${project ? tabs("board", { list: "Список", board: "Канбан" }, board ? "board" : "list") : ""}
 ${
   project && board
     ? `<div class="rt-board">${Object.entries(columns)
         .map(
           ([v, l]) =>
             `<section data-dropstate="${v}"><h3>${l}</h3>${
               items
                 .filter((t) => (t.done ? "done" : t.doing ? "doing" : "todo") === v)
                 .map((t) => row(t, true))
                 .join("") || empty("Перетащите задачу")
             }</section>`,
         )
         .join("")}</div>`
     : list(items)
 }
 ${
   project
     ? `<h2>Идеи</h2>${quick("idea", today(), `data-project="${x.id}"`)}${ideas()
         .filter((i) => i.project === x.id || i.id === x.source)
         .map(ideaLine)
         .join("")}
 ${x.goal && by(goals(), x.goal) ? summary(by(goals(), x.goal)) : ""}`
     : `<h2>Проекты</h2>${
         projects()
           .filter((y) => y.goal === x.id)
           .map(summary)
           .join("") || btn("newProject", "+ Связать новый проект", x.id)
       }`
 }`
    );
  }
  function portfolio(project) {
    const items = project ? projects() : goals(),
      x = by(items, project ? projectId : goalId);
    const selected = project ? projectView : goalView;
    const title =
      top(project ? "Проекты" : "Цели", "Цели и проекты") +
      (project
        ? ""
        : `<div class="rt-tabs"><button class="selected" data-act="mode" data-mode="overview">Обзор</button><button data-act="mode" data-mode="list">Список</button><button data-act="mode" data-mode="graph">Граф</button>${btn("wizard", "Мастер цели")}</div>`);
    if (x) return title + detail(x);
    const shown = items.filter((y) =>
      project
        ? selected === "archive"
          ? y.status === "archive"
          : y.status !== "archive"
        : y.status === selected,
    );
    const available = templates.filter(
      (t) => !items.some((y) => y.text.trim().toLowerCase() === t.toLowerCase()),
    );
    return (
      title +
      tabs(
        project ? "projects" : "goals",
        project ? { active: "Проекты", archive: "Архив", trash: "Корзина" } : goalStates,
        selected,
      ) +
      (selected === "trash"
        ? trash("project")
        : quick(project ? "project" : "goal") +
          `<div class="rt-grid">${shown.map(summary).join("") || empty("Здесь пока пусто")}</div>` +
          (project && selected === "active" && available.length
            ? `<h2>Создать из шаблона</h2><div class="rt-tabs">${available.map((t) => btn("template", t, t)).join("")}</div>`
            : ""))
    );
  }
  function progressPage() {
    const d = today(),
      start = period === "week" ? shiftISO(weekStart(d), offset * 7) : shiftMonth(monthStart(d), offset);
    const shift = (n) => (period === "week" ? shiftISO(start, n * 7) : shiftMonth(start, n));
    const completed = tasks().filter((t) => t.done && t.completedDay);
    const count = (a, b) => completed.filter((t) => t.completedDay >= a && t.completedDay < b).length;
    const end = shift(1),
      prev = count(shift(-1), start),
      total = count(start, end);
    const days = Array.from({ length: daysBetween(start, end) }, (_, i) => shiftISO(start, i));
    const numbers = days.map((day) => count(day, shiftISO(day, 1))),
      max = Math.max(1, ...numbers);
    const review = lastData.planner["review-" + period + start];
    const finished = [...goals(), ...projects()].filter((x) => x.finishedAt || x.status === "done");
    const history = [...finished, ...completed].sort(
      (a, b) => (b.finishedAt || b.completedAt) - (a.finishedAt || a.completedAt),
    );
    return (
      top("Прогресс", "Выполненные задачи по фактической дате") +
      `<div class="rt-counts">${[
        ["Сегодня", d],
        ["За неделю", weekStart(d)],
        ["За месяц", monthStart(d)],
      ]
        .map(([l, s]) => `<div><b>${count(s, shiftISO(d, 1))}</b>${l}</div>`)
        .join("")}</div>
 ${tabs("period", { week: "Итоги недели", month: "Итоги месяца" }, period)}
 <div class="rt-actions">${btn("offset", "‹", -1)}${date(start)} — ${date(shiftISO(end, -1))}${offset ? btn("offset", "›", 1) : ""}</div>
 <p>Выполнено ${total} · за предыдущий период ${prev} · разница ${total > prev ? "+" : ""}${total - prev}</p>
 <div class="rt-chart">${days.map((day, i) => `<div title="${date(day)} · ${numbers[i]}"><b>${numbers[i]}</b><i style="height:${(90 * numbers[i]) / max}px"></i>${+day.slice(-2)}</div>`).join("")}</div>
 <small>Числа месяца. Старые отметки без даты выполнения в подсчёт не входят.</small>
 <form data-review="${period + start}"><label>Мои выводы<textarea name="text">${h(review?.text)}</textarea></label><label>Планы на следующий период<textarea name="next">${h(review?.next)}</textarea></label><button class="primary">Сохранить итоги</button></form>
 <div class="rt-grid">${[goals(), projects()].map((a, i) => `<div><h2>${i ? "Завершено проектов" : "Достигнуто целей"} · ${a.filter((x) => x.status === "done" || x.finishedAt).length}</h2>${a.map(summary).join("")}</div>`).join("")}</div>
 <details><summary>История достижений · ${history.length}</summary>${history.map((x) => btn(x.kind, `${new Date(x.finishedAt || x.completedAt).toLocaleString("ru-RU")} · ${h(x.text)}`, x.id, "rt-title")).join("")}</details>`
    );
  }
  const calendarTabs = () =>
    `<div class="rt">${tabs("calendar", { day: "День", week: "Неделя", month: "Месяц" }, cal)}</div>`;
  function calendar() {
    const d = agendaDay || today(),
      len = cal === "week" ? 7 : 1;
    return (
      top("Календарь") +
      calendarTabs() +
      `<div class="rt-actions">${btn("shift", "‹", -len)}${date(d)}${btn("shift", "›", len)}${btn("current", "Сегодня")}${btn("late", "Просроченные")}</div>` +
      Array.from({ length: len }, (_, i) => shiftISO(len === 7 ? weekStart(d) : d, i))
        .map((day) => {
          const a = tasks().filter((t) => t.day === day);
          return `<section class="rt-date" data-dropday="${day}"><div class="rt-actions"><h2>${upperFirst(weekdayLong(day))} · ${date(day)}</h2><small>${a.filter((t) => !t.done).length} в плане</small>${btn("addDay", "+ Задача", day)}</div>
 ${h(agendaMark(day))}${deadlines(day)}${list(a, "Свободно")}</section>`;
        })
        .join("")
    );
  }

  let folderId = null,
    showArchived = false;
  const folders = () => index().folders;
  const folderName = (x) => (x.folder && goalsSection !== "folders" ? by(folders(), x.folder)?.text : "");
  const currentFolder = () =>
    goalsSection === "folders" && goalsEl.classList.contains("open") ? by(folders(), folderId) : null;
  const folderIcon = () => navTree.querySelector("[data-nav=folders] svg").outerHTML;
  let folderSignature;
  function paintFolders(active) {
    const root = document.getElementById("folderLinks");
    const html = folders()
      .filter((f) => !f.archived)
      .map((f) =>
        btn(
          "folder",
          folderIcon() + `<span>${h(f.text)}</span>`,
          f.id,
          active === "folders" && folderId === f.id ? "current" : "",
          f.text,
        ),
      )
      .join("");
    if (folderSignature !== html) {
      root.innerHTML = html;
      folderSignature = html;
    }
    const current = root.querySelector(".current");
    if (current) {
      const section = navTree.querySelector("[data-nav=folders]");
      section.classList.remove("on");
      section.removeAttribute("aria-current");
      current.setAttribute("aria-current", "page");
    }
  }
  function visitFolder(id) {
    if (dialog.open) dialog.close();
    folderId = id ? +id : null;
    showArchived = !!by(folders(), folderId)?.archived;
    openGoals("folders");
    goalsPanel.querySelector(".rt-scroll").scrollTop = 0;
  }
  function folderPage() {
    const f = by(folders(), folderId),
      entries = all();
    if (!f) {
      const visible = folders().filter((y) => !!y.archived === showArchived);
      const counts = new Map();
      for (const x of entries) counts.set(x.folder, (counts.get(x.folder) || 0) + 1);
      const rows = visible
        .map((y) => {
          const n = counts.get(y.id) || 0;
          return btn(
            "folder",
            `${folderIcon()}<strong>${h(y.text)}</strong><small>${n} ${plural(n, "запись", "записи", "записей")}</small>`,
            y.id,
            "folder-line",
          );
        })
        .join("");
      return `<header><h1>Мои папки</h1>${btn("newFolder", "+ Новая папка", "", "primary")}</header>
      <p>Соберите задачи, идеи, цели и проекты по темам. Все записи останутся и в своих разделах.</p>
      ${tabs("folderView", { active: "Папки", archive: "Архив" }, showArchived ? "archive" : "active")}
      ${rows || empty(showArchived ? "Архив пуст" : "Создайте первую папку, например «Видеомонтаж» или «Английский».")}`;
    }
    const items = entries.filter((x) => x.folder === f.id);
    const groups = [
      ["task", "Задачи", row],
      ["idea", "Идеи", ideaLine],
      ["goal", "Цели", summary],
      ["project", "Проекты", summary],
    ];
    return `<div class="rt-actions">${btn("folder", "‹ Мои папки")}${btn("newFolder", "Переименовать", f.id)}
    ${btn("archiveFolder", f.archived ? "Восстановить папку" : "В архив", f.id)}</div>
    <h1 class="folder-heading">${folderIcon()}${h(f.text)}</h1>
    ${f.archived ? empty("Папка в архиве. Её содержимое сохранено.") : quick("task", today(), `data-folder="${f.id}"`) + btn("fileExisting", "Добавить существующую запись", "", "selected")}
    ${
      groups
        .map(([kind, title, draw]) => {
          const section = items.filter((x) => x.kind === kind);
          return section.length
            ? `<h2>${title} <small>${section.length}</small></h2>${section.map((x) => draw(x)).join("")}`
            : "";
        })
        .join("") || empty("Папка пока пуста.")
    }`;
  }
  function editFolder(id) {
    const f = by(folders(), id);
    show(
      f ? "Название папки" : "Новая папка",
      `<form data-folder-name="${f?.id || ""}">
    <label>Название<input name="text" required maxlength="80" autocomplete="off" placeholder="Например, Университет" value="${h(f?.text)}"></label>
    <footer><button class="primary">${f ? "Сохранить" : "Создать папку"}</button>${btn("close", "Отмена")}</footer></form>`,
    );
  }
  async function saveFolder(id, text) {
    const title = text.trim();
    if (!title) throw Error("Введите название папки");
    if (folders().some((f) => f.id !== +id && f.text.toLowerCase() === title.toLowerCase()))
      throw Error("Такая папка уже есть. Проверьте также архив.");
    const folder = by(folders(), id) || { kind: "folder", id: P.id(), createdAt: Date.now() };
    await P.commit("save", { ...folder, text: title });
    visitFolder(folder.id);
  }
  function filingList(q = "") {
    const locations = new Map(folders().map((x) => [x.id, x.text]));
    const hits = all().filter((x) => x.folder !== folderId && match(x, q));
    return (
      hits
        .map((x) => {
          const from = locations.get(x.folder);
          return btn(
            "fileItem",
            `<small>${labels[x.kind]} · ${from ? "Переместить из «" + h(from) + "»" : "Без папки"}</small>${h(x.text)}`,
            x.kind + "-" + x.id,
            "rt-title",
          );
        })
        .join("") || empty("Подходящих записей нет.")
    );
  }

  function page(key) {
    if(key==="canvas")return Board.html();
    const body = {
      folders: folderPage,
      tasks: taskPage,
      ideas: ideaPage,
      progress: progressPage,
      habits: Habits.page,
      finance: Finance.page,
      projects: () => portfolio(true),
      goals: goalsMode === "overview" ? () => portfolio(false) : null,
      plan: cal !== "month" ? calendar : null,
    }[key];
    return body ? shell(body()) : null;
  }
  const backups =
    () => `<div class="rt"><p>Копия включает цели, задачи, проекты, идеи и историю.${LOCAL_MODE ? " В браузере сохраняется JSON с доступными локально файлами учёбы." : " В ZIP также входят локальные файлы учёбы."}</p>
<p>Перед восстановлением отключите синхронизацию, чтобы избежать слияния со старыми записями. Текущие данные будут сохранены отдельно.</p>
${btn("backup", "Создать копию", "", "primary")}${btn("recover", "Восстановить из копии")}</div>`;
  const dialog = document.createElement("dialog");
  dialog.className = "rt rt-dialog";
  const notice = document.createElement("div");
  notice.className = "rt-notice";
  notice.setAttribute("role", "status");
  document.body.append(dialog, notice);
  let timeout;
  function flash(text) {
    notice.textContent = text;
    clearTimeout(timeout);
    timeout = setTimeout(() => (notice.textContent = ""), 3200);
  }
  function show(title, body) {
    dialog.innerHTML = `<header><h2>${title}</h2>${btn("close", "×", "", "", "Закрыть")}</header>${body}`;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    dialog.querySelector("input")?.focus();
  }
  const select = (key, label, values, current) =>
    `<label>${label}<select name="${key}">${opts(values, current ?? "")}</select></label>`;
  const options = (items, selected) => ({
    "": "Не выбрано",
    ...Object.fromEntries(items.map((x) => [x.id, x.text])),
    ...(selected && !by(items, selected) ? { [selected]: "Связь в корзине" } : {}),
  });
  function editor(x) {
    const k = x.kind,
      task = k === "task",
      idea = k === "idea",
      project = k === "project",
      goal = k === "goal";
    const field = (key, label, type = "text", value = x[key]) =>
      `<label>${label}<input type="${type}" name="${key}" value="${h(value)}" ${key === "text" ? "required" : ""}></label>`;
    const area = (key, label, value = x[key]) =>
      `<label>${label}<textarea name="${key}">${h(value)}</textarea></label>`;
    const link = by(ideas(), x.source);
    const prerequisites = task ? (x.requires || []).map(id => {
      const previous = by(tasks(), id);
      const text = previous ? previous.text + (previous.done ? " · выполнено" : "") : "Задача недоступна";
      return `<label><input type="checkbox" name="prerequisite" value="${h(id)}" checked> ${h(text)}</label>`;
    }) : [];
    const converted = idea ? [...tasks(), ...projects()].filter((y) => y.source === x.id) : [];
    show(
      labels[k],
      `<form data-edit>
 ${field("text", "Название")}${area("description", "Описание")}
 <div class="rt-grid">
 ${
   folders().length
     ? select(
         "folder",
         "Папка",
         {
           "": "Без папки",
           ...Object.fromEntries(
             folders()
               .filter((f) => !f.archived || f.id === x.folder)
               .map((f) => [f.id, f.text + (f.archived ? " (архив)" : "")]),
           ),
         },
         x.folder,
       )
     : ""
 }
 ${task ? select("blocked","Доступность",{"":"Можно выполнять","yes":"Заблокирована"},x.blocked):""}
 ${task ? field("day", "Дата", "date") + field("time", "Время", "time") : ""}
 ${goal ? field("start", "Дата начала", "date", x.start || x.createdAt || today()) + select("term", "Горизонт", { short: "Краткосрочная", long: "Долгосрочная" }, x.term) : ""}
 ${!idea ? field("deadline", "Дедлайн", "date") : ""}
 ${!idea && !project ? select("priority", "Приоритет", priority, x.priority || "medium") : ""}
 ${task || idea ? select("project", "Проект", options(projects(), x.project), x.project) + field("tags", "Теги") : ""}
 ${task || project ? select("goal", "Цель", options(goals()), x.goal) : ""}
 ${goal || idea ? field("category", "Категория") : ""}
 ${goal || project ? select("status", "Статус", project ? states : goalStates, x.status) : ""}
 ${project ? select("color", "Цвет", colors, x.color) + select("icon", "Значок", symbols, x.icon) : ""}
 ${task ? select("repeat", "Повтор", { "": "Нет", daily: "Ежедневно", weekly: "Еженедельно", custom: "По дням недели", monthly: "Ежемесячно" }, x.repeat) : ""}
 </div>
 ${task ? `<div class="rt-actions" data-weekdays ${x.repeat === "custom" ? "" : "hidden"}>${CAL_WEEKDAYS.map((v, i) => `<label><input type="checkbox" name="weekday" value="${i}" ${x.weekdays?.includes(String(i)) ? "checked" : ""}>${v}</label>`).join("")}</div>` : ""}
 ${prerequisites.length?`<small>Сначала выполнить · снимите отметку, чтобы убрать зависимость</small><div class="rt-actions">${prerequisites.join("")}</div>`:""}
 ${project ? area("objective", "Цель проекта") : ""}${goal ? area("motive", "Ради чего") : ""}
 ${task || project ? area("lines", (task ? "Подзадачи" : "Этапы") + " · по одному в строке", (x[task ? "checks" : "steps"] || []).map((s) => s.text).join("\n")) : ""}
 ${goal || project ? area("notes", "Заметки") : ""}
 ${x.createdAt ? `<small>Создано · ${goal ? date(x.createdAt) : new Date(x.createdAt).toLocaleString("ru-RU")}</small>` : ""}
 ${link ? btn("idea", "Из идеи «" + h(link.text) + "»", link.id) : ""}
 ${
   x.id && idea
     ? `<div class="rt-actions">${["task", "project"]
         .map((type) => {
           const dest = converted.find((y) => y.kind === type);
           return dest
             ? btn(type, labels[type] + " · " + h(dest.text), dest.id)
             : `<button name="convert" value="${type}">${type === "task" ? "В задачу" : "В проект"}</button>`;
         })
         .join("")}${btn("archive", x.archived ? "Из архива" : "В архив", x.id)}</div>`
     : ""
 }
 <footer><button class="primary" type="submit" name="save">Сохранить</button>${x.id && !goal ? btn("remove", "В корзину", x.id, "late") : ""}</footer></form>`,
    );
    const form = dialog.querySelector("form");
    form.model = x;
    form.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.name === "text") {
        e.preventDefault();
        form.requestSubmit(form.elements.save);
      }
    });
  }

  async function persist(x, action = "save", source = null) {
    const goal = x.kind === "goal",
      create = !x.id;
    if (!x.text?.trim()) throw Error("Введите название");
    x.text = x.text.trim();
    if (
      (goal || x.kind === "project") &&
      (goal ? goals() : projects()).some(
        (y) => y.id !== x.id && y.text.toLowerCase() === x.text.toLowerCase(),
      )
    )
      throw Error("Такое название уже есть");
    if (goal && x.start && x.deadline && x.start > x.deadline) throw Error("Дата начала позже дедлайна");
    if (
      x.kind === "task" &&
      x.source &&
      tasks().some((t) => t.source === x.source && t.id !== x.id) &&
      create
    )
      throw Error("Задача уже создана");
    x.id ||= P.id();
    if (!goal) x.createdAt ||= Date.now();
    if (x.kind === "project" || goal) {
      x.status ||= "active";
      if (x.status === "done") x.finishedAt ||= Date.now();
      else if (x.status !== "archive") delete x.finishedAt;
    }
    if (goal) {
      const { id, text, deadline = "", updatedAt, createdAt, steps, kind, ...details } = x;
      await P.commit(action, { id, kind, mainGoal: text, deadline, updatedAt, details, create });
      render(lastData, { scrollToCurrent: false });
    } else await P.commit(action, x, source);
    if (
      create &&
      x.kind === "task" &&
      goalsSection === "tasks" &&
      !["today", "tomorrow", "week", "future", "none", "inbox", "all"].includes(filter)
    )
      filter = x.day === today() ? "today" : "all";
    if (create && x.kind === "idea") {
      category = "";
      ideaView = "active";
    }
    if (create && goal) goalView = x.status;
    if (create && x.kind === "project") projectView = x.status === "archive" ? "archive" : "active";
  }
  function redraw(message) {
    const input = goalsPanel.querySelector("[data-find]");
    const q = input?.value;
    if (dialog.open) dialog.close();
    if (goalsEl.classList.contains("open")) renderGoals();
    if (q && goalsPanel.querySelector("[data-find]")) {
      goalsPanel.querySelector("[data-find]").value = q;
      goalsPanel.querySelector("[data-results]").innerHTML = ideaResults(q);
    }
    if (message) flash(message);
  }
  function draft(form) {
    const data = Object.fromEntries(new FormData(form)),
      kind = data.kind;
    const x = { kind, text: data.text.trim() };
    if (form.dataset.folder) x.folder = +form.dataset.folder;
    if (kind === "task") x.day = form.dataset.day;
    if (!x.folder && (form.dataset.project || form.dataset.goal)) {
      const parent = form.dataset.project
        ? by(projects(), form.dataset.project)
        : by(goals(), form.dataset.goal);
      if (parent?.folder && !by(folders(), parent.folder)?.archived) x.folder = parent.folder;
    }
    if (form.dataset.project && ["idea", "task"].includes(kind)) x.project = +form.dataset.project;
    if (form.dataset.goal && ["task", "project"].includes(kind)) x.goal = +form.dataset.goal;
    return x;
  }
  async function submit(e) {
    const form = e.target;
    if (!form.closest(".rt") || form.closest(".hb,.fn-modal")) return;
    e.preventDefault();
    if (form.dataset.busy) return;
    form.dataset.busy = "1";
    try {
      const fields = new FormData(form),
        values = Object.fromEntries(fields);
      if (form.matches("[data-folder-name]")) {
        await saveFolder(form.dataset.folderName, values.text);
        return;
      }
      if (form.classList.contains("rt-quick")) {
        await persist(draft(form));
      } else if (form.matches("[data-edit]")) {
        const x = { ...form.model, ...values };
        for (const key of ["project", "goal", "folder"]) if (key in x) x[key] = +x[key] || null;
        if ("lines" in x) {
          const key = x.kind === "task" ? "checks" : "steps",
            old = [...(x[key] || [])];
          x[key] = x.lines
            .split("\n")
            .map((v) => v.trim())
            .filter(Boolean)
            .map((text) => {
              const i = old.findIndex((y) => y.text === text);
              return i >= 0 ? old.splice(i, 1)[0] : { text, done: false };
            });
          delete x.lines;
        }
        if (x.kind === "task") {
          if (x.requires?.length) {
            const keep = new Set(fields.getAll("prerequisite"));
            const next = x.requires.filter(id => keep.has(String(id)));
            if (next.length < x.requires.length && !confirm("Убрать выбранные зависимости во всех разделах?")) return;
            x.requires = next;
            delete x.prerequisite;
          }
          x.weekdays = fields.getAll("weekday");
          delete x.weekday;
          if (x.day !== form.model.day || x.repeat !== form.model.repeat) x.anchor = null;
        }
        if (e.submitter?.name === "convert") {
          const kind = e.submitter.value;
          const dest = {
            kind,
            text: x.text,
            description: x.description,
            source: x.id,
            folder: x.folder || null,
            category: x.category,
            tags: x.tags,
          };
          if (kind === "task") Object.assign(dest, { day: today(), project: x.project });
          await persist(dest, "save", x);
          redraw("Создано · " + labels[kind]);
          return;
        }
        await persist(x);
      } else if (form.dataset.move) {
        await persist({ ...by(tasks(), form.dataset.move), day: values.day, anchor: null });
      } else if (form.dataset.focus || form.dataset.review) {
        await P.commit("save", {
          kind: form.dataset.focus ? "focus" : "review",
          id: form.dataset.focus || form.dataset.review,
          ...values,
        });
      } else return;
      redraw("Сохранено");
      if (form.matches(".rt-quick") && !dialog.contains(form)) {
        const next = goalsPanel.querySelector(`.rt-quick select option[value="${values.kind}"]:checked`);
        next?.closest("form").querySelector("input").focus({ preventScroll: true });
      }
    } catch (err) {
      report(err);
    } finally {
      delete form.dataset.busy;
    }
  }
  function searchResults(q) {
    if (!q.trim()) return empty("Введите название, тег или часть описания");
    const rows = all()
      .filter((x) => match(x, q))
      .map((x) => btn(x.kind, `${labels[x.kind]} · ${h(x.text)}`, x.id, "rt-title"));
    for (const f of folders().filter((f) => match(f, q)))
      rows.unshift(btn("folder", "Папка · " + h(f.text), f.id, "rt-title"));
    for (const s of studySubjects())
      for (const t of s.tasks)
        if ([t.title, t.text, s.name].join(" ").toLowerCase().includes(q.toLowerCase()))
          rows.push(btn("study", `Учёба · ${h(s.name)} · ${h(t.title)}`, s.id, "rt-title"));
    for (const [d, m] of Object.entries(lastData.marks))
      if (m.toLowerCase().includes(q.toLowerCase()))
        rows.push(btn("mark", `${date(d)} · ${h(m)}`, d, "rt-title"));
    return rows.join("") || empty("Совпадений нет");
  }
  function search() {
    show(
      "Поиск",
      `<input data-global placeholder="Задачи, идеи, цели, проекты и учёба"><div data-found>${searchResults("")}</div>`,
    );
  }
  function openQuick(kind) {
    const folder = currentFolder();
    show(
      "Быстрое добавление",
      quick(kind, today(), folder && !folder.archived ? `data-folder="${folder.id}"` : ""),
    );
    dialog.querySelector("input").focus();
  }
  async function status(id, state) {
    const t = by(tasks(), id);
    await persist({ ...t, doing: state === "doing", done: state === "done" });
    redraw("Статус изменён");
  }
  async function click(el) {
    const { rt: a, key: k } = el.dataset;
    const t = by(tasks(), k),
      i = by(ideas(), k);
    switch (a) {
      case "newFolder":
        return editFolder(k);
      case "folder":
        return visitFolder(k);
      case "folderView":
        showArchived = k === "archive";
        break;
      case "archiveFolder": {
        const f = by(folders(), k);
        await P.commit("save", { ...f, archived: !f.archived });
        visitFolder(null);
        return flash(f.archived ? "Папка восстановлена" : "Папка в архиве. Все записи сохранены.");
      }
      case "fileExisting":
        return show(
          "Добавить в папку",
          `<input data-file-query placeholder="Поиск по названию и описанию"><div data-file-results>${filingList()}</div>`,
        );
      case "fileItem": {
        const x = all().find((y) => y.kind + "-" + y.id === k);
        if (!x || !currentFolder()) throw Error("Запись или папка недоступна");
        if (x.folder && !confirm("Переместить запись из другой папки?")) return;
        await persist({ ...x, folder: folderId });
        return redraw("Запись добавлена в папку");
      }
      case "new":
        return openQuick(k);
      case "close":
        return dialog.close();
      case "search":
        return search();
      case "details":
        return editor(draft(el.form));
      case "template":
        return editor({ kind: "project", text: k });
      case "newProject":
        return editor({ kind: "project", goal: +k });
      case "task":
      case "idea":
        return editor(a === "task" ? t : i);
      case "goal":
      case "project":
        dialog.close();
        if (a === "goal") {
          goalId = +k;
          goalsMode = "overview";
        } else projectId = +k;
        return openGoals(a + "s");
      case "study":
        dialog.close();
        studyView = "subjects";
        studyOpen = k;
        return openGoals("study");
      case "back":
        if (k === "goal") goalId = null;
        else projectId = null;
        break;
      case "edit":
        return editor(k === "goal" ? by(goals(), goalId) : by(projects(), projectId));
      case "road":
        return switchGoal(+k);
      case "step":
        await switchGoal(goalId);
        return openStepCard(+k);
      case "wizard":
        closeGoals();
        return openWizard(lastData);
      case "toggle":
        await P.commit("toggle", { kind: "task", id: +k });
        break;
      case "top":
        await persist({ ...t, top: !t.top });
        break;
      case "check": {
        const x = el.dataset.kind === "task" ? t : by(projects(), k);
        const name = x.kind === "task" ? "checks" : "steps";
        await persist({
          ...x,
          [name]: x[name].map((c, n) => (n === +el.dataset.index ? { ...c, done: el.checked } : c)),
        });
        break;
      }
      case "pin":
        await persist({ ...i, pin: !i.pin });
        break;
      case "archive":
        await persist({ ...i, archived: !i.archived });
        break;
      case "remove": {
        const x = dialog.querySelector("form").model;
        if(Board.active() && x.kind!=="project" && !confirm("Переместить запись в корзину приложения?"))return;
        if (
          x.kind === "project" &&
          !confirm(
            "Переместить проект в корзину? Задачи и идеи останутся. Связи вернутся при восстановлении.",
          )
        )
          return;
        await persist({ ...x, deleted: true });
        if (x.kind === "project") projectId = null;
        flash("В корзине. Восстановление доступно в том же разделе.");
        break;
      }
      case "restore":
        await persist({ ...by(records(el.title), k), deleted: false }, "restore");
        flash("Восстановлено");
        break;
      case "move":
        return show(
          "Перенести задачу",
          `<div class="rt-tabs">${[
            ["Сегодня", 0],
            ["Завтра", 1],
            ["Через неделю", 7],
          ]
            .map(([l, n]) => btn("moveTo", l, n))
            .join(
              "",
            )}</div><form data-move="${k}"><input type="date" required name="day" value="${t.day || today()}"><button class="primary">Перенести</button></form>`,
        );
      case "moveTo": {
        const f = dialog.querySelector("form");
        f.elements.day.value = shiftISO(today(), +k);
        return f.requestSubmit();
      }
      case "late":
        filter = "late";
        return openGoals("tasks");
      case "filter":
        filter = k;
        break;
      case "ideas":
        ideaView = k;
        category = "";
        break;
      case "projects":
        projectView = k;
        break;
      case "goals":
        goalView = k;
        break;
      case "board":
        board = k === "board";
        break;
      case "period":
        period = k;
        offset = 0;
        break;
      case "offset":
        offset += +k;
        break;
      case "calendar":
        cal = k;
        break;
      case "addDay":
        return editor({ kind: "task", day: k });
      case "current":
      case "shift":
        return selectAgendaDay(a === "current" ? today() : shiftISO(agendaDay || today(), +k));
      case "mark":
        dialog.close();
        cal = "month";
        agendaDay = k;
        agendaMonth = monthStart(k);
        return openGoals("plan");
      case "greet":
        return showGreetScreen(openGoals);
      case "theme":
        toggleTheme();
        saveUiPref("theme", "roadtogoal_theme", currentTheme());
        break;
      case "backup":
      case "recover":
        return backup(a === "recover");
    }
    redraw();
  }
  function download(data) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    link.download = "RoadToGoal-" + today() + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  async function browserBackup() {
    const data = await api.export_store();
    const attachments = {};
    for (const subject of data.subjects || [])
      for (const task of subject.tasks)
        for (const f of task.files || []) {
          const bytes = await api.get_file(f.id);
          if (bytes) attachments[f.id] = bytes;
        }
    download({ ...data, attachments });
  }
  async function backup(restore) {
    if (!restore) {
      if (LOCAL_MODE) await browserBackup();
      else alert("Копия сохранена в " + (await api.make_backup()));
      return;
    }
    const connection = await api.get_sync_config();
    if (connection?.token || connection?.transport === "git") throw Error("Сначала отключите синхронизацию");
    if (!confirm("Заменить текущие данные выбранной копией? Настройки устройства сохранятся.")) return;
    if (LOCAL_MODE) {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json";
      input.onchange = async () => {
        try {
          const data = JSON.parse(await input.files[0].text());
          if (
            !Array.isArray(data.goals) ||
            !data.goals.length ||
            !data.goals.every((g) => Array.isArray(g.subGoals) && g.id)
          )
            throw Error();
          if (
            data.plans &&
            !Object.values(data.plans).every(
              (list) =>
                Array.isArray(list) &&
                list.every((t) => Number.isSafeInteger(t.id) && typeof t.text === "string"),
            )
          )
            throw Error();
          if (data.planner && !Object.values(data.planner).every((x) => x?.kind && x.id)) throw Error();
          await browserBackup();
          for (const [id, bytes] of Object.entries(data.attachments || {})) {
            const existing = await api.get_file(id);
            if (existing && existing !== bytes) throw Error();
            if (!existing && !(await api.put_file(id, bytes))) throw Error();
          }
          delete data.attachments;
          lastData = await api.import_store(data);
          render(lastData);
          openGoals("day");
          flash("Восстановлено");
        } catch {
          alert("Не удалось восстановить файл");
        }
      };
      input.click();
    } else {
      const data = await api.restore_snapshot();
      if (data) {
        lastData = data;
        render(data);
        openGoals("day");
        flash("Восстановлено");
      }
    }
  }
  function decorate() {
    if (goalsSection === "settings" && settingsTab === "look")
      goalsPanel
        .querySelector(".set-main")
        .insertAdjacentHTML(
          "beforeend",
          `<div class="rt">${btn("theme", currentTheme() === "dark" ? "Включить светлую тему" : "Включить тёмную тему")}</div>`,
        );
  }
  document.addEventListener("submit", submit, true);
  window.addEventListener("unhandledrejection", (e) => {
    if (e.reason?.message?.includes("Не удалось сохранить")) report(e.reason);
  });
  document.addEventListener("input", (e) => {
    if (e.target.matches("[data-file-query]"))
      dialog.querySelector("[data-file-results]").innerHTML = filingList(e.target.value);
    if (e.target.matches("[data-find]"))
      goalsPanel.querySelector("[data-results]").innerHTML = ideaResults(e.target.value);
    if (e.target.matches("[data-global]"))
      dialog.querySelector("[data-found]").innerHTML = searchResults(e.target.value);
  });
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.matches("[data-category]")) {
      category = el.value;
      redraw();
    }
    if (el.matches("[data-state]")) status(el.dataset.state, el.value).catch(report);
    if (el.name === "repeat") dialog.querySelector("[data-weekdays]").hidden = el.value !== "custom";
  });
  function report(err) {
    alert(
      /[А-Яа-я]/.test(err.message)
        ? err.message
        : "Не удалось выполнить действие. Проверьте доступ к файлам и свободное место.",
    );
  }
  document.addEventListener(
    "click",
    (e) => {
      const nav = e.target.closest("[data-nav]");
      if (nav) {
        if (nav.dataset.nav === "folders") {
          folderId = null;
          showArchived = false;
        }
        if (nav.dataset.nav !== "settings") projectId = goalId = null;
        if (nav.dataset.nav === "goals") goalsMode = "overview";
      }
      const el = e.target.closest("[data-rt]");
      if (el) click(el).catch(report);
    },
    true,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && dialog.open) {
        e.stopImmediatePropagation();
        e.preventDefault();
        dialog.close();
        return;
      }
      if (
        !e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        e.repeat ||
        dialog.open ||
        e.target.closest?.("input,textarea,select,[contenteditable]") ||
        document.querySelector(".overlay.open,.auth-overlay.open")
      )
        return;
      const act = { KeyK: search, KeyN: () => openQuick("task"), KeyI: () => openQuick("idea") }[e.code];
      if (act) {
        e.preventDefault();
        e.stopImmediatePropagation();
        act();
      }
    },
    true,
  );
  goalsPanel.addEventListener("dragstart", (e) => {
    const x = e.target.closest("[data-task]");
    if (x) e.dataTransfer.setData("application/roadtask", x.dataset.task);
  });
  goalsPanel.addEventListener("dragover", (e) => {
    if (
      e.target.closest("[data-dropday],[data-dropstate]") &&
      e.dataTransfer.types.includes("application/roadtask")
    )
      e.preventDefault();
  });
  goalsPanel.addEventListener("drop", (e) => {
    const dest = e.target.closest("[data-dropday],[data-dropstate]"),
      id = e.dataTransfer.getData("application/roadtask");
    if (!dest || !id) return;
    e.preventDefault();
    if (dest.dataset.dropday)
      persist({ ...by(tasks(), id), day: dest.dataset.dropday, anchor: null })
        .then(() => redraw())
        .catch(report);
    else status(id, dest.dataset.dropstate).catch(report);
  });
  let previous = today();
  function rollover() {
    const d = today();
    if (d === previous || dialog.open || document.activeElement.matches("input,textarea")) return;
    if (agendaDay === previous) {
      agendaDay = d;
      agendaMonth = monthStart(d);
    }
    previous = d;
    if (goalsEl.classList.contains("open")) renderGoals();
    updateDayClock();
  }
  setInterval(rollover, 15000);
  window.addEventListener("focus", rollover);
  return {
    all, editor, persist, flash, labels, states, priority, paintFolders,
    home: () => shell(home()),
    page,
    decorate,
    calendarTabs,
    deadlines,
    deadlineDates,
    backups,
  };
})();
