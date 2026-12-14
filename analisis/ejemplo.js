// Datos ficticios, solo al pulsar «Ver ejemplo». Nunca se guardan.
window.exampleAnalysis = function () {
  const C = IndicatorCore;
  const people = ['Ana Díaz', 'Diego Soto', 'Isabel Mora', 'Leo Pérez', 'Sofía Ruiz', 'Tomás Vera'];
  const state = {
    version: 1, rows: [], purchases: {}, groupSales: {}, eliminationRecords: [], eliminationCashierSales: {},
    independentIndicators: {cashClosings: {}, complaints: {}, compliments: {}, negativeSkus: {}},
    config: {title: 'Ejemplo', metric: 'sales', year: 2026, startWeek: 27,
      scales: {sales: {min: 0, max: 21000000}, visits: {min: 0, max: 1200}}}
  };
  const indicators = state.independentIndicators;
  const values = [124, 143, 130, 156, 148, 163, 152, 139, 167, 175, 162, 181, 194];
  values.forEach((value, i) => {
    const start = C.weekStart(2026, 27 + i), key = 'w:2026-' + (27 + i);
    const sales = value * 100000;
    [14, 12, 15, 13, 18, 16, 12].forEach((percent, j) => {
      state.rows.push({id: start + j, date: C.add(start, j), values: [0, 0, sales * percent / 100, 0, 0, 0, 0, 0]});
    });
    state.purchases[start] = Math.round(sales * (0.637 + 0.047 * Math.cos(i * 1.86)));
    state.groupSales[start] = {groups: [
      {code: 25, name: 'Servicios alimenticios', amount: sales * .1785, quantity: 3 * value},
      {code: 22, name: 'Panadería', amount: sales * .8925, quantity: 8 * value}
    ].map(row => ({...row, amount: Math.round(row.amount)})), apps: [
      {name: 'UBER', amount: Math.round(sales * .119)}
    ]};
    state.eliminationCashierSales[start] = people.map((name, j) => ({
      name, gross: Math.round(sales * 1.19 / 6), visits: value + 23 + (i * 31 + j * 7) % 63
    }));
    state.eliminationRecords.push({id: start, cells: ['', '', people[i % 6], '', '', '', start, '', '', '', '', '', String(900 + i * 100)]});
    indicators.cashClosings[key] = {cashiers: people.map((name, j) => ({
      name, good: 4 + (j + i) % 3, bad: j === 4 ? 0 : Number((i * 5 + 2) % (j + 3) === 0)
    }))};
    indicators.complaints[key] = {value: i % 3};
    indicators.compliments[key] = {value: 2 + i % 4};
    indicators.negativeSkus[key] = {active: 1200, negative: 3 + i % 8};
  });
  return state;
};
