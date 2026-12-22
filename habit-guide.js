// The training examples live for one dialog session. Only dismissal is device-local.
const HabitGuide = (() => {
  const hints = {
    manual: "Подходит, когда важен сам факт выполнения. Например, сделайте зарядку и нажмите «Готово».",
    auto: "Считает время с указанного момента, даже когда приложение закрыто. Например, время без нежелательной привычки. О завершении сообщаете вы.",
    number: "Задайте цель и единицу, например 20 страниц. Записывайте общий результат за день.",
    time: "Задайте длительность в минутах или часах. Например, 30 минут английского. Введите итог за день вручную.",
  };
  const key = "rtg_habit_guide_v1";
  const dialog = document.createElement("dialog");
  dialog.className = "rt rt-dialog hb hg";
  dialog.setAttribute("aria-labelledby", "hg-title");
  document.body.append(dialog);
  let dismissed = false,
    step,
    sample;
  function invite() {
    if (dismissed || lastData?.habitGuideSeen) return "";
    try {
      if (LOCAL_MODE && localStorage.getItem(key)) return "";
    } catch {}
    return `<aside class="hg-invite"><div><b>Познакомиться с привычками?</b><p>Попробуйте четыре режима на примерах. Ваши записи останутся без изменений.</p></div>
      <div><button type="button" class="primary" data-guide="open">Начать</button><button type="button" data-guide="skip">Пропустить</button></div></aside>`;
  }
  function dismiss() {
    if (dismissed) return;
    dismissed = true;
    document.querySelector(".hg-invite")?.remove();
    if (LOCAL_MODE) {
      try {
        localStorage.setItem(key, "1");
      } catch {}
    } else {
      apiReady
        .then((bridge) => bridge.dismiss_habit_guide())
        .catch(() => Planner.flash("При следующем запуске подсказка появится снова"));
    }
  }
  const link = '<button type="button" class="hg-link" data-guide="open">Как это работает?</button>';
  const action = (id, label) => `<button type="button" data-guide="${id}">${label}</button>`;
  function amount(kind, title, unit, target) {
    const value = sample[kind];
    return `<b>${title}</b><label>Итого за день, ${unit}<input aria-label="Итого за день, ${unit}" type="number" inputmode="decimal" min="0.01" max="1000000" step="any" value="${value ?? target}" required></label>
    ${action(kind, "Записать")}<output>${value === undefined ? "Цель на день · " + target + " " + unit : value + " из " + target + " " + unit + (value >= target ? " · Цель достигнута" : " · Можно продолжить")}</output>`;
  }
  function series() {
    if (sample.run === "edit")
      return `<b>Завершение серии</b><label>Фактическое завершение<input type="datetime-local" value="2026-01-03T10:00" min="2026-01-01T10:00" max="2026-01-03T10:00" required></label>
     <label><input type="checkbox" checked> Начать новую серию с этого момента</label>${action("end", "Сохранить")}`;
    return `<b>Время без нежелательной привычки</b><output>${sample.run === "ended" ? "Серия завершена" : HabitStats.duration(sample.elapsed)}</output>
    ${sample.run === "ended" ? action("restart", "Начать") : sample.history ? action("reset", "Повторить пример") : action("stop", "Завершить")}
    ${sample.history ? "<p>История · " + sample.history + "</p>" : "<p>Пример за 1–3 января. Выберите время завершения.</p>"}`;
  }
  const pages = [
    [
      "Создайте привычку",
      "Нажмите «+ Привычка», введите название и выберите способ отслеживания. Укажите дату начала. В раскрывающемся блоке можно добавить описание, выбрать цвет, значок и связать привычку с целью.",
      () =>
        "<b>Как выбрать режим?</b><p>Если достаточно «да» или «нет», выберите ручную отметку. Для непрерывной серии подойдёт автоматический счётчик. Для измеримых результатов выберите количество или длительность.</p>",
    ],
    [
      "Ручная отметка",
      "Для зарядки, чтения или соблюдения режима сна. В разделе «Сегодня» или в списке привычек нажмите «Готово». Ошибочную отметку можно снять.",
      () =>
        `<b>Утренняя зарядка</b><output>${sample.done ? "Выполнено" : "Сегодня"}</output>${action("mark", sample.done ? "Снять" : "Готово")}`,
    ],
    [
      "Автоматическая серия",
      "Укажите дату и время начала. Счётчик работает и при закрытом приложении. Вы сами отмечаете завершение. Причину и комментарий можно пропустить. Если не начать новую серию сразу, перерыв не засчитается.",
      series,
    ],
    [
      "Количество",
      "Для страниц, стаканов воды или повторений задайте единицу и цель. Прочитали 8 страниц утром и 12 вечером? Введите 20. Повторная запись заменяет итог этого дня.",
      () => amount("number", "Чтение", "стр.", 20),
    ],
    [
      "Длительность",
      "Для видеомонтажа, английского или учёбы выберите минуты или часы. После занятия нажмите «Записать» и введите суммарное время за день.",
      () => amount("time", "Видеомонтаж", "мин", 30),
    ],
    [
      "График и срок",
      "Выберите ежедневный график, дни недели, число дней в неделю или отдельные даты в «Своём календаре». Для автоматической серии график не нужен.",
      () =>
        "<b>Пример · 14 дней чтения</b><p>Выберите понедельник, среду и пятницу. В срок войдут 14 дней выполнения. В автоматическом режиме важна длина текущей серии.</p><p>Можно задать свой срок или выбрать «Бессрочно». После достижения цели отслеживание продолжится. Нажмите «Сохранить».</p>",
    ],
    [
      "История и управление",
      "Нажмите на название привычки. В статистике выберите период и посмотрите серию, рекорд, общий результат и календарь. В «Истории» нажмите «Изменить», чтобы исправить запись.",
      () =>
        "<b>Что можно изменить?</b><p>«Настроить» открывает параметры, включая показ статистики. При смене режима история сохраняется.</p><p>Для перерыва нажмите «Пауза». Чтобы убрать привычку из активных, нажмите «В архив». Вернуть её можно через «Архив» → «Возобновить».</p>",
    ],
  ];
  function draw() {
    const [title, text, card] = pages[step];
    dialog.innerHTML = `<div class="hg-top"><strong>Шаг ${step + 1} из ${pages.length}</strong>${action("skip", "Пропустить")}</div>
    <progress max="${pages.length}" value="${step + 1}"></progress>
    <h2 tabindex="-1" id="hg-title">${title}</h2><p>${text}</p>
    <section class="hg-card" aria-live="polite">${card()}</section>
    <small>Учебный пример · записи не сохраняются</small>
    <footer><button type="button" data-guide="back" ${step ? "" : "disabled"}>Назад</button>
    <button type="button" class="primary" data-guide="next">${step === pages.length - 1 ? "Завершить" : "Далее"}</button></footer>`;
    dialog.scrollTop = 0;
    dialog.querySelector("h2").focus({ preventScroll: true });
  }
  dialog.addEventListener("close", () => {
    sample = null;
    dialog.replaceChildren();
  });
  document.addEventListener("click", (ev) => {
    const button = ev.target.closest("[data-guide]");
    if (!button) return;
    const cmd = button.dataset.guide;
    if (cmd === "skip") {
      dismiss();
      if (dialog.open) dialog.close();
      return;
    }
    if (cmd === "open") {
      dismiss();
      step = 0;
      sample = { elapsed: 172800000 };
      draw();
      dialog.showModal();
      return;
    }
    if (!dialog.open) return;
    if (cmd === "next" || cmd === "back") {
      step += cmd === "next" ? 1 : -1;
      if (step === pages.length) dialog.close();
      else draw();
      return;
    }
    const input = dialog.querySelector("input");
    if (input && !input.reportValidity()) return;
    if (cmd === "mark") sample.done = !sample.done;
    if (cmd === "number" || cmd === "time") sample[cmd] = Number(input.value);
    if (cmd === "reset") {
      sample.history = null;
      sample.elapsed = 172800000;
    }
    if (cmd === "stop") sample.run = "edit";
    if (cmd === "end") {
      const elapsed = Date.parse(input.value + "Z") - Date.UTC(2026, 0, 1, 10);
      if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 172800000) {
        input.setCustomValidity("Выберите время между 1 и 3 января 2026 года, 10:00.");
        input.reportValidity();
        input.oninput = () => input.setCustomValidity("");
        return;
      }
      sample.history = HabitStats.duration(elapsed);
      sample.elapsed = 172800000 - elapsed;
      sample.run = dialog.querySelector("[type=checkbox]").checked ? "running" : "ended";
    }
    if (cmd === "restart") {
      sample.run = "running";
      sample.elapsed = 0;
    }
    const card = dialog.querySelector(".hg-card");
    card.innerHTML = pages[step][2]();
    card.querySelector("button").focus({ preventScroll: true });
  });
  return { link, invite, hints };
})();
