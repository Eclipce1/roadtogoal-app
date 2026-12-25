// All amounts are integer hundredths. Currency ledgers are never added together.
const Ledger = (() => {
  const incomeTypes = ["income", "order", "other"];
  function amount(text) {
    const raw = String(text).trim().replace(",", ".");
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(raw))
      throw Error("Введите сумму до 12 цифр и не более двух знаков после запятой");
    const [whole, part = ""] = raw.split(".");
    return Number(whole) * 100 + Number(part.padEnd(2, "0"));
  }
  function month(y, m) {
    return String(y).padStart(4, "0") + "-" + String(m).padStart(2, "0");
  }
  function summary(rows, currency, period, today) {
    const months = {},
      year = period.slice(0, 4);
    let saved = 0,
      debt = 0,
      borrowed = 0,
      earned = 0,
      peak = 0,
      annual = 0,
      expense = 0,
      orders = 0,
      count = 0;
    for (const x of rows) {
      if (x.deleted || x.currency !== currency || !x.confirmed || x.date > today) continue;
      const n = x.amount,
        m = x.date.slice(0, 7);
      if (incomeTypes.includes(x.type)) {
        months[m] = (months[m] || 0) + n;
        if (x.type !== "other") earned += n;
        if (m.startsWith(year + "-")) annual += n;
        peak = Math.max(peak, months[m]);
        if (m === period && x.type === "order") {
          orders += n;
          count++;
        }
      } else if (x.type === "expense" && m === period) expense += n;
      else if (x.type === "save") saved += n;
      else if (x.type === "withdraw") saved -= n;
      else if (x.type === "loan") {
        debt += n;
        borrowed += n;
      } else if (x.type === "principal") debt -= n;
    }
    const income = months[period] || 0;
    return {
      income,
      annual,
      months,
      net: income - expense,
      expense,
      saved,
      debt: Math.max(0, debt),
      borrowed,
      earned,
      peak,
      average: count ? Math.round(orders / count) : null,
    };
  }
  function progress(goal, data) {
    const value =
      goal.rule === "earned" ? data.earned : goal.rule === "monthly" ? data.peak : data.borrowed - data.debt;
    const target = goal.rule === "debt" ? data.borrowed : goal.target;
    const done = !!goal.manual || (target > 0 && value >= target);
    return { done, value, target, percent: done ? 100 : target ? Math.min(100, (value / target) * 100) : 0 };
  }
  function actual(data, period, today) {
    return data.months[period] ?? (period > today.slice(0, 7) ? null : 0);
  }
  return { amount, summary, progress, month, actual };
})();
