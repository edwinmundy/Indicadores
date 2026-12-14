/* Vista de consulta. Todas las estructuras derivadas viven en memoria. */
(function (root) {
  'use strict';
  const C = root.IndicatorCore;
  const week = date => {
    const info = C.weekInfo(date);
    return C.weekStart(info.year, info.week);
  };
  const keyOf = text => text.trim().replace(/\s+/g, ' ').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-CL');
  const extras = ['sa', 'apps', 'uber', 'pddya', 'rappi'];
  const amounts = ['sales', 'visits', 'purchase', 'removed', 'events', ...extras];
  const sum = (obj, key, value) => {
    if (value != null) obj[key] = (obj[key] ?? 0) + value;
  };
  function interval(key) {
    const [y, n] = key.slice(2).split('-').map(Number);
    if (key.startsWith('w:')) {
      const start = C.weekStart(y, n);
      return {start, end: C.add(start, 6), kind: 'week'};
    }
    return {start: C.iso(new Date(Date.UTC(y, n - 1, 1))),
      end: C.iso(new Date(Date.UTC(y, n, 0))), kind: 'month'};
  }

  function prepare(state) {
    C.validateBackup(state);
    const {rows, purchases = {}, groupSales = {}, eliminationCashierSales: reports = {},
      independentIndicators: independent = {}, eliminationRecords = []} = state;
    const ctx = C.metricContext(rows, groupSales, purchases, reports);
    const allocation = C.allocatePurchases(rows, purchases);
    const days = new Map(), periods = new Map(), bounds = new Set();
    function day(date) {
      if (!days.has(date)) days.set(date, {date});
      return days.get(date);
    }
    for (const row of rows) {
      const item = day(row.date);
      item.sales = C.round((item.sales ?? 0) + C.totals([row]).sales);
      if (allocation.has(row.id)) item.purchase = C.round((item.purchase ?? 0) + allocation.get(row.id));
    }
    for (const [date, visits] of ctx.attendance.days) day(date).visits = visits;
    for (const part of ctx.contributions) {
      for (const key of extras) sum(day(part.date), key, part[key]);
    }
    const removals = eliminationRecords.map(row => {
      const date = C.parseDate(row.cells[6]), amount = C.number(row.cells[12]);
      sum(day(date), 'removed', amount);
      sum(day(date), 'events', 1);
      return {date, amount, name: row.cells[2]};
    });
    function period(key) {
      if (!periods.has(key)) periods.set(key, interval(key));
      return periods.get(key);
    }
    for (const [metric, records] of Object.entries(independent)) {
      for (const [key, record] of Object.entries(records)) {
        if (key.startsWith('m:') && ['cashClosings', 'removedSkus'].includes(metric)) continue;
        const value = C.independentModel.result(metric, record);
        if (value != null) period(key)[metric] = value;
        if (metric === 'cashClosings' && record.cashiers?.length) {
          const item = period(key);
          item.cashiers = record.cashiers;
          item.bad = record.cashiers.reduce((n, r) => n + r.bad, 0);
          item.total = record.cashiers.reduce((n, r) => n + r.bad + r.good, 0);
        }
      }
    }
    // Recalcular el porcentaje de eliminación semanal aunque el respaldo no lo traiga.
    const byWeek = new Map();
    for (const row of eliminationRecords) {
      const start = week(C.parseDate(row.cells[6]));
      if (!byWeek.has(start)) byWeek.set(start, []);
      byWeek.get(start).push(row);
    }
    for (const [start, detail] of byWeek) {
      const {total} = root.IndicatorRemovalModel.cross(detail, reports, C, start);
      const info = C.weekInfo(start);
      period('w:' + info.year + '-' + info.week).removedSkus =
        total.hasSales && !total.incomplete && total.gross ? total.removed / total.gross : null;
    }
    for (const date of days.keys()) bounds.add(date);
    for (const start of Object.keys(groupSales)) {
      bounds.add(start);
      bounds.add(C.add(start, 6));
    }
    for (const item of periods.values()) {
      bounds.add(item.start);
      bounds.add(item.end);
    }
    for (const [start, report] of Object.entries(reports)) {
      if (report.length) { bounds.add(start); bounds.add(C.add(start, 6)); }
    }
    const dates = [...bounds].sort();
    return {days, periods: [...periods.values()], reports, removals, groupSales,
      contributions: ctx.contributions, first: dates[0], last: dates.at(-1)};
  }

  // Conservar la base común de cada razón. Un monto ausente nunca equivale a cero.
  function accumulate(bucket, item) {
    for (const key of amounts) sum(bucket, key, item[key]);
    if (item.sales == null) return;
    sum(bucket, 'days', 1);
    if (item.purchase != null) {
      sum(bucket, 'costDays', 1);
      sum(bucket, 'coveredSales', item.sales);
    }
    if (item.visits != null) {
      sum(bucket, 'visitDays', 1);
      sum(bucket, 'ticketSales', item.sales);
      sum(bucket, 'ticketVisits', item.visits);
    }
  }
  function result(bucket) {
    const sales = C.round(bucket.coveredSales ?? 0);
    const margin = bucket.purchase == null ? null : C.round(sales - bucket.purchase);
    return {...bucket, margin, mc: sales ? margin / sales : null,
      tp: bucket.ticketVisits > 0 ? bucket.ticketSales / bucket.ticketVisits : null};
  }
  function series(data, from, to, unit) {
    let start = from, mcSum = 0, count = 0;
    const total = {}, points = [];
    while (start <= to) {
      let end = start;
      if (unit === 'week') end = C.add(week(start), 6);
      if (unit === 'month') end = interval('m:' + start.slice(0, 7)).end;
      if (end > to) end = to;
      const bucket = {};
      for (let date = start; date <= end; date = C.add(date, 1)) {
        const item = data.days.get(date);
        if (item) { accumulate(bucket, item); accumulate(total, item); }
      }
      const current = result(bucket);
      if (current.mc != null) { mcSum += current.mc; count++; }
      points.push({start, end, ...current, running: {...result(total), mean: count ? mcSum / count : null}});
      start = C.add(end, 1);
    }
    return {points, total: {...result(total), mean: count ? mcSum / count : null, count}};
  }

  function cashiers(data, from, to, extend) {
    const first = extend ? week(from) : from, last = extend ? C.add(week(to), 6) : to;
    const people = new Map();
    const person = name => {
      const key = keyOf(name);
      if (!people.has(key)) people.set(key, {name: name.trim().replace(/\s+/g, ' ')});
      return people.get(key);
    };
    const weeks = new Set();
    for (const record of data.periods) {
      if (!record.cashiers || record.start < first || record.end > last) continue;
      weeks.add(record.start);
      for (const row of record.cashiers) {
        const item = person(row.name);
        sum(item, 'good', row.good);
        sum(item, 'bad', row.bad);
        sum(item, 'total', row.good + row.bad);
      }
    }
    for (const [start, rows] of Object.entries(data.reports)) {
      if (start < first || C.add(start, 6) > last) continue;
      for (const row of rows) {
        const item = person(row.name);
        sum(item, 'visits', row.visits);
        sum(item, 'gross', row.gross);
      }
    }
    for (const row of data.removals) {
      if (row.date < from || row.date > to) continue;
      const item = person(row.name);
      sum(item, 'removed', row.amount);
      sum(item, 'events', 1);
    }
    const items = [...people.values()];
    for (const item of items) {
      item.rate = item.total ? item.bad / item.total : null;
      item.grossTicket = item.visits ? item.gross / item.visits : null;
    }
    return {items, weeks: weeks.size, first, last};
  }

  function groups(data, from, to) {
    const shares = new Map(), result = new Map();
    for (const part of data.contributions) {
      if (part.date >= from && part.date <= to) {
        shares.set(part.start, (shares.get(part.start) || 0) + part.share);
      }
    }
    // Un desglose sin APPs ni SA puede no generar contribuciones en el modelo base.
    for (const [start, value] of Object.entries(data.groupSales)) {
      if (start > to || C.add(start, 6) < from) continue;
      let share = shares.get(start);
      if (share == null) {
        const all = Array.from({length: 7}, (_, i) => C.add(start, i));
        const dates = all.filter(date => data.days.get(date)?.sales != null);
        const base = dates.length ? dates : all;
        share = base.filter(d => d >= from && d <= to).length / base.length;
      }
      if (!share) continue;
      const normalized = C.groupSalesModel.normalizeWeek(value, C);
      for (const row of [...normalized.groups, ...normalized.apps]) {
        const type = row.code == null ? 'APP' : 'Grupo';
        const key = type + (row.code || keyOf(row.name));
        const item = result.get(key) || {type, name: (row.code ? row.code + ' · ' : '') + row.name};
        sum(item, 'gross', row.amount * share);
        sum(item, 'net', C.groupSalesModel.net(row.amount, row.code, row.name) * share);
        if (row.quantity != null) sum(item, 'quantity', row.quantity * share);
        result.set(key, item);
      }
    }
    return [...result.values()];
  }
  root.AnalysisModel = {prepare, series, cashiers, groups, week, keyOf};
})(globalThis);
