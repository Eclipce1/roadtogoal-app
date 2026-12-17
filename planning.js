// Date buckets are still the calendar's source of truth. Only unscheduled
// and recycled items live outside plans. Both storage adapters get one patch.
const Planning = (() => {
  const id = () => Date.now() * 4096 + Math.floor(Math.random() * 4096);
  const rows = (data) =>
    Object.entries(data.plans)
      .flatMap(([day, items]) => items.map((t) => ({ ...t, day })))
      .concat(
        Object.values(data.planner || {}).filter((x) => x.kind === "task" && !x.deleted && !x.scheduled),
      );
  const records = (data, kind) => Object.values(data.planner || {}).filter((x) => x.kind === kind);
  function nextDate(t, today) {
    const base = t.day || today,
      after = base > today ? base : today;
    if (t.repeat === "daily") return shiftISO(after, 1);
    if (t.repeat === "monthly") {
      const anchor = t.anchor || +base.slice(-2);
      let month = monthStart(after);
      for (;;) {
        const last = shiftISO(shiftMonth(month, 1), -1);
        const date = month.slice(0, 8) + String(Math.min(anchor, +last.slice(-2))).padStart(2, "0");
        if (date > after) return date;
        month = shiftMonth(month, 1);
      }
    }
    const weekday = (date) => String((new Date(date + "T12:00").getDay() + 6) % 7);
    const allowed = t.repeat === "weekly" ? [weekday(base)] : t.weekdays;
    for (let n = 1; n <= 7; n++) {
      const date = shiftISO(after, n);
      if (allowed?.includes(weekday(date))) return date;
    }
    throw Error("Выберите дни недели");
  }
  function progress(steps, tasks) {
    const units = steps?.length ? steps : tasks;
    const done = units.filter((x) => x.done).length;
    return {
      done,
      total: units.length,
      percent: units.length ? Math.round((done * 100) / units.length) : 0,
      next: units.find((x) => !x.done),
    };
  }
  // Version individual board objects. Keep timestamps for removed keys as tombstones.
  function boardParts(board = {}) {
    const index = (list, key) => Object.fromEntries((list || []).map(x => [key(x), x]));
    return {
      coords: board.coords || {}, labels: board.labels || {}, anchors: board.anchors || {},
      notes: index(board.notes,x=>x.id), groups:index(board.groups,x=>x.id),
      links:index(board.links,x=>x.a+":"+x.b), hidden:index(board.hidden,x=>x)
    };
  }
  function boardChanges(old, next, now) {
    const before = boardParts(old), after = boardParts(next);
    const changes = {...old?.changes};
    for (const [part,items] of Object.entries(after)) {
      for (const k of new Set([...Object.keys(before[part]),...Object.keys(items)])) {
        const name = part+"/"+k;
        if (JSON.stringify(items[k]) !== JSON.stringify(before[part][k])) changes[name] = now;
        else if (!(name in changes)) changes[name] = old?.updatedAt || 0;
      }
    }
    return changes;
  }
  function change(data, action, item, today = todayISO(), now = Date.now(), source = null) {
    const planner = { ...data.planner },
      days = {};
    const patch = { revision: data.revision, days, planner };
    const bucket = (d) => (days[d] ||= [...(data.plans[d] || [])]);
    const tasks = rows(data);
    function write(x) {
      const key = x.kind + "-" + x.id;
      if (x.kind === "canvas") {
        const changes = boardChanges(planner[key], x, now);
        const updatedAt = Math.max(planner[key]?.updatedAt || 0, ...Object.values(changes));
        planner[key] = { ...x, changes, updatedAt };
      } else planner[key] = { ...x, updatedAt: now };
    }
    function save(t, old) {
      if (old?.day) days[old.day] = bucket(old.day).filter((x) => x.id !== old.id);
      if (!t.day || t.deleted) write({ ...t, kind: "task", scheduled: false });
      else {
        const { day, ...fields } = t;
        if (old?.day === day) {
          const index = data.plans[day].findIndex((x) => x.id === t.id);
          bucket(day).splice(index, 0, { ...fields, updatedAt: now });
        } else bucket(day).push({ ...fields, updatedAt: now });
        if (planner["task-" + t.id]) write({ kind: "task", id: t.id, scheduled: true });
      }
    }
    if (source) write(source);
    if (action === "order") {
      days[item.day] = item.order.map((i) => bucket(item.day).find((t) => t.id === i));
      if (days[item.day].includes(undefined) || new Set(days[item.day]).size !== data.plans[item.day].length)
        throw Error("Список изменился");
    } else if (action === "clear") {
      tasks.filter((t) => t.day && t.day < today && !t.done).forEach((t) => save({ ...t, deleted: true }, t));
    } else if (item.kind === "goal") patch.goal = item;
    else if (item.kind !== "task") write(item);
    else {
      const old = tasks.find((t) => t.id === item.id && (!item.from || item.from === t.day));
      const t = { done: false, day: "", ...old, ...item };
      delete t.from;
      // Any explicit edit protects this occurrence from automatic cancellation.
      if (old?.previous) t.generated = false;
      if (action === "toggle") t.done = !old.done;
      if (old && t.day !== old.day) {
        t.top = false;
        t.anchor = null;
      }
      if (item.from && !old) throw Error("Список изменился");
      if (t.top && !t.deleted && tasks.filter((x) => x.top && x.day === t.day && x.id !== t.id).length >= 3)
        throw Error("Уже выбраны три главные задачи. Снимите одну отметку.");
      if (t.repeat === "custom" && !t.weekdays?.length) throw Error("Выберите дни недели");
      if (t.repeat && !t.day) throw Error("Для повтора укажите дату");
      if (t.done && !old?.done && !t.completedAt && !old?.deleted && action !== "restore") {
        t.completedAt = now;
        t.completedDay = today;
        t.doing = false;
        if (t.repeat && !t.nextId) {
          const day = nextDate(t, today);
          const next = {
            ...t,
            id: id(),
            day,
            top: false,
            done: false,
            previous: t.id,
            generated: true,
            createdAt: now,
            anchor: t.anchor || +t.day.slice(-2),
            completedAt: null,
            completedDay: "",
            deadline: t.deadline ? shiftISO(day, daysBetween(t.day, t.deadline)) : "",
            checks: (t.checks || []).map((c) => ({ ...c, done: false })),
          };
          t.nextId = next.id;
          save(next);
        }
      } else if (!t.done && old?.done) {
        t.completedAt = null;
        t.completedDay = "";
        const next = tasks.find((x) => x.id === t.nextId);
        // Never erase a subsequent occurrence the user has already touched.
        if (next && !next.done && (next.generated ?? (next.updatedAt === next.createdAt))) {
          if (next.day) days[next.day] = bucket(next.day).filter((x) => x.id !== next.id);
          write({ kind: "task", id: next.id, scheduled: true, cancelled: true });
          delete t.nextId;
        }
      }
      save(t, old);
    }
    return patch;
  }
  // Camera and editing can finish together. Build each patch from the latest
  // committed revision, even on a slow volume.
  let writes = Promise.resolve();
  function commit(action, item = {}, source = null) {
    const run = writes.then(async () => {
      const before = lastData;
      const patch = action === "replay" ? item(before) : change(before, action, item, todayISO(), Date.now(), source);
      try {
        lastData = await api.commit_plan(patch);
      } catch (error) {
        if (!/[А-Яа-я]/.test(error.message))
          throw Error("Не удалось сохранить. Проверьте доступ к хранилищу и свободное место.");
        throw error;
      }
      if (typeof Board!=="undefined" && Board.active() && action!=="replay" && item.kind!=="canvas")
        Board.record(before,patch,item);
      return lastData;
    });
    writes = run.catch(()=>{});
    return run;
  }
  const task = (day, id) => ({ kind: "task", id, from: day });
  return {
    change,
    boardParts,
    rows,
    records,
    id,
    progress,
    nextDate,
    commit,
    add_plan_item: (day, text) =>
      commit("save", { kind: "task", id: id(), text, day, createdAt: Date.now() }),
    toggle_plan_item: (day, id) => commit("toggle", task(day, id)),
    delete_plan_item: (day, id) => commit("save", { ...task(day, id), deleted: true }),
    move_plan_item: (from, id, day) => commit("save", { ...task(from, id), day }),
    clear_overdue_plan: () => commit("clear"),
    reorder_plan: (day, order) => commit("order", { day, order }),
  };
})();
