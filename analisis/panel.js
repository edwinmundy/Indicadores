(function () {
  'use strict';
  const C = IndicatorCore, M = AnalysisModel;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const format = options => new Intl.NumberFormat('es-CL', options).format;
  const money = format({style:'currency', currency:'CLP', maximumFractionDigits:0});
  const number = format({maximumFractionDigits:2});
  const percent = format({style:'percent', minimumFractionDigits:2, maximumFractionDigits:2});
  const ratios = ['mc','mean','rate','cashClosings','negativeSkus','removedSkus'];
  const counts = ['visits','good','bad','total','events','quantity','complaints','compliments','days'];
  const fmt = (key, n) => n == null ? '—' : typeof n === 'string' ? n :
    ratios.includes(key) ? percent(n) : counts.includes(key) ? number(n) : money(n);
  const pad = n => String(n).padStart(2, '0');
  const date = d => d.split('-').reverse().join('/');
  const short = d => date(d).slice(0, 5);
  const isoWeek = d => {
    const w = C.weekInfo(d);
    return w.year + '-W' + pad(w.week);
  };
  const periodName = (p, unit) => unit === 'day' ? date(p.start) : unit === 'week'
    ? 'S' + pad(C.weekInfo(p.start).week) + ' · ' + C.weekInfo(p.start).year
    : C.months[Number(p.start.slice(5,7)) - 1] + ' ' + p.start.slice(0,4);
  const span = p => short(p.start) + ' – ' + short(p.end);
  const labels = {
    sales:'Venta neta', mc:'MC del período', mean:'MC promedio', visits:'Atenciones', tp:'Ticket promedio',
    purchase:'Compras', margin:'Margen en pesos', sa:'Servicios alimenticios', apps:'Total APPs',
    uber:'Uber', pddya:'Pedidos Ya', rappi:'Rappi', events:'Eliminaciones', removed:'Monto eliminado',
    name:'Cajero', good:'Buenos', bad:'Fallas', total:'Cierres', rate:'% de fallas', gross:'Venta bruta',
    grossTicket:'Ticket bruto', quantity:'Cantidad', type:'Tipo', net:'Venta neta', start:'Período',
    complaints:'Reclamos', compliments:'Felicitaciones', negativeSkus:'SKUs negativos',
    removedSkus:'% eliminado', cashClosings:'% buenos', days:'Días con ventas'
  };
  const metrics = ['sales','mc','mean','visits','tp','purchase','margin','sa','apps','uber','pddya','rappi','events','removed'];
  const colors = {sales:'#5ce1bd', mc:'#ad9afa', mean:'#f8bb75', visits:'#71bbff', tp:'#ee93bf'};
  const unitNames = {day:'días',week:'semanas',month:'meses'};
  const quantityLabel = (n, kind) => number(n) + ' ' + (n === 1 ?
    {day:'día',week:'semana',month:'mes'}[kind] : unitNames[kind]);
  let data, report, staff, from, to, mode = 'date', unit = 'week', tab = 'time', source;
  let sort, page, displayed = [], columns = [], tableRows = [];
  const pageSize = 50;
  const active = () => $('metric').value;
  const running = () => $('running').checked;
  const press = (id, value) => {
    for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.value === value);
  };
  function notice(id, message = '') {
    $(id).textContent = message;
    $(id).hidden = !message;
  }
  function setSource(state, kind, name) {
    const next = state ? M.prepare(state) : null;
    if (kind === 'file' && !next?.first) throw Error('Este respaldo no contiene registros para analizar.');
    data = next;
    source = kind;
    const demo = kind === 'demo', local = kind === 'local';
    notice('error');
    $('source').textContent = demo ? 'Datos de ejemplo' : local ? 'Este navegador' : 'Respaldo JSON';
    $('source').classList.toggle('demo', demo);
    $('banner').hidden = local;
    $('origin').textContent = demo ? 'Ejemplo con datos ficticios · No se guarda en el registro.' :
      'Consulta temporal de ' + name + ' · El registro original se mantiene intacto.';
    $('welcome').hidden = Boolean(data?.first);
    $('dashboard').hidden = !data?.first;
    $('export').hidden = !data?.first;
    $('caption').textContent = 'Consulta tus datos sin modificar el registro.';
    if (!data?.first) return;
    $('extend').checked = false;
    $('running').checked = false;
    $('order').selectedIndex = 0;
    const days = [...data.days.values()];
    const available = metrics.find(key => days.some(d => d[key] != null));
    $('metric').value = available || 'sales';
    if (!data.periods.some(p => p.total > 0)) {
      if (days.some(d => d.visits != null)) $('order').value = 'visits:-1';
      else if (data.removals.length) $('order').value = 'events:-1';
    }
    unit = 'week';
    mode = 'date';
    press('unit', unit);
    resetTab(available ? 'time' : data.periods.some(p => p.cashiers) ? 'staff' :
      Object.keys(data.groupSales).length ? 'groups' : 'other');
    setRange(data.first, data.last);
  }
  function read() {
    try {
      const saved = localStorage.getItem('indicador-local-v1');
      setSource(saved ? JSON.parse(saved) : null, 'local');
    } catch (error) {
      if (!data) setSource(null, 'local');
      notice('error', 'No se pudo leer el registro del navegador. Puedes abrir un respaldo JSON. ' + error.message);
    }
  }
  $('reload').onclick = $('return').onclick = read;
  document.querySelectorAll('[data-file]').forEach(button => button.onclick = () => $('file').click());
  $('file').onchange = async () => {
    const file = $('file').files[0];
    if (!file) return;
    try { setSource(JSON.parse((await file.text()).replace(/^\uFEFF/, '')), 'file', file.name); }
    catch (e) { notice('error', 'No se pudo abrir el respaldo. ' + (e instanceof SyntaxError ? 'Selecciona el JSON de «Respaldar datos».' : e.message)); }
    finally { $('file').value = ''; }
  };
  $('sample').onclick = () => setSource(exampleAnalysis(), 'demo');
  $('help').onclick = () => $('guide').showModal();
  $('close').onclick = () => $('guide').close();
  window.addEventListener('storage', e => {
    if (source === 'local' && (e.key === 'indicador-local-v1' || e.key == null)) {
      if (!data?.first) read();
      else notice('error', 'El registro cambió en otra ventana. Pulsa ↻ para actualizar los datos.');
    }
  });

  function setRange(a, b) {
    press('mode', mode);
    for (const [id, day] of [['from', a], ['to', b]]) {
      const field = $(id);
      field.type = mode;
      field.min = mode === 'week' ? '1899-W01' : '1899-01-01';
      field.max = mode === 'week' ? '2201-W52' : '2201-12-31';
      field.value = mode === 'week' ? isoWeek(day) : day;
    }
    refresh();
  }
  function fieldDate(id) {
    const field = $(id);
    if (!field.validity.valid || !field.value) return null;
    if (mode === 'date') return field.value;
    const [y, w] = field.value.split('-W').map(Number);
    if (!y || !w || w > C.weekInfo(y + '-12-28').week) return null;
    return C.add(C.weekStart(y, w), id === 'to' ? 6 : 0);
  }
  $('from').onchange = $('to').onchange = refresh;
  $('mode').onclick = e => {
    if (!e.target.dataset.value) return;
    mode = e.target.dataset.value;
    setRange(from, to);
  };
  $('unit').onclick = e => {
    if (!e.target.dataset.value) return;
    unit = e.target.dataset.value;
    press('unit', unit);
    refresh();
  };
  const preset = n => {
    const end = M.week(data.last);
    return [n ? C.add(end, -7 * (n - 1)) : mode === 'week' ? M.week(data.first) : data.first,
      n || mode === 'week' ? C.add(end, 6) : data.last];
  };
  for (const button of document.querySelectorAll('[data-weeks]')) {
    const n = Number(button.dataset.weeks);
    button.title = n ? 'Últimas ' + n + ' semanas hasta la última con datos' : 'Todo el historial';
    button.onclick = () => setRange(...preset(n));
  }

  function refresh() {
    const a = fieldDate('from'), b = fieldDate('to');
    const error = !a || !b ? 'Completa ambas fechas o semanas.' : a > b ? 'El inicio debe ser anterior o igual al fin.' : '';
    notice('rangeError', error);
    $('results').hidden = Boolean(error);
    $('export').disabled = Boolean(error);
    if (error) { $('caption').textContent = 'Revisa el intervalo seleccionado.'; return; }
    from = a; to = b;
    let matched = false;
    for (const button of [...document.querySelectorAll('[data-weeks]')].reverse()) {
      const [start, end] = preset(Number(button.dataset.weeks));
      const selected = !matched && start === from && end === to;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', selected);
      matched ||= selected;
    }
    report = M.series(data, from, to, unit);
    const t = report.total;
    $('caption').textContent = date(from) + ' – ' + date(to) + '  ·  ' + quantityLabel(t.days || 0,'day') + ' con ventas';
    const gaps = [];
    if (t.days && t.costDays !== t.days) gaps.push('MC con compras en ' + (t.costDays || 0) + ' de ' + t.days + ' días de venta');
    if (t.days && t.visitDays !== t.days) gaps.push('Ticket con atenciones informadas en ' + (t.visitDays || 0) + ' de ' + t.days + ' días de venta');
    notice('coverage', gaps.join('  ·  '));
    const partial = M.week(from) !== from || C.add(M.week(to), 6) !== to;
    $('extendBox').hidden = !partial;
    if (!partial) $('extend').checked = false;
    updateStaff();
    renderCards();
    draw();
    table();
  }
  function updateStaff() {
    staff = M.cashiers(data, from, to, $('extend').checked);
    rank();
  }
  $('extend').onchange = () => { updateStaff(); if (tab === 'staff') table(); };
  $('order').onchange = () => {
    rank();
    if (tab === 'staff') { sort = rankOrder(); table(); }
  };
  const rankOrder = () => {
    const [key, direction] = $('order').value.split(':');
    return {key, direction: Number(direction)};
  };
  function compare({key, direction}) {
    return (a, b) => {
      const x = a[key], y = b[key];
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return (typeof x === 'string' ? x.localeCompare(y,'es',{numeric:true}) : x-y) * direction ||
        (a.name || '').localeCompare(b.name || '', 'es');
    };
  }
  function staffScope() {
    const first = staff.first === M.week(staff.first) ? staff.first : C.add(M.week(staff.first), 7);
    const last = C.add(M.week(C.add(staff.last, 1)), -1);
    return first > last ? 'Sin semanas completas' : date(first) + ' – ' + date(last);
  }
  function rank() {
    const order = rankOrder(), key = order.key;
    const closing = ['rate','bad'].includes(key);
    const rows = staff.items.filter(r => r[key] != null && (!closing || r.total > 0)).sort(compare(order)).slice(0,5);
    $('scope').textContent = closing ? 'Cierres malos · ' + staff.weeks + ' sem. con cierres · ' + staffScope()
      : ['events','removed'].includes(key) ? 'Eliminaciones por fecha exacta' : 'Reporte semanal · ' + staffScope();
    const scale = Math.max(1e-9, ...rows.map(r => Math.abs(r[key])));
    const color = !closing ? colors.visits : order.direction < 0 ? '#ff9485' : colors.sales;
    $('ranking').innerHTML = rows.map((r,i) => {
      const value = key === 'bad' ? number(r.bad) + ' de ' + number(r.total) : fmt(key, r[key]);
      return '<div class="person"><small>' + pad(i+1) + '</small><span title="' + esc(r.name) + '">' + esc(r.name) +
        '</span><b>' + value + '</b><div class="track"><i style="background:' + color + ';width:' +
        100 * Math.abs(r[key]) / scale + '%"></i></div></div>';
    }).join('') || '<p class="empty">Sin datos para este criterio. Prueba otro rango u orden.</p>';
  }

  $('metric').innerHTML = metrics.map(k => '<option value="' + k + '">' + labels[k] + '</option>').join('');
  $('metric').onchange = () => { renderCards(); draw(); showPage(); };
  $('cards').onclick = e => {
    const button = e.target.closest('button');
    if (button) { $('metric').value = button.dataset.key; $('metric').onchange(); }
  };
  $('running').onchange = () => { draw(); if (tab === 'time') table(); };
  function line(values, x, y) {
    let path = '', previous = false;
    values.forEach((v, i) => {
      if (v != null) path += (previous ? 'L' : 'M') + x(i).toFixed(2) + ' ' + y(v).toFixed(2);
      previous = v != null;
    });
    return path;
  }
  function spark(key) {
    const values = report.points.map(p => p[key]);
    const valid = values.filter(n => n != null);
    if (valid.length < 2) return '';
    const min = Math.min(...valid), range = Math.max(...valid) - min;
    const d = line(values, i => i * 90 / (values.length-1), n => range ? 26 - 24 * (n-min) / range : 14);
    return '<svg aria-hidden="true" viewBox="0 0 90 28" preserveAspectRatio="none"><path d="' + d + '"/></svg>';
  }
  function renderCards() {
    const t = report.total;
    const hints = {sales:quantityLabel(t.days || 0,'day') + ' con ventas', mc:'Ponderado', mean:quantityLabel(t.count,unit),
      visits:'Total del rango', tp:'Venta / atención'};
    $('cards').innerHTML = Object.keys(colors).map(key =>
      '<button class="card" data-key="' + key + '" style="--color:' + colors[key] + '" aria-pressed="' +
      (key === active()) + '"><span>' + labels[key] + '</span><strong>' + fmt(key,t[key]) +
      '</strong><small>' + hints[key] + '</small>' + (key === 'mean' ? '' : spark(key)) + '</button>').join('');
  }
  const area = $('chartArea');
  const axisNumber = format({maximumFractionDigits:2});
  function axis(key,n) {
    if (ratios.includes(key)) return axisNumber(n*100) + '%';
    const scale = Math.abs(n) >= 1e6 ? 1e6 : Math.abs(n) >= 1e4 ? 1e3 : 1;
    return (counts.includes(key) ? '' : '$') + axisNumber(n/scale) + (scale === 1e6 ? ' M' : scale === 1e3 ? ' mil' : '');
  }
  function draw() {
    if (!report || !area.clientWidth) return;
    const key = active(), color = colors[key] || colors.sales, pts = report.points;
    const values = pts.map(p => running() ? p.running[key] : p[key === 'mean' ? 'mc' : key]);
    const valid = values.filter(n => n != null);
    area.onpointermove = area.onkeydown = area.onmouseleave = area.onblur = null;
    $('summary').innerHTML = '';
    if (!valid.length) {
      area.innerHTML = '<p class="empty">Sin datos de ' + labels[key].toLowerCase() + ' para este rango.</p>';
      return;
    }
    const low = Math.min(...valid), high = Math.max(...valid);
    const padding = (high-low || Math.abs(high) || (ratios.includes(key) ? .1 : 1)) * .12;
    const min = low >= 0 ? Math.max(0,low-padding) : low-padding, max = high+padding;
    const w = area.clientWidth, h = area.clientHeight, bottom = h-30;
    const ticks = Array.from({length:5}, (_,i) => max-(max-min)*i/4);
    const left = Math.max(...ticks.map(n => axis(key,n).length))*7+13, width = w-left-20;
    const x = i => left + (pts.length > 1 ? i/(pts.length-1) : .5)*width;
    const y = n => 13 + (max-n)/(max-min)*(bottom-13);
    let svg = '<svg aria-hidden="true" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="' + color +
      '" stop-opacity=".25"/><stop offset="1" stop-color="' + color + '" stop-opacity=".01"/></linearGradient></defs>';
    for (const n of ticks) {
      svg += '<path d="M' + left + ' ' + y(n) + 'h' + width + '" stroke="#303a46" stroke-dasharray="3 4"/>' +
        '<text x="' + (left-9) + '" y="' + (y(n)+4) + '" text-anchor="end">' + axis(key,n) + '</text>';
    }
    const skip = Math.max(1,Math.ceil(pts.length / Math.max(2,Math.floor(width/55))));
    pts.forEach((p,i) => {
      if (i % skip) return;
      const title = unit === 'week' ? 'S' + pad(C.weekInfo(p.start).week) :
        unit === 'day' ? short(p.start) : C.months[+p.start.slice(5,7)-1].slice(0,3);
      svg += '<text x="' + x(i) + '" y="' + (h-6) + '" text-anchor="middle">' + title + '</text>';
    });
    const path = line(values, x, y);
    if (valid.length === values.length && values.length > 1) {
      svg += '<path d="' + path + 'V' + bottom + 'H' + left + 'Z" fill="url(#fill)"/>';
    }
    svg += '<path d="' + path + '" stroke="' + color + '" stroke-width="2.6"/>';
    values.forEach((n,i) => {
      if (n != null && (values.length < 40 || (values[i-1] == null && values[i+1] == null))) {
        svg += '<circle cx="' + x(i) + '" cy="' + y(n) + '" r="3.8" fill="' + color + '" stroke="#151c23" stroke-width="1.6"/>';
      }
    });
    svg += '<g id="cursor" visibility="hidden"><path d="M0 10V' + bottom +
      '" stroke="' + color + '" stroke-dasharray="4 3"/><circle id="point" r="5" fill="' + color + '" stroke="white"/></g></svg>';
    area.innerHTML = svg + '<div class="tip" id="tip" aria-live="polite" hidden></div>';
    let index = 0;
    function show(i) {
      index = Math.max(0,Math.min(i,pts.length-1));
      const p = pts[index], n = values[index];
      $('cursor').setAttribute('transform','translate(' + x(index) + ',0)');
      $('cursor').setAttribute('visibility','visible');
      $('point').setAttribute('cy', n == null ? -20 : y(n));
      const tip = $('tip');
      tip.hidden = false;
      tip.innerHTML = (running() ? date(from) + ' – ' + date(p.end) : periodName(p,unit) + (unit === 'day' ? '' : ' · ' + span(p))) +
        '<b style="color:' + color + '">' + fmt(key,n) + '</b>';
      tip.style.left = Math.max(0, x(index) + tip.offsetWidth + 15 > w ?
        x(index) - tip.offsetWidth - 12 : x(index)+12) + 'px';
    }
    area.onpointermove = e => show(Math.round((e.clientX - area.getBoundingClientRect().left - left)/width*(pts.length-1)));
    area.onkeydown = e => {
      if (['ArrowLeft','ArrowRight'].includes(e.key)) {
        e.preventDefault();
        show($('tip').hidden ? 0 : index + (e.key === 'ArrowRight' ? 1 : -1));
      }
    };
    area.onmouseleave = area.onblur = () => { $('tip').hidden = true; $('cursor').setAttribute('visibility','hidden'); };
    const modeText = running() ? 'Acumulado' : key === 'mean' ? 'Media simple' : 'Período';
    $('summary').innerHTML = '<span>' + modeText + ' <b>' + fmt(key,report.total[key]) + '</b></span>' +
      '<span>Mín. <b>' + fmt(key,low) + '</b></span><span>Máx. <b>' + fmt(key,high) + '</b></span>' +
      '<span>' + valid.length + ' de ' + quantityLabel(pts.length,unit) + '</span>';
    if (!running() && key === 'mean') {
      area.querySelector('svg').insertAdjacentHTML('beforeend',
        '<path stroke="' + color + '" stroke-dasharray="6 5" d="M' + left + ' ' + y(report.total.mean) + 'h' + width + '"/>');
      $('summary').firstElementChild.insertAdjacentHTML('afterbegin','<i style="color:' + color + '">┄ </i>');
    }
  }
  new ResizeObserver(draw).observe(area);

  function resetTab(value) {
    tab = value;
    press('tabs', tab);
    $('search').value = '';
    sort = tab === 'staff' ? rankOrder() : tab === 'groups' ? {key:'net',direction:-1} : {key:'start',direction:1};
  }
  $('tabs').onclick = e => {
    if (!e.target.dataset.value) return;
    resetTab(e.target.dataset.value);
    table();
  };
  $('all').onclick = () => {
    resetTab('staff');
    table();
    $('detail').scrollIntoView({behavior:'smooth'});
  };

  function table() {
    let note;
    if (tab === 'time') {
      columns = ['start','sales','purchase','margin','mc','visits','tp','days','sa','apps','uber','pddya','rappi','events','removed'];
      if (running()) columns.splice(5,0,'mean');
      tableRows = report.points.map(p => ({...p,...(running() ? p.running : {}),kind:unit}));
      note = running() ? 'Acumulado desde el ' + date(from) + ' hasta el final de cada tramo.' :
        'Valores por tramo. El guion indica que falta el dato o la base de cálculo.';
    } else if (tab === 'staff') {
      columns = ['name','bad','total','rate','good','visits','gross','grossTicket','events','removed'];
      tableRows = staff.items;
      note = 'Cierres, atenciones y ventas · ' + staffScope() + '. Eliminaciones · ' + date(from) + ' – ' + date(to) + '.';
    } else if (tab === 'groups') {
      columns = ['name','type','quantity','gross','net'];
      tableRows = M.groups(data,from,to);
      note = 'Desglose semanal repartido entre fechas con boletas o entre siete días si no hay boletas. Los importes ya forman parte de las ventas.';
    } else {
      columns = ['start','good','bad','total','cashClosings','removedSkus','negativeSkus','complaints','compliments'];
      tableRows = data.periods.filter(p => p.start >= from && p.end <= to)
        .map(p => ({...p, good:p.total == null ? null : p.total-p.bad}));
      note = 'Solo semanas y meses completos dentro del rango. Los registros mensuales se muestran separados de los semanales.';
    }
    if (!columns.includes(sort.key)) sort = {key:columns[0],direction:1};
    $('tableNote').textContent = note;
    filterTable();
  }
  function title(k) {
    if (k === 'name' && tab === 'groups') return 'Grupo o APP';
    if (k === 'mc') return 'MC';
    return labels[k];
  }
  function filterTable() {
    const term = M.keyOf($('search').value);
    displayed = tableRows.filter(r => !term || M.keyOf(r.name ?
      r.name + ' ' + (r.type || '') : periodName(r,r.kind) + ' ' + date(r.start) + ' ' + date(r.end)).includes(term));
    displayed.sort(compare(sort));
    page = 0;
    showPage();
  }
  $('head').onclick = e => {
    const key = e.target.closest('button')?.dataset.key;
    if (!key) return;
    sort = {key, direction:sort.key === key ? -sort.direction : ['start','name','type'].includes(key) ? 1 : -1};
    filterTable();
  };
  $('search').oninput = filterTable;
  $('prev').onclick = () => { page--; showPage(); };
  $('next').onclick = () => { page++; showPage(); };
  function showPage() {
    $('head').innerHTML = '<tr>' + columns.map(k => {
      const sorted = sort.key === k;
      const aria = sorted ? ' aria-sort="' + (sort.direction > 0 ? 'ascending' : 'descending') + '"' : '';
      return '<th scope="col"' + aria + '><button data-key="' + k + '">' + title(k) +
        ' <span>' + (sorted ? sort.direction > 0 ? '↑' : '↓' : '↕') + '</span></button></th>';
    }).join('') + '</tr>';
    const start = page * pageSize;
    $('body').innerHTML = displayed.slice(start,start+pageSize).map(r => '<tr>' + columns.map(k => {
      if (k === 'start') return '<td>' + periodName(r,r.kind) + (r.kind === 'day' ? '' : '<small>' + span(r) + '</small>') + '</td>';
      const text = esc(fmt(k,r[k]));
      const selected = tab === 'time' && (active() === 'mean' && !running() ? 'mc' : active()) === k;
      return '<td' + (selected ? ' class="selected"' : '') + (k === 'name' ? ' title="' + text + '"' : '') + '>' + text + '</td>';
    }).join('') + '</tr>').join('') || '<tr><td class="emptyCell" colspan="' + columns.length + '">Sin resultados para esta selección.</td></tr>';
    $('body').closest('.tableBox').scrollTop = 0;
    $('count').textContent = displayed.length ? (start+1) + '–' + Math.min(start+pageSize,displayed.length) +
      ' de ' + number(displayed.length) + ' filas' : '0 filas';
    $('prev').disabled = !page;
    $('next').disabled = start+pageSize >= displayed.length;
    $('export').disabled = $('csv').disabled = !displayed.length;
    $('export').title = 'Descargar la tabla activa con todas las filas filtradas';
  }

  function csvCell(value) {
    if (value == null) return '';
    if (typeof value === 'number') return String(Number(value.toFixed(6))).replace('.',',');
    const safe = /^[\s]*[=+@-]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"','""') + '"';
  }
  $('export').onclick = $('csv').onclick = () => {
    const period = columns.includes('start');
    const headers = columns.flatMap(k => k === 'start' ? ['Período','Desde','Hasta'] : [title(k)]);
    if (!period) headers.push('Desde','Hasta');
    if (tab === 'staff') headers.push('Rango semanal de cierres y ventas');
    const rows = displayed.map(r => {
      const values = columns.flatMap(k => {
        if (k === 'start') return [periodName(r,r.kind), date(tab === 'time' && running() ? from : r.start), date(r.end)];
        if (ratios.includes(k) && r[k] != null) return [csvCell(100*r[k]) + '%'];
        return [r[k]];
      });
      if (!period) values.push(date(from),date(to));
      if (tab === 'staff') values.push(staffScope());
      return values;
    });
    const csv = [headers,...rows].map(row => row.map(csvCell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = (source === 'demo' ? 'Ejemplo-' : '') + $('tabs').querySelector('[aria-pressed=true]').textContent +
      (tab === 'time' && running() ? '-acumulado' : '') + '-' + from + '-' + to + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  read();
})();
