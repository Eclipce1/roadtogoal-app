// Day keys are local calendar dates. Timed runs use absolute milliseconds.
const HabitStats = (() => {
  const day = (t) => {
    const d = new Date(t);
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
  };
  const midnight = (d) => +new Date(d + "T00:00");
  const shift = (d, n) => {
    const x = new Date(midnight(d));
    x.setDate(x.getDate() + n);
    return day(x);
  };
  const weekday = (d) => (new Date(midnight(d)).getDay() + 6) % 7;
  function due(h, d) {
    if (h.pauses?.some((p) => d >= p.from && (!p.to || d < p.to)) || d < day(h.start)) return false;
    switch (h.schedule) {
      case "days":
        return h.days.includes(weekday(d));
      case "dates":
        return h.dates.includes(d);
      default:
        return true;
    }
  }
  const duration = (n) =>
    Math.floor(n / 86400000) +
    " д " +
    (Math.floor(n / 3600000) % 24) +
    " ч " +
    (Math.floor(n / 60000) % 60) +
    " мин";
  function auto(runs, now, from, to) {
    let total = 0,
      best = 0,
      current = 0,
      covered = 0,
      last = 0;
    for (const r of [...runs].sort((a, b) => a.start - b.start)) {
      const a = Math.max(last, r.start),
        b = Math.min(now, r.end ?? now);
      if (b < a) continue;
      total += b - a;
      last = b;
      best = Math.max(best, b - r.start);
      if (!r.end) current = Math.max(current, b - r.start);
      covered += Math.max(0, Math.min(to, b) - Math.max(from, a));
    }
    return { total, best, current, percent: to > from ? Math.round((100 * covered) / (to - from)) : null };
  }
  function days(h, marks, now, from, to) {
    let completed = 0,
      current = 0,
      best = 0,
      total = 0,
      success = 0,
      expected = 0,
      hits = 0,
      quota = 0,
      weekCount = 0;
    const today = day(now),
      weekly = h.schedule === "week";
    for (let d = day(h.start); d <= today; d = shift(d, 1)) {
      const planned = due(h, d),
        v = marks[d] || 0,
        ok = v >= h.amount;
      total += v;
      if (ok) completed++;
      if (!planned && !weekly) continue;
      const inRange = d >= from && d <= to;
      if (weekly) {
        if (planned && inRange) {
          quota++;
          if (ok) hits++;
        }
        if (ok && planned) weekCount++;
        if (weekday(d) === 6 || d === today) {
          expected += Math.min(h.times, quota);
          success += Math.min(h.times, hits);
          hits = quota = 0;
          if (weekCount >= h.times) {
            current++;
            best = Math.max(best, current);
          } else if (d < today) current = 0;
          weekCount = 0;
        }
      } else {
        if (inRange) {
          expected++;
          if (ok) success++;
        }
        if (ok) {
          current++;
          best = Math.max(best, current);
        } else if (d < today) current = 0;
      }
    }
    return {
      completed,
      current,
      best,
      total,
      percent: expected ? Math.round((100 * success) / expected) : null,
    };
  }
  return { day, midnight, shift, weekday, due, duration, auto, days };
})();
