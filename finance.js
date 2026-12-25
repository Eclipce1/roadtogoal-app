const Finance = (() => {
  const { summary, progress, month, amount, actual } = Ledger;
  const types = {
    income: "Заработок",
    order: "Оплаченный заказ",
    other: "Другой доход",
    expense: "Расход",
    transfer: "Перевод между счетами",
    save: "В накопления",
    withdraw: "Из накоплений",
    loan: "Возникновение долга",
    principal: "Погашение основного долга",
  };
  const currencies = {
    RUB: "₽ RUB",
    USD: "$ USD",
    EUR: "€ EUR",
    KZT: "₸ KZT",
    CNY: "¥ CNY",
    GBP: "£ GBP",
    BYN: "BYN",
    UAH: "UAH",
    GEL: "GEL",
    AMD: "AMD",
    UZS: "UZS",
    TRY: "TRY",
  };
  const scenarios = { low: "Осторожный", base: "Основной", high: "Амбициозный" };
  const rules = {
    earned: "Заработок за всё время",
    monthly: "Доход за один месяц",
    debt: "Полное погашение долга",
  };
  const labels = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];
  const now = () => todayISO().slice(0, 7);
  let period = now(),
    tab = "overview",
    scenario = "base",
    currency = "RUB",
    category = "",
    range = "month",
    fromDate = "",
    toDate = "",
    busy = false;
  const e = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const money = (n, c = currency) =>
    n == null
      ? "—"
      : (n / 100).toLocaleString("ru-RU", {
          style: "currency",
          currency: c,
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
        });
  const field = (k, label, v = "", type = "text", attrs = "") =>
    `<label>${label}<input type="${type}" name="${k}" value="${e(v)}" ${attrs}></label>`;
  const select = (k, label, map, value) =>
    `<label>${label}<select aria-label="${label}" name="${k}">${Object.entries(map)
      .map(([v, t]) => `<option value="${e(v)}" ${value === v ? "selected" : ""}>${e(t)}</option>`)
      .join("")}</select></label>`;
  const btn = (act, text, id = "", cls = "") =>
    `<button type="button" class="${cls}" data-fin="${act}" data-id="${e(id)}">${text}</button>`;
  const records = (kind) => Planning.records(lastData, kind);
  const read = (kind, id) => lastData.planner?.[kind + "-" + id];
  const rows = () => records("finTx").filter((x) => !x.deleted);
  const pref = () =>
    read("finPref", "today") || {
      kind: "finPref",
      id: "today",
      currency: "RUB",
      scenario: "base",
      visible: true,
    };
  const totals = (c = currency, m = period) => summary(rows(), c, m, todayISO());
  const plan = (c, m, s) => read("finPlan", [c, m, s].join(":"));
  const target = (c, m, s) => plan(c, m, s)?.amount;
  const defaults = [1000, 10000, 0, 30000, 50000, 100000, 300000].map((n, i) => ({
    kind: "finGoal",
    id: "preset" + i,
    currency: "RUB",
    rule: i < 2 ? "earned" : i === 2 ? "debt" : "monthly",
    target: n * 100,
    name:
      i < 2
        ? "Первые " + money(n * 100, "RUB") + " самостоятельно"
        : i === 2
          ? "Закрыть задолженность"
          : money(n * 100, "RUB") + " за месяц",
  }));
  const milestones = () =>
    [...defaults.filter((x) => !read(x.kind, x.id)), ...records("finGoal")].filter((x) => !x.deleted);
  const dataFor = (c, m) => {
    const data = totals(c, m);
    return milestones()
      .filter((x) => x.currency === c)
      .map((x) => ({ ...x, ...progress(x, data) }));
  };
  const dialog = document.createElement("dialog");
  dialog.className = "rt rt-dialog fn-modal";
  document.body.append(dialog);
  function modal(title, body, save) {
    dialog.innerHTML = `<form><h2>${title}</h2>${body}<p role="alert"></p><footer>${btn("cancel", "Закрыть")}${save ? '<button class="primary">Сохранить</button>' : ""}</footer></form>`;
    dialog.querySelector("form").onsubmit = (ev) => {
      ev.preventDefault();
      if (save) guard(() => save(Object.fromEntries(new FormData(ev.target))));
    };
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  async function guard(fn) {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } catch (err) {
      const msg = /[а-я]/i.test(err.message) ? err.message : "Не удалось сохранить изменения";
      if (dialog.open) dialog.querySelector("[role=alert]").textContent = msg;
      else Planner.flash(msg);
    } finally {
      busy = false;
    }
  }
  async function commit(items) {
    if (items.length)
      await Planning.commit("replay", (data) => {
        const planner = { ...data.planner };
        for (const item of items) {
          const key = item.kind + "-" + item.id,
            old = planner[key];
          if (old?.updatedAt !== item.updatedAt) throw Error("Запись уже изменилась. Откройте её заново.");
          planner[key] = { ...item, updatedAt: Math.max(Date.now(), (old?.updatedAt || 0) + 1) };
        }
        return { revision: data.revision, days: {}, planner };
      });
    dialog.close();
    renderGoals();
    road(lastData);
    Planner.flash("Сохранено");
  }
  function transaction(x) {
    const t = x || {
      kind: "finTx",
      id: String(Planning.id()),
      type: "income",
      currency,
      date: period === now() ? todayISO() : period + "-01",
      confirmed: period <= now(),
    };
    modal(
      x ? "Изменить операцию" : "Новая операция",
      `
 ${select("type", "Вид операции", types, t.type)}
 ${field("name", "Название", t.name, "text", 'required maxlength="140"')}
 <div class="fn-pair">${field("amount", "Сумма", x ? t.amount / 100 : "", "text", 'required inputmode="decimal"')}${select("currency", "Валюта", currencies, t.currency)}</div>
 ${field("date", "Дата", t.date, "date", 'required min="0001-01-01" max="9999-12-31"')}
 ${field("category", "Категория", t.category, "text", 'list="fin-categories"')}<datalist id="fin-categories">${[
   ...new Set(
     rows()
       .map((r) => r.category)
       .filter(Boolean),
   ),
 ]
   .map((s) => '<option value="' + e(s) + '"></option>')
   .join("")}</datalist>
 ${field("source", "Источник дохода", t.source)}
 <label>Комментарий<textarea name="comment">${e(t.comment)}</textarea></label>
 <label class="fn-check"><input type="checkbox" name="confirmed" ${t.confirmed ? "checked" : ""}>Операция подтверждена</label>
 <small>Без подтверждения запись остаётся в журнале. Переводы и основной долг не увеличивают расходы. Проценты запишите отдельным расходом.</small>
 ${x ? btn("delete", "Удалить операцию", x.id, "late") : ""}`,
      async (f) => {
        const value = amount(f.amount);
        if (!value || !f.name.trim()) throw Error("Введите название и положительную сумму");
        if (f.confirmed && f.date > todayISO()) throw Error("Для будущей даты снимите подтверждение");
        await commit([
          {
            ...t,
            ...f,
            name: f.name.trim(),
            category: f.category.trim(),
            amount: value,
            confirmed: !!f.confirmed,
          },
        ]);
        currency = f.currency;
        period = f.date.slice(0, 7);
        category = "";
        range = "month";
        renderGoals();
      },
    );
  }
  function editPlan() {
    const dates = labels.map((_, i) => month(+period.slice(0, 4), i + 1)),
      prev = dates.map((m) => plan(currency, m, scenario));
    modal(
      "План · " + period.slice(0, 4) + " · " + currencies[currency],
      `<p>${scenarios[scenario]} сценарий. Оставьте месяц пустым, если пока нет цели.</p>
 <div class="fn-pair">${dates.map((m, i) => field("m" + i, labels[i], prev[i]?.amount != null ? prev[i].amount / 100 : "", "text", 'inputmode="decimal"')).join("")}</div>`,
      (f) => {
        const changed = [];
        dates.forEach((m, i) => {
          const text = f["m" + i].trim(),
            value = text ? amount(text) : null;
          if (value !== (prev[i]?.amount ?? null))
            changed.push({
              ...prev[i],
              kind: "finPlan",
              id: [currency, m, scenario].join(":"),
              amount: value,
            });
        });
        return commit(changed);
      },
    );
  }
  function editGoal(x) {
    const g = x || { kind: "finGoal", id: String(Planning.id()), currency, rule: "earned" };
    const links = Object.fromEntries(lastData.goals.map((y) => [y.id, y.mainGoal]));
    if (g.link && !links[g.link]) links[g.link] = "Связанная цель недоступна";
    modal(
      x ? "Финансовый этап" : "Создать этап",
      `
 ${field("name", "Название", g.name, "text", 'required maxlength="140"')}
 ${select("rule", "Когда достигнут", rules, g.rule)}
 ${field("target", "Сумма", g.target ? g.target / 100 : "", "text", 'inputmode="decimal"')}
 ${select("currency", "Валюта", currencies, g.currency)}
 ${select("link", "Показать на дорожке цели", { "": "Без связи", ...links }, String(g.link || ""))}
 <label class="fn-check"><input name="manual" type="checkbox" ${g.manual ? "checked" : ""}>Подтвердить вручную</label>
 <small>Автоматический расчёт учитывает только подтверждённые операции. Для долга нужна запись о его возникновении.</small>
 ${x ? btn("removeGoal", "Удалить этап", x.id, "late") : ""}`,
      async (f) => {
        const value = f.rule === "debt" ? 0 : amount(f.target);
        if (!f.name.trim() || (!value && f.rule !== "debt")) throw Error("Проверьте название и сумму");
        await commit([{ ...g, ...f, name: f.name.trim(), manual: !!f.manual, target: value, link: +f.link }]);
        currency = f.currency;
        renderGoals();
      },
    );
    const form = dialog.querySelector("form");
    form.onchange = () =>
      (form.elements.target.closest("label").hidden = form.elements.rule.value === "debt");
    form.onchange();
  }
  function operationList(data) {
    return (
      data
        .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt)
        .map(
          (x) =>
            `<button class="fn-row" data-fin="edit" data-id="${e(x.id)}"><span>${e(x.name)}<small>${x.date.split("-").reverse().join(".")} · ${types[x.type]} ${e([x.category, x.source].filter(Boolean).join(" · "))}</small></span><b>${money(x.amount)}${x.confirmed ? "" : "<small>Ожидает</small>"}</b></button>`,
        )
        .join("") ||
      '<p class="rt-empty">За этот период записей нет. Добавьте операцию или смените период.</p>'
    );
  }
  const bar = (n, max) => (max > 0 ? `<progress value="${Math.min(n, max)}" max="${max}"></progress>` : "");
  function overview(d) {
    const metrics = [
      ["За " + period.slice(0, 4) + " год", d.annual],
      ["Расходы", d.expense],
      ["Чистый доход", d.net],
      ["Средний чек", d.average],
      ["Накопления сейчас", d.saved],
      ["Остаток долга", d.debt],
    ];
    const goal = target(currency, period, scenario);
    return `<section class="fn-summary"><div><small>Доход за месяц</small><h2>${money(d.income)}</h2>
 ${bar(d.income, goal)}${btn("tab", goal == null ? "Задать план →" : "План · " + money(goal) + " →", "plan")}<small>${scenarios[scenario]} сценарий</small></div>
 <div class="fn-numbers">${metrics.map(([k, n]) => `<div><small>${k}</small><b>${money(n)}</b></div>`).join("")}</div></section>
 <small>Чистый доход и средний чек — за выбранный месяц. Балансы учитывают операции по сегодняшний день.</small>
 <div class="fn-line"><h2>Последние операции</h2>${btn("tab", "Весь журнал →", "journal")}</div>
 ${operationList(
   rows()
     .filter((x) => x.currency === currency && x.date.startsWith(period))
     .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt)
     .slice(0, 5),
 )}`;
  }
  function journal() {
    const tx = rows().filter((x) => x.currency === currency);
    const cats = [...new Set(tx.map((x) => x.category).filter(Boolean))];
    if (!cats.includes(category)) category = "";
    const prefix = range === "all" ? "" : range === "year" ? period.slice(0, 4) : period;
    return `<div class="fn-pair">${select("range", "Период", { month: "Месяц", year: "Год", all: "Всё время", custom: "Свои даты" }, range)}${select("category", "Категория", { "": "Все категории", ...Object.fromEntries(cats.map((x) => [x, x])) }, category)}</div>
 ${range === "custom" ? '<div class="fn-pair">' + field("fromDate", "С даты", fromDate, "date") + field("toDate", "По дату", toDate, "date") + "</div>" : ""}
 ${range === "custom" && fromDate && toDate && fromDate > toDate ? "<p>Начало периода должно быть раньше окончания.</p>" : operationList(tx.filter((x) => (range === "custom" ? x.date >= fromDate && (!toDate || x.date <= toDate) : x.date.startsWith(prefix)) && (!category || x.category === category)))}`;
  }
  function chart(d) {
    const values = labels.map((label, i) => {
      const m = month(+period.slice(0, 4), i + 1);
      return { label, m, plan: target(currency, m, scenario), fact: actual(d, m, todayISO()) };
    });
    const max = Math.max(1, ...values.flatMap((v) => [v.plan || 0, v.fact || 0]));
    const line = (n, cls) =>
      `<div class="fn-amount">${n == null ? "—" : money(n)}${n ? '<i class="' + cls + '" style="width:' + (100 * n) / max + '%"></i>' : ""}</div>`;
    return `<div class="fn-line">${select("scenario", "Сценарий", scenarios, scenario)}${btn("plan", "Изменить план", "", "primary")}</div>
 <p><small>План на ${period.slice(0, 4)} год. Прочерк означает, что цели или фактических данных пока нет.</small></p>
 <div class="fn-chart"><span></span><b>План</b><b>Факт</b></div>
 ${values.map((v) => `<div class="fn-chart ${v.m === period ? "chosen" : ""}">${btn("choose", v.label, v.m)}${line(v.plan, "planned")}${line(v.fact, "actual")}</div>`).join("")}
 ${btn("pin", "Показывать этот сценарий и валюту на «Сегодня»")}`;
  }
  function goals() {
    return (
      `${btn("goal", "+ Этап")}<p><small>Откройте этап, чтобы изменить условие, связать с целью или подтвердить вручную.</small></p>` +
      (dataFor(currency, period)
        .sort((a, b) => Number(a.done) - Number(b.done) || a.target - b.target)
        .map((x) => {
          const linked = lastData.goals.find((g) => g.id === x.link);
          return `<section class="fn-stage"><button class="fn-row" data-fin="goal" data-id="${e(x.id)}"><span>${e(x.name)}<small>${rules[x.rule]} · ${x.manual ? "Подтверждено вручную" : x.done ? "Достигнуто" : "По операциям"}</small></span><b>${x.target ? money(x.value) + " / " + money(x.target) : "Нет записей о долге"}</b></button>
 ${bar(x.percent, 100)}${linked ? btn("road", "Дорожка · " + e(linked.mainGoal) + " →", x.link) : ""}</section>`;
        })
        .join("") || "<p>Для этой валюты этапов пока нет.</p>")
    );
  }
  function page() {
    const [y, m] = period.split("-");
    return `<div class="fn"><header><div><h1>Финансы</h1>${btn("help", "Как это работает?")}</div>${btn("new", "+ Операция", "", "primary")}</header>
 <div class="rt-tabs">${Object.entries({
   overview: "Обзор",
   journal: "Операции",
   plan: "Стратегия",
   goals: "Этапы",
 })
   .map(([k, t]) => btn("tab", t, k, k === tab ? "selected" : ""))
   .join("")}</div>
 <div class="fn-period"><button type="button" data-fin="prev" aria-label="Предыдущий месяц">‹</button> ${select("month", "Месяц", Object.fromEntries(labels.map((v, i) => [String(i + 1).padStart(2, "0"), v])), m)}
 ${field("year", "Год", y, "number", 'min="1" max="9999" required')}<button type="button" data-fin="next" aria-label="Следующий месяц">›</button>${select("currency", "Валюта", currencies, currency)}</div>
 ${tab === "overview" ? overview(totals()) : tab === "journal" ? journal() : tab === "plan" ? chart(totals()) : goals()}</div>`;
  }
  function today() {
    const p = pref();
    if (!p.visible) return "";
    const c = p.currency,
      m = now(),
      d = totals(c, m),
      goal = target(c, m, p.scenario);
    const next = dataFor(c, m)
      .filter((x) => !x.done && x.target)
      .sort((a, b) => b.percent - a.percent || a.target - b.target)[0];
    return `<button class="fn-widget" data-fin="open"><small>Финансы · этот месяц</small><strong>${money(d.income, c)} · ${goal == null ? "Задать план" : "цель " + money(goal, c)}</strong>${bar(d.income, goal)}${next ? "<small>Дальше · " + e(next.name) + "</small>" : ""}</button>`;
  }
  function road(data) {
    const slot = document.getElementById("fin-road");
    if (!slot) return;
    const links = milestones().filter((x) => x.link === data.activeGoalId);
    slot.innerHTML = links
      .map((x) => btn("stage", (progress(x, totals(x.currency)).done ? "✓ " : "") + e(x.name), x.id))
      .join("");
    slot.hidden = !links.length;
  }
  const setting = () =>
    settingsRowHtml(
      "Финансы на «Сегодня»",
      "Доход, план и ближайший этап",
      `<button type="button" class="switch${pref().visible ? " on" : ""}" data-fin="widget" aria-label="Финансы на сегодня" aria-pressed="${pref().visible}"><i></i></button>`,
    );
  function help() {
    modal(
      "Как это работает?",
      `<p><b>Начните с операции.</b> Подтвердите её после получения или списания денег. Нажмите на запись для исправления. Каждая валюта учитывается отдельно, без пересчёта.</p>
 <p>Один «Оплаченный заказ» — один полный чек. Он уже входит в заработок. «Другой доход» входит в доход месяца, но не в самостоятельный заработок.</p>
 <p><b>Балансы.</b> Внесите начальные суммы через «В накопления» и «Возникновение долга». Внутренние переводы не влияют на доход и расходы. При выплате долга отдельно запишите проценты как расход.</p>
 <p><b>Стратегия.</b> Выберите год и сценарий, затем «Изменить план». Для виджета закрепите нужную валюту и сценарий. Скрыть его можно в настройках внешнего вида.</p>
 <p><b>Этапы.</b> Сравнивайте общий заработок или лучший календарный месяц. Связь с целью показывает этап на её дорожке без создания новой задачи.</p>`,
    );
  }
  document.addEventListener("change", (ev) => {
    const el = ev.target;
    if (!el.closest(".fn")) return;
    const v = el.value;
    switch (el.name) {
      case "year":
        if (!el.checkValidity()) {
          el.reportValidity();
          return;
        }
        period = month(+v, +period.slice(5));
        break;
      case "month":
        period = period.slice(0, 5) + v;
        break;
      case "currency":
        currency = v;
        category = "";
        break;
      case "category":
        category = v;
        break;
      case "range":
        range = v;
        break;
      case "fromDate":
        fromDate = v;
        break;
      case "toDate":
        toDate = v;
        break;
      case "scenario":
        scenario = v;
        break;
      default:
        return;
    }
    renderGoals();
  });
  let editing;
  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-fin]");
    if (!el) return;
    const { fin, id } = el.dataset;
    guard(async () => {
      const p = pref();
      switch (fin) {
        case "open":
          currency = p.currency;
          scenario = p.scenario;
          period = now();
          tab = "overview";
          return openGoals("finance");
        case "stage":
          currency = milestones().find((x) => x.id === id).currency;
          tab = "goals";
          return openGoals("finance");
        case "road":
          return switchGoal(+id);
        case "widget":
          return commit([{ ...p, visible: !p.visible }]);
        case "pin":
          return commit([{ ...p, visible: true, currency, scenario }]);
        case "tab":
          tab = id;
          break;
        case "choose":
          period = id;
          break;
        case "prev":
        case "next": {
          const n = +period.slice(0, 4) * 12 + (+period.slice(5) - 1) + (fin === "prev" ? -1 : 1);
          if (n >= 12 && n < 120000) period = month(Math.floor(n / 12), (n % 12) + 1);
          break;
        }
        case "plan":
          return editPlan();
        case "help":
          return help();
        case "cancel":
          return dialog.close();
        case "new":
          return transaction();
        case "edit":
          editing = read("finTx", id);
          return transaction(editing);
        case "goal":
          editing = milestones().find((x) => x.id === id);
          return editGoal(editing);
        case "delete":
        case "removeGoal":
          if (
            editing?.id === id &&
            confirm(
              fin === "delete"
                ? "Удалить операцию и пересчитать показатели?"
                : "Убрать этап? Связанная цель останется.",
            )
          )
            await commit([{ ...editing, deleted: true }]);
          return;
        default:
          return;
      }
      renderGoals(false);
    });
  });
  return { page, today, setting, road };
})();
