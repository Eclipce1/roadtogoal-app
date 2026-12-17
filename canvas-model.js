// All geometry is in world units. Keys are stable across moves between dates.
const BoardModel = (() => {
  const key = (x) => `${x.kind}-${x.id}`;
  const size = { w: 246, h: 160 };
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const box = (arr) => {
    if (!arr.length) return { x: 0, y: 0, w: 1, h: 1 };
    let x = Infinity,
      y = Infinity,
      r = -Infinity,
      b = -Infinity;
    for (const a of arr) {
      x = Math.min(x, a.x);
      y = Math.min(y, a.y);
      r = Math.max(r, a.x + a.w);
      b = Math.max(b, a.y + a.h);
    }
    return { x, y, w: r - x, h: b - y };
  };
  const overlaps = (a, b) => a.x + a.w > b.x && a.y + a.h > b.y && a.x < b.x + b.w && a.y < b.y + b.h;
  function relation(a, b) {
    const pair = a.kind + "-" + b.kind;
    return {
      "goal-task": "goal",
      "goal-project": "goal",
      "project-task": "project",
      "idea-project": "project",
      "idea-task": "source",
      "task-task": "requires",
    }[pair];
  }
  function model(entries, board, today) {
    const data = new Map(entries.map((x) => [key(x), x])),
      edges = new Map(),
      near = new Map(),
      children = new Map(),
      parents = new Map(),
      ownership = new Map();
    const add = (map, a, b) => {
      if (!map.has(a)) map.set(a, new Set());
      map.get(a).add(b);
    };
    function edge(a, b, field = "", visual = false, anchors) {
      if (!data.has(a) || !data.has(b) || a === b) return;
      const id = `${a}:${b}`;
      if (edges.has(id)) return;
      edges.set(id, {
        id,
        a,
        b,
        field,
        visual,
        anchors: anchors || board.anchors?.[id],
        label: board.labels[id] || "",
      });
      add(near, a, b);
      add(near, b, a);
      if (!visual) {
        add(children, a, b);
        add(parents, b, a);
        if (field === "goal" || (field === "project" && a.startsWith("project-"))) add(ownership, a, b);
      }
    }
    for (const [k, x] of data) {
      if (x.goal) edge("goal-" + x.goal, k, "goal");
      if (x.project) {
        if (x.kind === "idea") edge(k, "project-" + x.project, "project");
        else edge("project-" + x.project, k, "project");
      }
      if (x.source) edge("idea-" + x.source, k, "source");
      if (x.kind === "task") for (const id of x.requires || []) edge("task-" + id, k, "requires");
    }
    for (const link of board.links) edge(link.a, link.b, "", true, link.anchors);
    const get = (k) => data.get(k);
    function collect(roots, map = near, chain = true) {
      const result = new Set(roots),
        q = [...roots];
      for (let i = 0; i < q.length; i++)
        for (const dest of map.get(q[i]) || []) {
          if (!result.has(dest)) {
            result.add(dest);
            if (chain) q.push(dest);
          }
        }
      return result;
    }
    const daily = [...data.keys()].filter((k) => get(k).kind === "task" && get(k).day === today);
    function related(k, chain = true) {
      if (k === "today") return collect(daily, parents, chain);
      return collect([k], near, chain);
    }
    const ownTasks = (k) => [...collect([k], ownership)].map(get).filter((x) => x?.kind === "task");
    function isBlocked(t) {
      if (
        t.blocked ||
        t.deleted ||
        t.archived ||
        t.done ||
        ["done", "paused", "archive", "blocked"].includes(t.status)
      )
        return true;
      if ((t.requires || []).some((id) => !get("task-" + id)?.done)) return true;
      const project = get("project-" + t.project);
      return [project, get("goal-" + t.goal), get("goal-" + project?.goal)].some(
        (x) => x && ["paused", "done", "archive"].includes(x.status),
      );
    }
    function focusCandidates(id, visible) {
      const current = get(id);
      if (!current || !["project", "goal", "task"].includes(current.kind)) return visible;
      // Visual links are useful context but do not assign work to a project.
      const roots = current.kind === "task" ? [id] : ownTasks(id).map(key);
      const tasks = new Set(roots);
      for (const k of tasks) {
        for (const dependency of get(k)?.requires || []) tasks.add("task-" + dependency);
      }
      return [...tasks].filter((k) => visible.has(k));
    }
    function recommend(keys) {
      const weight = (t) => ({ high: 3, medium: 2, low: 1 })[t.priority] || 2;
      const due = (t) => t.deadline || "9999-12-31";
      return [...keys]
        .map(get)
        .filter((t) => t?.kind === "task" && !isBlocked(t))
        .sort(
          (a, b) =>
            Number(due(b) <= today) - Number(due(a) <= today) ||
            weight(b) - weight(a) ||
            due(a).localeCompare(due(b)) ||
            Number(!!b.doing) - Number(!!a.doing) ||
            Number(!!b.top) - Number(!!a.top) ||
            (a.day || "9999").localeCompare(b.day || "9999") ||
            a.id - b.id,
        )[0];
    }
    return {
      data,
      get,
      edges,
      near,
      parents,
      children,
      collect,
      related,
      ownTasks,
      isBlocked,
      focusCandidates,
      recommend,
      daily,
    };
  }
  // Temporary layouts never modify manual bounds or group membership.
  function layout(m, ids, mode, manual) {
    const result = {},
      set = new Set(ids),
      rank = { goal: 0, project: 1, task: 2, idea: 3, note: 4 };
    const ordered = [...ids].sort((a, b) => rank[m.get(a).kind] - rank[m.get(b).kind]);
    const bounds = (id) => manual[id] || size;
    const cellW = ordered.reduce((w, id) => Math.max(w, bounds(id).w + 76), 320);
    const cellH = ordered.reduce((h, id) => Math.max(h, bounds(id).h + 44), 204);
    const place = (id, col, row) => {
      result[id] = { ...bounds(id), x: col * cellW, y: row * cellH };
    };
    if (mode === "grid" || !ordered.some((k) => ["goal", "project"].includes(m.get(k).kind))) {
      const cols = Math.max(1, Math.ceil(Math.sqrt(ids.length)));
      ordered.forEach((id, i) => place(id, i % cols, Math.floor(i / cols)));
      return result;
    }
    let row = 0;
    if (mode === "projects") {
      const buckets = new Map();
      for (const id of ordered) {
        const x = m.get(id),
          p = x.kind === "project" ? id : "project-" + x.project;
        const name = set.has(p) ? p : "other";
        if (!buckets.has(name)) buckets.set(name, []);
        buckets.get(name).push(id);
      }
      for (const [name, items] of buckets) {
        if (name !== "other") place(name, 0, row);
        const rest = items.filter((k) => k !== name);
        const cols = Math.max(2, Math.ceil(Math.sqrt(rest.length)));
        rest.forEach((k, i) => place(k, 1 + (i % cols), row + Math.floor(i / cols)));
        row += Math.max(1, Math.ceil(rest.length / cols)) + 0.35;
      }
    } else {
      const childMap = new Map(),
        roots = [];
      for (const id of ordered) {
        const x = m.get(id),
          parent = ["project-" + x.project, "goal-" + x.goal].find((k) => set.has(k));
        if (!parent) roots.push(id);
        else {
          if (!childMap.has(parent)) childMap.set(parent, []);
          childMap.get(parent).push(id);
        }
      }
      function branch(id, depth) {
        const start = row;
        const kids = childMap.get(id) || [];
        if (!kids.length) row++;
        else for (const child of kids) branch(child, depth + 1);
        place(id, depth, (row + start - 1) / 2);
      }
      for (const id of roots) branch(id, 0);
    }
    return result;
  }
  return { key, size, clamp, overlaps, box, relation, model, layout };
})();
if (typeof module !== "undefined") module.exports = BoardModel;
